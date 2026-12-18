import { NextResponse } from "next/server";
import {
  FinalTriageValidationError,
  parseFinalTriageRequest,
  runFinalTriage,
} from "@/lib/server/final-triage";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(request: Request) {
  if (request.headers.get("content-length")) {
    const contentLength = Number(request.headers.get("content-length"));
    if (!Number.isFinite(contentLength) || contentLength > 5_000_000) {
      return NextResponse.json(
        {
          code: "TRIAGE_REQUEST_TOO_LARGE",
          error: "Evidence packet is too large. Delete one or more frames and retry.",
        },
        { status: 413, headers: NO_STORE_HEADERS }
      );
    }
  }

  let rawPayload: unknown;
  try {
    rawPayload = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_JSON", error: "Request body must be valid JSON." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let parsedRequest;
  try {
    parsedRequest = parseFinalTriageRequest(rawPayload);
  } catch (error) {
    if (error instanceof FinalTriageValidationError) {
      return NextResponse.json(
        { code: error.code, error: error.message },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      { code: "INVALID_TRIAGE_REQUEST", error: "Invalid final triage request." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const outcome = await runFinalTriage(parsedRequest);
  if (!outcome.ok) {
    return NextResponse.json(
      { code: outcome.code, error: outcome.message },
      { status: outcome.status, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    {
      report: outcome.report,
      experimental_agri_net: outcome.experimentalAgriNet,
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
