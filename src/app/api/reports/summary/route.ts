import { existsSync } from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { renderSummaryPdf } from "@/lib/server/summary-pdf";
import type { EvidencePacketPdfInput } from "@/lib/summary-pdf";

export const runtime = "nodejs";

const SUPPORTED_DATA_IMAGE_RE = /^data:image\/(?:jpeg|jpg|png);base64,[A-Za-z0-9+/]+={0,2}$/;

export async function POST(request: NextRequest) {
  try {
    const input = (await request.json()) as EvidencePacketPdfInput;
    if (!input?.area || !Array.isArray(input.evidenceFrames)) {
      return NextResponse.json(
        { error: "INVALID_SUMMARY_REPORT_INPUT" },
        { status: 400 }
      );
    }
    const localFontPath = path.join(
      process.cwd(),
      "public",
      "fonts",
      "NotoSansDevanagari.ttf"
    );
    const fontSrc = existsSync(localFontPath)
      ? localFontPath
      : new URL("/fonts/NotoSansDevanagari.ttf", request.url).toString();

    const sanitizedInput: EvidencePacketPdfInput = {
      ...input,
      evidenceFrames: input.evidenceFrames
        .filter(
          (frame) =>
            typeof frame?.dataUrl === "string" &&
            SUPPORTED_DATA_IMAGE_RE.test(frame.dataUrl)
        )
        .slice(0, 6),
    };

    const pdf = await renderSummaryPdf(sanitizedInput, fontSrc);
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="summary.pdf"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Summary PDF generation failed", error);
    return NextResponse.json(
      { error: "SUMMARY_PDF_GENERATION_FAILED" },
      { status: 500 }
    );
  }
}
