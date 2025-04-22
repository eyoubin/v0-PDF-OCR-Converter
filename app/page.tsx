"use client"

import type React from "react"

import { useState, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Upload, FileText, Download, FileIcon as FileWord } from "lucide-react"
import Script from "next/script"

interface PageText {
  pageNumber: number
  text: string
}

export default function PDFOCRConverter() {
  const [file, setFile] = useState<File | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [resultText, setResultText] = useState<string | null>(null)
  const [pageTexts, setPageTexts] = useState<PageText[]>([])
  const [error, setError] = useState<string | null>(null)
  const [scriptsLoaded, setScriptsLoaded] = useState({
    pdfjs: false,
    tesseract: false,
    docx: false,
  })

  // Reference to track if we've already attempted to load the docx script
  const docxScriptAttempted = useRef(false)

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0])
      setResultText(null)
      setPageTexts([])
      setError(null)
    }
  }

  const areScriptsReady = () => {
    return scriptsLoaded.pdfjs && scriptsLoaded.tesseract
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
    setPageTexts([])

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

      // Initialize Tesseract worker with Arabic language
      const worker = await Tesseract.createWorker({
        logger: (m) => {
          console.log(m)
          if (m.status === "recognizing text") {
            setProgress(Math.floor(m.progress * 100))
          }
        },
      })

      await worker.loadLanguage("ara")
      await worker.initialize("ara")

      // Load the PDF document
      const fileArrayBuffer = await file.arrayBuffer()
      const pdfDoc = await pdfjsLib.getDocument({ data: fileArrayBuffer }).promise
      const numPages = pdfDoc.numPages

      let fullText = ""
      const extractedPageTexts: PageText[] = []

      // Process each page
      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        // Get the page
        const page = await pdfDoc.getPage(pageNum)

        // Render the page to a canvas
        const viewport = page.getViewport({ scale: 2.0 }) // Higher scale for better OCR
        const canvas = document.createElement("canvas")
        const context = canvas.getContext("2d")
        canvas.height = viewport.height
        canvas.width = viewport.width

        await page.render({
          canvasContext: context,
          viewport: viewport,
        }).promise

        // Get image data from canvas
        const imageData = canvas.toDataURL("image/png")

        // Recognize text with Tesseract
        const { data } = await worker.recognize(imageData)

        // Store the text with page number
        extractedPageTexts.push({
          pageNumber: pageNum,
          text: data.text,
        })

        fullText += `--- Page ${pageNum} ---\n\n${data.text}\n\n`

        // Update progress for page completion
        setProgress(Math.floor((pageNum / numPages) * 100))
      }

      await worker.terminate()
      setResultText(fullText)
      setPageTexts(extractedPageTexts)
    } catch (error) {
      console.error("Error processing PDF:", error)
      setError(error instanceof Error ? error.message : "Failed to process PDF")
    } finally {
      setIsProcessing(false)
      setProgress(100)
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

  // Function to create a simple Word document without the docx.js library
  const createSimpleWordDoc = (pageTexts: PageText[]) => {
    // Create a simple HTML document that can be opened in Word
    let htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Extracted Text</title>
        <style>
          body { font-family: Arial, sans-serif; direction: rtl; }
          .page { page-break-after: always; margin: 20px 0; }
          .page-number { text-align: center; font-size: 18px; font-weight: bold; margin: 20px 0; }
          .page-content { text-align: right; white-space: pre-wrap; }
          /* Last page shouldn't have a page break after it */
          .page:last-child { page-break-after: auto; }
        </style>
      </head>
      <body>
    `

    // Add each page's content
    pageTexts.forEach((page, index) => {
      htmlContent += `
        <div class="page">
          <div class="page-number">Page ${page.pageNumber}</div>
          <div class="page-content">${page.text}</div>
        </div>
      `
    })

    htmlContent += `
      </body>
      </html>
    `

    return htmlContent
  }

  const downloadWordDocument = () => {
    if (!pageTexts.length) return

    try {
      // Create HTML content for Word
      const htmlContent = createSimpleWordDoc(pageTexts)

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

      <Card className="w-full max-w-2xl mx-auto">
        <CardHeader>
          <CardTitle className="text-2xl">Arabic PDF OCR Converter</CardTitle>
          <CardDescription>Extract Arabic text from PDF files using OCR technology</CardDescription>
        </CardHeader>
        <CardContent>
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
                    <span className="text-sm font-medium">{file ? file.name : "Click to upload or drag and drop"}</span>
                    <span className="text-xs text-gray-500 mt-1">PDF files only</span>
                  </label>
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
                <div className="text-sm text-center">Processing PDF... {progress}%</div>
                <Progress value={progress} className="w-full" />
              </div>
            )}

            {error && <div className="p-4 bg-red-50 text-red-600 rounded-md">Error: {error}</div>}

            {resultText && (
              <div className="mt-6 space-y-4">
                <div className="text-sm font-medium">Extracted Text:</div>
                <div
                  className="p-4 bg-gray-50 rounded-md text-right overflow-auto max-h-60 whitespace-pre-wrap"
                  dir="rtl"
                  lang="ar"
                >
                  {resultText}
                </div>
              </div>
            )}
          </form>
        </CardContent>
        {resultText && (
          <CardFooter className="flex justify-center gap-4">
            <Button onClick={downloadTextFile} variant="outline">
              <Download className="mr-2 h-4 w-4" />
              Download as TXT
            </Button>
            <Button onClick={downloadWordDocument} variant="default">
              <FileWord className="mr-2 h-4 w-4" />
              Download as DOC
            </Button>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}
