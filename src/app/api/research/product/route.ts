import { NextResponse } from "next/server";
import {
  fetchProductResearch,
  parseProductResearchRequest,
  ProductResearchValidationError,
} from "@/lib/server/product-research";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" } as const;

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { code: "INVALID_JSON", error: "Request body must be valid JSON." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let productRequest;
  try {
    productRequest = parseProductResearchRequest(payload);
  } catch (error) {
    if (error instanceof ProductResearchValidationError) {
      return NextResponse.json(
        { code: error.code, error: error.message },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }
    return NextResponse.json(
      {
        code: "INVALID_PRODUCT_RESEARCH_REQUEST",
        error: "Invalid product research request payload.",
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const envelope = await fetchProductResearch(productRequest);
  return NextResponse.json(envelope, {
    status: 200,
    headers: NO_STORE_HEADERS,
  });
}
