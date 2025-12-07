"use client"

import type React from "react"

import { useState, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import {
  Upload,
  FileText,
  Download,
  WholeWord as FileWord,
  FilePen as FilePdf,
  Settings,
  Eye,
  AlertCircle,
} from "lucide-react"
import Script from "next/script"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"

// First, update the Language interface to include a selected property
interface Language {
  code: string
  name: string
  direction: "rtl" | "ltr"
  selected?: boolean
}

interface PageText {
  pageNumber: number
  text: string
  elements: PageElement[]
  originalWidth?: number
  originalHeight?: number
}

interface PageElement {
  type:
    | "text"
    | "heading"
    | "subheading"
    | "reference"
    | "image"
    | "footer"
    | "header"
    | "page-number"
    | "line"
    | "table"
  content: string
  confidence?: number
  boundingBox?: {
    x0: number
    y0: number
    x1: number
    y1: number
  }
  fontSize?: number
  imageData?: string
  style?: {
    fontWeight?: string
    fontStyle?: string
    textDecoration?: string
    color?: string
    backgroundColor?: string
    borderStyle?: string
    borderWidth?: string
    borderColor?: string
    textAlign?: string
  }
  tableData?: {
    rows: TableRow[]
    columnWidths?: number[]
    hasHeader?: boolean
  }
}

interface TableRow {
  cells: TableCell[]
  isHeader?: boolean
}

interface TableCell {
  content: string
  colSpan?: number
  rowSpan?: number
  alignment?: "left" | "center" | "right"
  boundingBox?: {
    x0: number
    y0: number
    x1: number
    y1: number
  }
}

// List of supported languages with their codes and text direction
const LANGUAGES: Language[] = [
  { code: "ara", name: "Arabic", direction: "rtl" },
  { code: "eng", name: "English", direction: "ltr" },
  { code: "fra", name: "French", direction: "ltr" },
  { code: "deu", name: "German", direction: "ltr" },
  { code: "spa", name: "Spanish", direction: "ltr" },
  { code: "ita", name: "Italian", direction: "ltr" },
  { code: "por", name: "Portuguese", direction: "ltr" },
  { code: "rus", name: "Russian", direction: "ltr" },
  { code: "chi_sim", name: "Chinese (Simplified)", direction: "ltr" },
  { code: "chi_tra", name: "Chinese (Traditional)", direction: "ltr" },
  { code: "jpn", name: "Japanese", direction: "ltr" },
  { code: "kor", name: "Korean", direction: "ltr" },
  { code: "hin", name: "Hindi", direction: "ltr" },
  { code: "urd", name: "Urdu", direction: "rtl" },
  { code: "fas", name: "Persian", direction: "rtl" },
  { code: "heb", name: "Hebrew", direction: "rtl" },
  { code: "tur", name: "Turkish", direction: "ltr" },
  { code: "vie", name: "Vietnamese", direction: "ltr" },
  { code: "tha", name: "Thai", direction: "ltr" },
]

export default function PDFOCRConverter() {
  const [file, setFile] = useState<File | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [resultText, setResultText] = useState<string | null>(null)
  const [pageTexts, setPageTexts] = useState<PageText[]>([])
  const [error, setError] = useState<string | null>(null)
  const [debugInfo, setDebugInfo] = useState<string | null>(null)
  const [scriptsLoaded, setScriptsLoaded] = useState({
    pdfjs: false,
    tesseract: false,
    html2pdf: false,
  })
  const [extractImages, setExtractImages] = useState(true) // Enable by default for better structure preservation
  const [currentStep, setCurrentStep] = useState<string>("")
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(["ara"]) // Default to Arabic
  const [preserveLayout, setPreserveLayout] = useState(true)
  const [enhancedStructureDetection, setEnhancedStructureDetection] = useState(true)
  const [activeTab, setActiveTab] = useState("settings")
  const [pdfPreview, setPdfPreview] = useState<string | null>(null)
  const pdfContainerRef = useRef<HTMLDivElement>(null)

  // Determine the dominant language direction based on selected languages
  const getDominantLanguageDirection = (): "rtl" | "ltr" => {
    // If any RTL language is selected, use RTL direction
    const hasRtlLanguage = selectedLanguages.some((code) => {
      const lang = LANGUAGES.find((l) => l.code === code)
      return lang && lang.direction === "rtl"
    })
    return hasRtlLanguage ? "rtl" : "ltr"
  }

  const dominantDirection = getDominantLanguageDirection()

  // Add this function after the getDominantLanguageDirection function
  const getCombinedLanguageString = (): string => {
    return selectedLanguages.join("+")
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0])
      setResultText(null)
      setPageTexts([])
      setError(null)
      setDebugInfo(null)
      setPdfPreview(null)
    }
  }

  const areScriptsReady = () => {
    return scriptsLoaded.pdfjs && scriptsLoaded.tesseract && scriptsLoaded.html2pdf
  }

  const updateProgress = (step: string, percent: number) => {
    setCurrentStep(step)
    setProgress(percent)
  }

  const detectTableStructure = (
    words: any[],
    viewportWidth: number,
    viewportHeight: number,
  ): { isTable: boolean; tableData?: { rows: TableRow[]; columnWidths?: number[]; hasHeader?: boolean } } => {
    if (!words || words.length < 4) return { isTable: false }

    // Group words by their vertical position (rows)
    const rowGroups: Map<number, any[]> = new Map()
    const rowTolerance = 15 // pixels tolerance for same row

    for (const word of words) {
      if (!word.bbox) continue
      const wordY = Math.round(word.bbox.y0 / rowTolerance) * rowTolerance

      if (!rowGroups.has(wordY)) {
        rowGroups.set(wordY, [])
      }
      rowGroups.get(wordY)!.push(word)
    }

    // Sort rows by vertical position
    const sortedRows = Array.from(rowGroups.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([_, words]) => words.sort((a, b) => a.bbox.x0 - b.bbox.x0))

    // Check if this looks like a table (multiple rows with similar column structure)
    if (sortedRows.length < 2) return { isTable: false }

    // Detect column boundaries by analyzing horizontal positions
    const columnBoundaries: number[] = []
    const allXPositions: number[] = []

    for (const row of sortedRows) {
      for (const word of row) {
        if (word.bbox) {
          allXPositions.push(word.bbox.x0)
        }
      }
    }

    // Find common column positions (clustering)
    allXPositions.sort((a, b) => a - b)
    const columnTolerance = 30

    for (const x of allXPositions) {
      const existingBoundary = columnBoundaries.find((b) => Math.abs(b - x) < columnTolerance)
      if (!existingBoundary) {
        columnBoundaries.push(x)
      }
    }

    columnBoundaries.sort((a, b) => a - b)

    // Check if we have consistent column structure (table-like)
    const columnCounts = sortedRows.map((row) => row.length)
    const avgColumns = columnCounts.reduce((a, b) => a + b, 0) / columnCounts.length
    const hasConsistentColumns = columnCounts.every((c) => Math.abs(c - avgColumns) <= 2)

    // Need at least 2 columns and consistent structure to be a table
    if (columnBoundaries.length < 2 || !hasConsistentColumns) {
      return { isTable: false }
    }

    // Build table structure
    const tableRows: TableRow[] = sortedRows.map((rowWords, rowIndex) => {
      const cells: TableCell[] = []

      // Assign words to columns
      for (let colIdx = 0; colIdx < columnBoundaries.length; colIdx++) {
        const colStart = columnBoundaries[colIdx]
        const colEnd = columnBoundaries[colIdx + 1] || viewportWidth

        const cellWords = rowWords.filter((word) => {
          if (!word.bbox) return false
          const wordCenter = (word.bbox.x0 + word.bbox.x1) / 2
          return wordCenter >= colStart - columnTolerance && wordCenter < colEnd + columnTolerance
        })

        cells.push({
          content: cellWords.map((w) => w.text).join(" "),
          alignment: colIdx === 0 ? "left" : "center",
          boundingBox:
            cellWords.length > 0
              ? {
                  x0: Math.min(...cellWords.map((w) => w.bbox.x0)),
                  y0: Math.min(...cellWords.map((w) => w.bbox.y0)),
                  x1: Math.max(...cellWords.map((w) => w.bbox.x1)),
                  y1: Math.max(...cellWords.map((w) => w.bbox.y1)),
                }
              : undefined,
        })
      }

      return {
        cells,
        isHeader: rowIndex === 0,
      }
    })

    // Calculate column widths as percentages
    const totalWidth = columnBoundaries[columnBoundaries.length - 1] - columnBoundaries[0] + 100
    const columnWidths = columnBoundaries.map((boundary, idx) => {
      const nextBoundary = columnBoundaries[idx + 1] || boundary + 100
      return ((nextBoundary - boundary) / totalWidth) * 100
    })

    return {
      isTable: true,
      tableData: {
        rows: tableRows,
        columnWidths,
        hasHeader: true,
      },
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!file) return

    // Check if scripts are loaded
    if (!areScriptsReady()) {
      setError("Required libraries are still loading. Please wait a moment and try again.")
      return
    }

    setIsProcessing(true)
    setProgress(0)
    setError(null)
    setDebugInfo(null)
    setPageTexts([])
    setPdfPreview(null)
    setCurrentStep("Initializing...")

    try {
      // Access the global libraries
      const pdfjsLib = (window as any).pdfjsLib
      const Tesseract = (window as any).Tesseract

      if (!pdfjsLib) {
        throw new Error("PDF.js library not available")
      }

      if (!Tesseract) {
        throw new Error("Tesseract library not available")
      }

      updateProgress("Loading PDF document...", 5)

      // Check file size
      if (file.size > 50 * 1024 * 1024) {
        // 50MB limit
        throw new Error("File is too large. Please upload a PDF smaller than 50MB.")
      }

      // Load the PDF document
      let pdfDoc
      try {
        const fileArrayBuffer = await file.arrayBuffer()
        pdfDoc = await pdfjsLib.getDocument({ data: fileArrayBuffer }).promise
      } catch (pdfError) {
        console.error("Error loading PDF:", pdfError)
        throw new Error(`Failed to load PDF: ${pdfError.message || "Unknown error"}`)
      }

      // Initialize Tesseract worker with multiple selected languages
      let worker
      try {
        const combinedLanguages = getCombinedLanguageString()
        updateProgress(`Initializing OCR for multiple languages (${selectedLanguages.length})...`, 10)

        worker = await Tesseract.createWorker({
          logger: (m) => {
            console.log(m)
            if (m.status === "recognizing text") {
              // Update progress within the OCR step
              const ocrProgress = 20 + Math.floor(m.progress * 60) // OCR is 20-80% of total progress
              updateProgress(`Performing OCR: ${Math.floor(m.progress * 100)}%`, ocrProgress)
            }
          },
        })

        await worker.loadLanguage(combinedLanguages)
        await worker.initialize(combinedLanguages)
      } catch (ocrError) {
        console.error("Error initializing OCR:", ocrError)
        throw new Error(`Failed to initialize OCR: ${ocrError.message || "Unknown error"}`)
      }

      const numPages = pdfDoc.numPages
      setDebugInfo(`PDF has ${numPages} pages`)

      let fullText = ""
      const extractedPageTexts: PageText[] = []

      // Process each page
      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        updateProgress(`Processing page ${pageNum} of ${numPages}...`, 15 + Math.floor(((pageNum - 1) / numPages) * 70))

        try {
          // Get the page
          const page = await pdfDoc.getPage(pageNum)
          const viewport = page.getViewport({ scale: 1.5 }) // Reduced scale for better performance

          // Store original page dimensions for layout preservation
          const originalWidth = viewport.width
          const originalHeight = viewport.height

          // Get page text content (for better structure detection)
          let textContent
          try {
            textContent = await page.getTextContent()
          } catch (textError) {
            console.warn(`Warning: Could not extract text content from page ${pageNum}:`, textError)
            // Continue without text content
          }

          // Render the page to a canvas
          const canvas = document.createElement("canvas")
          const context = canvas.getContext("2d")
          canvas.height = viewport.height
          canvas.width = viewport.width

          try {
            await page.render({
              canvasContext: context,
              viewport: viewport,
            }).promise
          } catch (renderError) {
            console.error(`Error rendering page ${pageNum}:`, renderError)
            throw new Error(`Failed to render page ${pageNum}: ${renderError.message || "Unknown error"}`)
          }

          // Get image data from canvas for OCR
          const imageData = canvas.toDataURL("image/png")

          // Recognize text with Tesseract
          let ocrResult
          try {
            ocrResult = await worker.recognize(imageData)
          } catch (ocrError) {
            console.error(`Error performing OCR on page ${pageNum}:`, ocrError)
            throw new Error(`OCR failed on page ${pageNum}: ${ocrError.message || "Unknown error"}`)
          }

          const { data } = ocrResult

          // Extract images if enabled
          const pageImages: PageElement[] = []
          if (extractImages) {
            try {
              // Simplified image extraction - just get the page as an image
              pageImages.push({
                type: "image",
                content: "",
                imageData: canvas.toDataURL("image/jpeg", 0.85), // Higher quality for better preservation
                boundingBox: {
                  x0: 0,
                  y0: 0,
                  x1: viewport.width,
                  y1: viewport.height,
                },
              })
            } catch (imgError) {
              console.warn(`Warning: Could not extract images from page ${pageNum}:`, imgError)
              // Continue without images
            }
          }

          // Process the OCR results to identify structure
          const pageElements: PageElement[] = []

          // Enhanced structure detection
          if (enhancedStructureDetection && data.paragraphs && data.paragraphs.length > 0) {
            const tableDetectionResult = detectTableStructure(data.words, viewport.width, viewport.height)

            if (tableDetectionResult.isTable && tableDetectionResult.tableData) {
              // This page or section contains a table
              pageElements.push({
                type: "table",
                content: tableDetectionResult.tableData.rows
                  .map((row) => row.cells.map((cell) => cell.content).join("\t"))
                  .join("\n"),
                tableData: tableDetectionResult.tableData,
                boundingBox: {
                  x0: 0,
                  y0: 0,
                  x1: viewport.width,
                  y1: viewport.height,
                },
              })
            } else {
              // Process paragraphs normally
              for (const paragraph of data.paragraphs) {
                // Skip empty paragraphs
                const text = paragraph.text.trim()
                if (!text) continue

                // Get bounding box
                const bbox = paragraph.bbox
                  ? {
                      x0: paragraph.bbox.x0,
                      y0: paragraph.bbox.y0,
                      x1: paragraph.bbox.x1,
                      y1: paragraph.bbox.y1,
                    }
                  : undefined

                // Determine element type based on position and content
                let type: PageElement["type"] = "text"
                const style: PageElement["style"] = {}

                // Check for table-like content within paragraphs
                if (text.match(/(\s{3,}|\t).*(\s{3,}|\t)/) && text.split("\n").length > 1) {
                  // Try to parse as a simple table
                  const lines = text.split("\n").filter((l) => l.trim())
                  if (lines.length >= 2) {
                    const tableRows: TableRow[] = lines.map((line, idx) => {
                      const cells = line
                        .split(/\s{2,}|\t/)
                        .filter((c) => c.trim())
                        .map((cellText) => ({
                          content: cellText.trim(),
                          alignment: "left" as const,
                        }))
                      return { cells, isHeader: idx === 0 }
                    })

                    if (tableRows.every((row) => row.cells.length >= 2)) {
                      pageElements.push({
                        type: "table",
                        content: text,
                        tableData: { rows: tableRows, hasHeader: true },
                        boundingBox: bbox,
                      })
                      continue
                    }
                  }
                }

                // Check if this is a header (top of page)
                if (bbox && bbox.y0 < viewport.height * 0.1) {
                  type = "header"
                }
                // Check if this is a footer (bottom of page)
                else if (bbox && bbox.y1 > viewport.height * 0.9) {
                  type = "footer"
                }
                // Check if this is a page number
                else if (
                  text.match(/^\d+$/) &&
                  text.length < 5 &&
                  ((bbox && bbox.y1 > viewport.height * 0.9) || (bbox && bbox.y0 < viewport.height * 0.1))
                ) {
                  type = "page-number"
                }
                // Check if this is a heading (short text, possibly larger font)
                else if (text.split("\n").length <= 2 && text.split(/\s+/).length <= 10) {
                  if (bbox && bbox.y0 < viewport.height * 0.3) {
                    type = "heading"
                    style.fontWeight = "bold"
                    style.fontSize = "larger"
                  } else {
                    type = "subheading"
                    style.fontWeight = "bold"
                  }
                }
                // Check if this is a reference
                else if (text.match(/^\[\d+\]/) || text.match(/^\d+\./)) {
                  type = "reference"
                  style.textIndent = "-20px"
                  style.paddingLeft = "20px"
                }
                // Check if this is a horizontal line (very short height, wide width)
                else if (bbox && bbox.y1 - bbox.y0 < 5 && bbox.x1 - bbox.x0 > viewport.width * 0.3) {
                  type = "line"
                  style.borderBottom = "1px solid #000"
                }

                pageElements.push({
                  type,
                  content: text,
                  confidence: paragraph.confidence,
                  boundingBox: bbox,
                  style,
                })
              }
            }

            // Sort elements by vertical position (top to bottom)
            pageElements.sort((a, b) => {
              if (!a.boundingBox || !b.boundingBox) return 0
              return a.boundingBox.y0 - b.boundingBox.y0
            })
          } else {
            // Basic structure detection (fallback)
            if (data.paragraphs && data.paragraphs.length > 0) {
              for (const paragraph of data.paragraphs) {
                const text = paragraph.text.trim()
                if (!text) continue

                let type: "text" | "heading" | "subheading" | "reference" = "text"
                const lines = text.split("\n").length
                const words = text.split(/\s+/).length

                if (lines <= 2 && words <= 10) {
                  if (paragraph.bbox && paragraph.bbox.y0 < viewport.height * 0.2) {
                    type = "heading"
                  } else if (words <= 5) {
                    type = "subheading"
                  }
                }

                if (text.match(/^\[\d+\]/) || text.match(/^\d+\./)) {
                  type = "reference"
                }

                pageElements.push({
                  type,
                  content: text,
                  confidence: paragraph.confidence,
                  boundingBox: paragraph.bbox
                    ? {
                        x0: paragraph.bbox.x0,
                        y0: paragraph.bbox.y0,
                        x1: paragraph.bbox.x1,
                        y1: paragraph.bbox.y1,
                      }
                    : undefined,
                })
              }
            } else {
              // Fallback if paragraphs aren't available
              pageElements.push({
                type: "text",
                content: data.text,
                confidence: data.confidence,
              })
            }
          }

          // Add images to page elements if not already added
          if (pageImages.length > 0 && !pageElements.some((el) => el.type === "image")) {
            pageElements.push(...pageImages)
          }

          // Store the text with page number and elements
          extractedPageTexts.push({
            pageNumber: pageNum,
            text: data.text,
            elements: pageElements,
            originalWidth,
            originalHeight,
          })

          // Create a formatted text representation for display
          let pageText = `--- Page ${pageNum} ---\n\n`

          for (const element of pageElements) {
            if (element.type === "image") {
              pageText += "[IMAGE]\n\n"
            } else if (element.type === "table" && element.tableData) {
              pageText += "[TABLE]\n"
              for (const row of element.tableData.rows) {
                pageText += row.cells.map((c) => c.content).join(" | ") + "\n"
              }
              pageText += "\n"
            } else {
              pageText += element.content + "\n\n"
            }
          }

          fullText += pageText
        } catch (pageError) {
          console.error(`Error processing page ${pageNum}:`, pageError)
          // Continue with next page instead of failing completely
          fullText += `--- Page ${pageNum} ---\n\n[Error processing this page: ${pageError.message}]\n\n`
        }
      }

      updateProgress("Finalizing...", 95)

      try {
        await worker.terminate()
      } catch (terminateError) {
        console.warn("Warning: Error terminating OCR worker:", terminateError)
        // Continue despite termination error
      }

      setResultText(fullText)
      setPageTexts(extractedPageTexts)

      // Generate PDF preview
      if (extractedPageTexts.length > 0) {
        try {
          const htmlContent = createEnhancedDocument(extractedPageTexts, "pdf")
          setPdfPreview(htmlContent)
        } catch (previewError) {
          console.warn("Warning: Could not generate PDF preview:", previewError)
        }
      }

      updateProgress("Complete", 100)
    } catch (error) {
      console.error("Error processing PDF:", error)
      setError(error instanceof Error ? error.message : "Failed to process PDF")
      setDebugInfo(`Error occurred during: ${currentStep}`)
    } finally {
      setIsProcessing(false)
    }
  }

  const downloadTextFile = () => {
    if (!resultText) return

    const blob = new Blob([resultText], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = file ? `${file.name.replace(".pdf", "")}.txt` : "extracted-text.txt"
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const createEnhancedDocument = (pageTexts: PageText[], format: "doc" | "pdf") => {
    // Create a beautiful HTML document that can be opened in Word or converted to PDF
    let htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Extracted Text</title>
        <style>
          @page { size: A4; margin: 2cm; }
          body { 
            font-family: 'Arial', 'Tahoma', sans-serif; 
            direction: ${dominantDirection}; 
            line-height: 1.5;
            margin: 0;
            padding: 0;
            color: #333;
          }
          .page { 
            page-break-after: always; 
            margin: 0; 
            padding: 0 1cm;
            position: relative;
            ${preserveLayout ? "height: 29.7cm; width: 21cm;" : ""}
          }
          .page-number { 
            text-align: center; 
            font-size: 14px; 
            color: #777;
            margin: 1cm 0 2cm 0;
            border-bottom: 1px solid #ddd;
            padding-bottom: 0.5cm;
          }
          .heading { 
            font-size: 18px; 
            font-weight: bold; 
            color: #000;
            margin: 12pt 0;
            text-align: center;
          }
          .subheading { 
            font-size: 16px; 
            font-weight: bold; 
            color: #444;
            margin: 10pt 0;
          }
          .text { 
            text-align: ${dominantDirection === "rtl" ? "right" : "left"}; 
            margin: 8pt 0;
          }
          .reference { 
            font-size: 10pt;
            color: #555;
            margin: 4pt 0;
            padding-${dominantDirection === "rtl" ? "right" : "left"}: 20pt;
            text-indent: -20pt;
          }
          .header {
            position: ${preserveLayout ? "absolute" : "relative"};
            top: 0;
            left: 0;
            right: 0;
            padding: 10pt;
            border-bottom: 1px solid #eee;
            margin-bottom: 15pt;
            font-size: 10pt;
            color: #555;
          }
          .footer {
            position: ${preserveLayout ? "absolute" : "relative"};
            bottom: 0;
            left: 0;
            right: 0;
            padding: 10pt;
            border-top: 1px solid #eee;
            margin-top: 15pt;
            font-size: 10pt;
            color: #555;
            text-align: center;
          }
          .page-number-element {
            position: ${preserveLayout ? "absolute" : "relative"};
            bottom: 20pt;
            ${dominantDirection === "rtl" ? "left" : "right"}: 20pt;
            font-size: 10pt;
            color: #777;
          }
          .line {
            border-bottom: 1px solid #000;
            margin: 10pt 0;
            height: 1px;
          }
          /* Enhanced table styles for high-quality rendering */
          .table-container {
            margin: 15pt 0;
            overflow-x: auto;
          }
          table.extracted-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 11pt;
            direction: ${dominantDirection};
          }
          table.extracted-table th,
          table.extracted-table td {
            border: 1px solid #333;
            padding: 8pt 10pt;
            text-align: ${dominantDirection === "rtl" ? "right" : "left"};
            vertical-align: top;
          }
          table.extracted-table th {
            background-color: #f0f0f0;
            font-weight: bold;
            border-bottom: 2px solid #333;
          }
          table.extracted-table tr:nth-child(even) {
            background-color: #fafafa;
          }
          table.extracted-table tr:hover {
            background-color: #f5f5f5;
          }
          /* Legacy table class for non-structured tables */
          .table {
            font-family: monospace;
            white-space: pre;
            border: 1px solid #ddd;
            padding: 5pt;
            margin: 10pt 0;
            background-color: #f9f9f9;
          }
          .image-container {
            text-align: center;
            margin: 12pt 0;
            ${preserveLayout ? "position: absolute;" : ""}
          }
          .image {
            max-width: 90%;
            max-height: 500px;
            border: 1px solid #eee;
          }
          .element {
            ${preserveLayout ? "position: absolute;" : ""}
          }
          /* Last page shouldn't have a page break after it */
          .page:last-child { page-break-after: auto; }
        </style>
      </head>
      <body>
    `

    // Get the word for "Page" in the dominant language
    const dominantLanguageCode =
      selectedLanguages.find((code) => {
        const lang = LANGUAGES.find((l) => l.code === code)
        return lang && lang.direction === dominantDirection
      }) || selectedLanguages[0]
    const pageWord = getPageWordInLanguage(dominantLanguageCode)

    // Add each page's content with structure
    pageTexts.forEach((page) => {
      const pageWidth = page.originalWidth || 800
      const pageHeight = page.originalHeight || 1200

      htmlContent += `
        <div class="page" ${preserveLayout ? `style="width: ${pageWidth}px; height: ${pageHeight}px;"` : ""}>
      `

      // Add page number at the top
      htmlContent += `<div class="page-number">${pageWord} ${page.pageNumber}</div>`

      // Add each element with appropriate formatting and positioning
      page.elements.forEach((element) => {
        // Calculate position for layout preservation if bounding box is available
        let positionStyle = ""
        if (preserveLayout && element.boundingBox) {
          positionStyle = `
            left: ${element.boundingBox.x0}px;
            top: ${element.boundingBox.y0}px;
            width: ${element.boundingBox.x1 - element.boundingBox.x0}px;
            height: ${element.boundingBox.y1 - element.boundingBox.y0}px;
          `
        }

        // Add element-specific styles
        let elementStyle = ""
        if (element.style) {
          Object.entries(element.style).forEach(([key, value]) => {
            elementStyle += `${key}: ${value}; `
          })
        }

        // Combine styles
        const combinedStyle = positionStyle + elementStyle

        if (element.type === "image" && element.imageData) {
          htmlContent += `
            <div class="image-container" ${combinedStyle ? `style="${combinedStyle}"` : ""}>
              <img class="image" src="${element.imageData}" alt="Extracted image" />
            </div>
          `
        } else if (element.type === "table" && element.tableData) {
          htmlContent += `<div class="table-container" ${combinedStyle ? `style="${combinedStyle}"` : ""}>`
          htmlContent += `<table class="extracted-table">`

          element.tableData.rows.forEach((row, rowIndex) => {
            htmlContent += `<tr>`
            row.cells.forEach((cell) => {
              const cellTag = row.isHeader ? "th" : "td"
              const alignStyle = cell.alignment ? `text-align: ${cell.alignment};` : ""
              const colSpan = cell.colSpan ? `colspan="${cell.colSpan}"` : ""
              const rowSpan = cell.rowSpan ? `rowspan="${cell.rowSpan}"` : ""
              htmlContent += `<${cellTag} ${colSpan} ${rowSpan} style="${alignStyle}">${cell.content}</${cellTag}>`
            })
            htmlContent += `</tr>`
          })

          htmlContent += `</table></div>`
        } else if (element.type === "heading") {
          htmlContent += `<div class="heading element" ${combinedStyle ? `style="${combinedStyle}"` : ""}>${element.content}</div>`
        } else if (element.type === "subheading") {
          htmlContent += `<div class="subheading element" ${combinedStyle ? `style="${combinedStyle}"` : ""}>${element.content}</div>`
        } else if (element.type === "reference") {
          htmlContent += `<div class="reference element" ${combinedStyle ? `style="${combinedStyle}"` : ""}>${element.content}</div>`
        } else if (element.type === "header") {
          htmlContent += `<div class="header element" ${combinedStyle ? `style="${combinedStyle}"` : ""}>${element.content}</div>`
        } else if (element.type === "footer") {
          htmlContent += `<div class="footer element" ${combinedStyle ? `style="${combinedStyle}"` : ""}>${element.content}</div>`
        } else if (element.type === "page-number") {
          htmlContent += `<div class="page-number-element element" ${combinedStyle ? `style="${combinedStyle}"` : ""}>${element.content}</div>`
        } else if (element.type === "line") {
          htmlContent += `<div class="line element" ${combinedStyle ? `style="${combinedStyle}"` : ""}></div>`
        } else {
          htmlContent += `<div class="text element" ${combinedStyle ? `style="${combinedStyle}"` : ""}>${element.content}</div>`
        }
      })

      htmlContent += `</div>` // Close page div
    })

    htmlContent += `
      </body>
      </html>
    `

    return htmlContent
  }

  // Helper function to get the word for "Page" in different languages
  const getPageWordInLanguage = (langCode: string): string => {
    const pageTranslations: Record<string, string> = {
      ara: "صفحة",
      eng: "Page",
      fra: "Page",
      deu: "Seite",
      spa: "Página",
      ita: "Pagina",
      por: "Página",
      rus: "Страница",
      chi_sim: "页",
      chi_tra: "頁",
      jpn: "ページ",
      kor: "페이지",
      hin: "पृष्ठ",
      urd: "صفحہ",
      fas: "صفحه",
      heb: "עמוד",
      tur: "Sayfa",
      vie: "Trang",
      tha: "หน้า",
    }

    return pageTranslations[langCode] || "Page"
  }

  const downloadWordDocument = () => {
    if (!pageTexts.length) return

    try {
      // Create HTML content for Word with enhanced formatting
      const htmlContent = createEnhancedDocument(pageTexts, "doc")

      // Create a blob with the HTML content
      const blob = new Blob([htmlContent], { type: "application/msword" })

      // Download the document
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = file ? `${file.name.replace(".pdf", "")}.doc` : "extracted-text.doc"
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (error) {
      console.error("Error generating Word document:", error)
      setError(error instanceof Error ? error.message : "Failed to generate Word document")
    }
  }

  const downloadPdfDocument = () => {
    if (!pageTexts.length) return

    try {
      // Create HTML content for PDF with enhanced formatting
      const htmlContent = createEnhancedDocument(pageTexts, "pdf")

      // Use html2pdf library to generate PDF
      const html2pdf = (window as any).html2pdf

      if (!html2pdf) {
        throw new Error("HTML2PDF library not available")
      }

      // Create a temporary container for the HTML content
      const container = document.createElement("div")
      container.innerHTML = htmlContent
      container.style.position = "absolute"
      container.style.left = "-9999px"
      document.body.appendChild(container)

      // Generate PDF
      const filename = file ? `${file.name.replace(".pdf", "")}_extracted.pdf` : "extracted-text.pdf"

      const options = {
        margin: 10,
        filename: filename,
        image: { type: "jpeg", quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, logging: false },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
      }

      html2pdf()
        .from(container)
        .set(options)
        .save()
        .then(() => {
          // Clean up
          document.body.removeChild(container)
        })
        .catch((error) => {
          console.error("Error generating PDF:", error)
          setError("Failed to generate PDF: " + (error.message || "Unknown error"))
          document.body.removeChild(container)
        })
    } catch (error) {
      console.error("Error generating PDF document:", error)
      setError(error instanceof Error ? error.message : "Failed to generate PDF document")
    }
  }

  return (
    <div className="container mx-auto py-10">
      {/* Load PDF.js library */}
      <Script
        src="https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js"
        onLoad={() => {
          // Set worker path for PDF.js
          const pdfjsLib = (window as any).pdfjsLib
          if (pdfjsLib) {
            pdfjsLib.GlobalWorkerOptions.workerSrc =
              "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js"
            setScriptsLoaded((prev) => ({ ...prev, pdfjs: true }))
            console.log("PDF.js loaded successfully")
          }
        }}
        onError={() => {
          setError("Failed to load PDF.js library")
        }}
      />

      {/* Load Tesseract.js library */}
      <Script
        src="https://cdn.jsdelivr.net/npm/tesseract.js@4.1.1/dist/tesseract.min.js"
        onLoad={() => {
          setScriptsLoaded((prev) => ({ ...prev, tesseract: true }))
          console.log("Tesseract.js loaded successfully")
        }}
        onError={() => {
          setError("Failed to load Tesseract.js library")
        }}
      />

      {/* Load HTML2PDF library */}
      <Script
        src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"
        onLoad={() => {
          setScriptsLoaded((prev) => ({ ...prev, html2pdf: true }))
          console.log("HTML2PDF loaded successfully")
        }}
        onError={() => {
          setError("Failed to load HTML2PDF library")
        }}
      />

      <Card className="w-full max-w-4xl mx-auto">
        <CardHeader>
          <CardTitle className="text-2xl">Multilingual PDF OCR Converter</CardTitle>
          <CardDescription>Extract text from PDF files with structure preservation</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs defaultValue="settings" value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="settings">
                <Settings className="mr-2 h-4 w-4" />
                Settings
              </TabsTrigger>
              <TabsTrigger value="preview" disabled={!pdfPreview}>
                <Eye className="mr-2 h-4 w-4" />
                Preview
              </TabsTrigger>
            </TabsList>
            <TabsContent value="settings">
              <form onSubmit={handleSubmit} className="space-y-6">
                <div className="grid w-full items-center gap-4">
                  <div className="flex flex-col space-y-2">
                    <label htmlFor="pdf-upload" className="sr-only">
                      Upload PDF
                    </label>
                    <div className="border-2 border-dashed border-gray-300 rounded-lg p-6 text-center cursor-pointer hover:bg-gray-50 transition-colors">
                      <input id="pdf-upload" type="file" accept=".pdf" onChange={handleFileChange} className="hidden" />
                      <label htmlFor="pdf-upload" className="cursor-pointer flex flex-col items-center">
                        <Upload className="h-10 w-10 text-gray-400 mb-2" />
                        <span className="text-sm font-medium">
                          {file ? file.name : "Click to upload or drag and drop"}
                        </span>
                        <span className="text-xs text-gray-500 mt-1">PDF files only (max 50MB)</span>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="flex flex-col space-y-1.5">
                    <label className="text-sm font-medium">Select Languages (for mixed language documents)</label>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2 p-2 border rounded-md max-h-48 overflow-y-auto">
                      {LANGUAGES.map((language) => (
                        <div key={language.code} className="flex items-center space-x-2">
                          <Checkbox
                            id={`lang-${language.code}`}
                            checked={selectedLanguages.includes(language.code)}
                            onCheckedChange={(checked) => {
                              if (checked) {
                                setSelectedLanguages((prev) => [...prev, language.code])
                              } else {
                                // Don't allow removing the last language
                                if (selectedLanguages.length > 1) {
                                  setSelectedLanguages((prev) => prev.filter((code) => code !== language.code))
                                }
                              }
                            }}
                          />
                          <Label htmlFor={`lang-${language.code}`} className="text-sm">
                            {language.name}
                          </Label>
                        </div>
                      ))}
                    </div>
                    <p className="text-xs text-gray-500">
                      Select multiple languages for documents with mixed content. Processing time increases with more
                      languages.
                    </p>
                  </div>

                  <div className="space-y-4 border rounded-md p-4">
                    <h3 className="font-medium">Structure Preservation Options</h3>
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="preserve-layout"
                        checked={preserveLayout}
                        onCheckedChange={(checked) => setPreserveLayout(checked as boolean)}
                      />
                      <Label htmlFor="preserve-layout" className="text-sm text-gray-700">
                        Preserve original document layout (position of elements)
                      </Label>
                    </div>

                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="enhanced-structure"
                        checked={enhancedStructureDetection}
                        onCheckedChange={(checked) => setEnhancedStructureDetection(checked as boolean)}
                      />
                      <Label htmlFor="enhanced-structure" className="text-sm text-gray-700">
                        Enhanced structure detection (headers, footers, page numbers, etc.)
                      </Label>
                    </div>

                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="extract-images"
                        checked={extractImages}
                        onCheckedChange={(checked) => setExtractImages(checked as boolean)}
                      />
                      <Label htmlFor="extract-images" className="text-sm text-gray-700">
                        Include page images in output documents
                      </Label>
                    </div>
                  </div>
                </div>

                {!areScriptsReady() && (
                  <div className="p-4 bg-yellow-50 text-yellow-600 rounded-md">
                    Loading required libraries... Please wait.
                  </div>
                )}

                {file && (
                  <div className="flex justify-center">
                    <Button
                      type="submit"
                      disabled={isProcessing || !file || !areScriptsReady()}
                      className="w-full max-w-xs"
                    >
                      <FileText className="mr-2 h-4 w-4" />
                      {isProcessing ? "Processing..." : "Extract Text"}
                    </Button>
                  </div>
                )}

                {isProcessing && (
                  <div className="space-y-2">
                    <div className="text-sm text-center">
                      {currentStep} ({progress}%)
                    </div>
                    <Progress value={progress} className="w-full" />
                  </div>
                )}

                {error && (
                  <Alert variant="destructive">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Error</AlertTitle>
                    <AlertDescription>
                      {error}
                      {debugInfo && (
                        <div className="mt-2 text-xs">
                          <details>
                            <summary>Debug Information</summary>
                            <pre className="mt-2 whitespace-pre-wrap">{debugInfo}</pre>
                          </details>
                        </div>
                      )}
                    </AlertDescription>
                  </Alert>
                )}

                {resultText && (
                  <div className="mt-6 space-y-4">
                    <div className="text-sm font-medium">Extracted Text:</div>
                    <div
                      className={`p-4 bg-gray-50 rounded-md text-${dominantDirection === "rtl" ? "right" : "left"} overflow-auto max-h-60 whitespace-pre-wrap`}
                      dir={dominantDirection}
                    >
                      {resultText}
                    </div>
                  </div>
                )}
              </form>
            </TabsContent>
            <TabsContent value="preview">
              {pdfPreview && (
                <div className="border rounded-md p-4">
                  <h3 className="font-medium mb-4">Document Preview</h3>
                  <div
                    ref={pdfContainerRef}
                    className="bg-white border overflow-auto max-h-[600px]"
                    dangerouslySetInnerHTML={{ __html: pdfPreview }}
                  />
                </div>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
        {resultText && (
          <CardFooter className="flex justify-center gap-4 flex-wrap">
            <Button onClick={downloadTextFile} variant="outline">
              <Download className="mr-2 h-4 w-4" />
              Download as TXT
            </Button>
            <Button onClick={downloadWordDocument} variant="outline">
              <FileWord className="mr-2 h-4 w-4" />
              Download as DOC
            </Button>
            <Button onClick={downloadPdfDocument} variant="default">
              <FilePdf className="mr-2 h-4 w-4" />
              Download as PDF
            </Button>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}
