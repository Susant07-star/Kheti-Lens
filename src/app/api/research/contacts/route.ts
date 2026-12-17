import { NextResponse } from "next/server";
import {
  AgricultureContactsValidationError,
  fetchAgricultureContactsContext,
  parseAgricultureContactsRequestPayload,
} from "@/lib/server/agriculture-contacts";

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
    confirmedArea = parseAgricultureContactsRequestPayload(rawPayload);
  } catch (error) {
    if (error instanceof AgricultureContactsValidationError) {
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
        code: "INVALID_CONTACTS_REQUEST",
        error: "Invalid agriculture contacts request payload.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const contactsEnvelope = await fetchAgricultureContactsContext(confirmedArea);
  return NextResponse.json(contactsEnvelope, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
