import { NextResponse } from "next/server";
import {
  LiveTokenProvisionError,
  LiveTokenValidationError,
  provisionLiveEphemeralToken,
} from "@/lib/server/live-token";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
} as const;

export async function POST(request: Request) {
  let rawPayload: unknown = {};
  const rawText = await request.text();
  if (rawText.trim().length > 0) {
    try {
      rawPayload = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        {
          code: "INVALID_JSON",
          error: "Request body must be valid JSON.",
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
  }

  if (
    typeof rawPayload === "object" && rawPayload !== null &&
    "mode" in rawPayload && ["adviser_scribe", "case_follow_up"].includes(String((rawPayload as { mode?: unknown }).mode))
  ) {
    return NextResponse.json(
      { code: "USE_CASE_SCRIBE_ROUTE", error: "Case voice sessions require case authorization." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const tokenPayload = await provisionLiveEphemeralToken(
      rawPayload as Record<string, unknown>
    );
    return NextResponse.json(tokenPayload, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    if (error instanceof LiveTokenValidationError) {
      return NextResponse.json(
        {
          code: error.code,
          error: error.message,
        },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    if (error instanceof LiveTokenProvisionError) {
      return NextResponse.json(
        {
          code: error.code,
          error: error.message,
        },
        { status: error.statusCode, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        code: "LIVE_TOKEN_INTERNAL_ERROR",
        error: "Failed to provision short-lived Live session token.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }
}
