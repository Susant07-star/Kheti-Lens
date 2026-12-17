import { NextResponse } from "next/server";
import {
  fetchNearbyOutbreaksContext,
  NearbyReportsValidationError,
  parseNearbyReportsRequestPayload,
} from "@/lib/server/nearby-reports";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

export async function POST(request: Request) {
  let rawPayload: unknown;
  try {
    rawPayload = await request.json();
  } catch {
    return NextResponse.json(
      {
        code: "INVALID_JSON",
        error: "Request body must be valid JSON.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let confirmedArea;
  try {
    confirmedArea = parseNearbyReportsRequestPayload(rawPayload);
  } catch (error) {
    if (error instanceof NearbyReportsValidationError) {
      return NextResponse.json(
        {
          code: error.code,
          error: error.message,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        code: "INVALID_NEARBY_REPORTS_REQUEST",
        error: "Invalid nearby reports request payload.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const nearbyEnvelope = await fetchNearbyOutbreaksContext(confirmedArea);
  return NextResponse.json(nearbyEnvelope, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
