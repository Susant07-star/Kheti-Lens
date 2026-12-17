import { NextResponse } from "next/server";
import {
  fetchSoilResearch,
  parseSoilResearchRequestPayload,
  SoilResearchError,
  SoilResearchValidationError,
} from "@/lib/server/soil-research";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

export async function POST(request: Request) {
  let rawPayload: unknown;
  try {
    rawPayload = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_JSON", error: "Request body must be valid JSON." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let area;
  try {
    area = parseSoilResearchRequestPayload(rawPayload);
  } catch (error) {
    if (error instanceof SoilResearchValidationError) {
      return NextResponse.json(
        { code: error.code, error: error.message },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        code: "INVALID_SOIL_RESEARCH_REQUEST",
        error: "Invalid soil research request payload.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await fetchSoilResearch(area);
    return NextResponse.json(result, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    const message =
      error instanceof SoilResearchError
        ? error.message
        : "Soil research could not be completed.";
    return NextResponse.json(
      { code: "SOIL_RESEARCH_UNAVAILABLE", error: message },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }
}
