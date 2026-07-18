import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "No résumé file uploaded." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    let extractedText = "";

    const fileName = file.name.toLowerCase();
    if (fileName.endsWith(".pdf") || file.type.includes("pdf")) {
      try {
        const pdfParseModule: any = await import("pdf-parse");
        const pdfParse = (pdfParseModule.default || pdfParseModule) as (buffer: Buffer) => Promise<{ text: string }>;
        const pdfData = await pdfParse(buffer);
        extractedText = pdfData.text || "";
      } catch (err) {
        console.error("PDF parse error:", err);
        extractedText = buffer.toString("utf-8").replace(/[^\x20-\x7E\n]/g, " ");
      }
    } else if (fileName.endsWith(".txt") || fileName.endsWith(".md")) {
      extractedText = buffer.toString("utf-8");
    } else {
      // For DOC/DOCX or generic formats, extract readable text characters
      extractedText = buffer
        .toString("utf-8")
        .replace(/[^\x20-\x7E\n]/g, " ")
        .replace(/\s+/g, " ");
    }

    // Clean up whitespace and limit length to ensure it fits comfortably in Gemini's prompt token budget
    const cleanText = extractedText
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, 4000);

    const wordCount = cleanText.split(/\s+/).filter(Boolean).length;

    if (!cleanText || wordCount < 10) {
      return NextResponse.json({
        error: "Could not extract enough text from the uploaded file. Please make sure the document contains selectable text.",
        extractedText: cleanText,
        filename: file.name,
        wordCount,
      });
    }

    return NextResponse.json({
      success: true,
      extractedText: cleanText,
      filename: file.name,
      wordCount,
    });
  } catch (error) {
    console.error("Error processing résumé upload:", error);
    return NextResponse.json({ error: "Failed to parse uploaded résumé document." }, { status: 500 });
  }
}
