import { NextResponse } from "next/server";
import {
  fetchSeasonalAlertsContext,
  parseSeasonalAlertsRequestPayload,
  SeasonalAlertsValidationError,
} from "@/lib/server/seasonal-alerts";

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

  let parsedRequest;
  try {
    parsedRequest = parseSeasonalAlertsRequestPayload(rawPayload);
  } catch (error) {
    if (error instanceof SeasonalAlertsValidationError) {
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
        code: "INVALID_ALERTS_REQUEST",
        error: "Invalid seasonal alerts request payload.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const alertsEnvelope = await fetchSeasonalAlertsContext(
    parsedRequest.area,
    parsedRequest.crop
  );

  return NextResponse.json(alertsEnvelope, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
