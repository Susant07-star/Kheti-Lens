import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/summary-pdf", () => ({
  renderSummaryPdf: vi.fn(),
}));

import { renderSummaryPdf } from "@/lib/server/summary-pdf";
import { POST } from "./route";

describe("POST /api/reports/summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects an incomplete report packet", async () => {
    const request = new NextRequest(
      "http://localhost/api/reports/summary",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ evidenceFrames: [] }),
      }
    );

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "INVALID_SUMMARY_REPORT_INPUT",
    });
  });

  it("returns an attachment named summary.pdf", async () => {
    vi.mocked(renderSummaryPdf).mockResolvedValue(
      Buffer.from([37, 80, 68, 70])
    );
    const request = new NextRequest(
      "http://localhost/api/reports/summary",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: { mode: "VISUAL_ONLY" },
          evidenceFrames: [],
          ledger: [],
          transcript: [],
          farmerNotes: "",
          weatherEnvelope: null,
          nearbyReportsEnvelope: null,
          agricultureContactsEnvelope: null,
        }),
      }
    );

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toContain(
      'filename="summary.pdf"'
    );
  });

  it("retains valid base64 JPEG evidence frames and strips invalid frame data URLs before PDF rendering", async () => {
    vi.mocked(renderSummaryPdf).mockResolvedValue(
      Buffer.from([37, 80, 68, 70])
    );
    const validFrame = {
      id: "f1",
      dataUrl: "data:image/jpeg;base64,/9j/4AAQ",
      capturedAt: "2026-12-18T08:00:00.000Z",
      requestedPart: "whole_plant",
      note: "Whole plant",
    };
    const invalidFrame = {
      id: "f2",
      dataUrl: "not-a-valid-data-url",
      capturedAt: "2026-12-18T08:01:00.000Z",
      requestedPart: "leaf_upper",
      note: "Invalid",
    };

    const request = new NextRequest(
      "http://localhost/api/reports/summary",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: { mode: "VISUAL_ONLY" },
          evidenceFrames: [validFrame, invalidFrame],
          ledger: [],
          transcript: [],
          farmerNotes: "",
          weatherEnvelope: null,
          nearbyReportsEnvelope: null,
          agricultureContactsEnvelope: null,
        }),
      }
    );

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(renderSummaryPdf).toHaveBeenCalledOnce();
    const [passedInput] = vi.mocked(renderSummaryPdf).mock.calls[0];
    expect(passedInput.evidenceFrames).toHaveLength(1);
    expect(passedInput.evidenceFrames[0].id).toBe("f1");
  });
});
