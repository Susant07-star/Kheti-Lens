import { NextResponse } from "next/server";
import {
  fetchOpenMeteoWeatherContext,
  parseWeatherRequestPayload,
  WeatherRequestValidationError,
} from "@/lib/server/open-meteo";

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
    confirmedArea = parseWeatherRequestPayload(rawPayload);
  } catch (error) {
    if (error instanceof WeatherRequestValidationError) {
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
        code: "INVALID_WEATHER_REQUEST",
        error: "Invalid weather research request payload.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const weatherEnvelope = await fetchOpenMeteoWeatherContext(confirmedArea);
  return NextResponse.json(weatherEnvelope, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
