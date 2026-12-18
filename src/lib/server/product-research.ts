import type { ContextEnvelope } from "@/types/context";

const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
const OFFICIAL_RESEARCH_DOMAINS = [
  "npponepal.gov.np",
  "moald.gov.np",
  "doanepal.gov.np",
  "cabi.org",
  "bioprotectionportal.com",
] as const;
const MAX_RESULTS = 6;
const DEFAULT_TIMEOUT_MS = 8_000;

export interface ProductResearchRequest {
  productName: string;
  activeIngredient?: string;
  formulation?: string;
  crop: string;
  targetPest?: string;
}

export interface ProductResearchSource {
  title: string;
  url: string;
  excerpt: string;
  excerpt_status: "unverified_search_excerpt";
  published_date: string | null;
  source_scope: "nepal_official" | "reference";
}

export interface ProductResearchData {
  research_provider: "Tavily Search";
  requested_product: ProductResearchRequest;
  sources: ProductResearchSource[];
  source_lookup_status: "sources_found" | "no_sources_found" | "not_searched";
  label_match_status: "not_verified";
  adviser_verification_status: "not_checked";
  web_dosage_and_phi: null;
  next_step: string;
}

export class ProductResearchValidationError extends Error {
  readonly code = "INVALID_PRODUCT_RESEARCH_REQUEST";
}

export interface ProductResearchOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
}

interface TavilyResult {
  title: string;
  url: string;
  excerpt: string;
  publishedDate: string | null;
  sourceScope: ProductResearchSource["source_scope"];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanRequiredText(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new ProductResearchValidationError(`${field} is required.`);
  }
  const clean = value.trim().replace(/\s+/g, " ");
  const containsControlCharacter = Array.from(clean).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f);
  });
  if (!clean || clean.length > 120 || containsControlCharacter) {
    throw new ProductResearchValidationError(
      `${field} must be 1–120 printable characters.`
    );
  }
  return clean;
}

function cleanOptionalText(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return cleanRequiredText(value, field);
}

export function parseProductResearchRequest(
  value: unknown
): ProductResearchRequest {
  if (!isRecord(value)) {
    throw new ProductResearchValidationError("Request body must be an object.");
  }
  return {
    productName: cleanRequiredText(value.product_name, "product_name"),
    activeIngredient: cleanOptionalText(
      value.active_ingredient,
      "active_ingredient"
    ),
    formulation: cleanOptionalText(value.formulation, "formulation"),
    crop: cleanRequiredText(value.crop, "crop"),
    targetPest: cleanOptionalText(value.target_pest, "target_pest"),
  };
}

function isApprovedResearchUrl(
  value: unknown
): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      (hostname === "gov.np" ||
        hostname.endsWith(".gov.np") ||
        hostname === "cabi.org" ||
        hostname.endsWith(".cabi.org") ||
        hostname === "bioprotectionportal.com" ||
        hostname.endsWith(".bioprotectionportal.com"))
    );
  } catch {
    return false;
  }
}

function getSourceScope(url: string): ProductResearchSource["source_scope"] {
  return new URL(url).hostname.toLowerCase().endsWith(".gov.np") ||
    new URL(url).hostname.toLowerCase() === "gov.np"
    ? "nepal_official"
    : "reference";
}

function buildQuery(request: ProductResearchRequest): string {
  const identifiers = [
    `trade name "${request.productName}"`,
    request.activeIngredient ? `active ingredient "${request.activeIngredient}"` : "",
    request.formulation ? `formulation "${request.formulation}"` : "",
  ].filter(Boolean);
  return `Nepal registered pesticide approved label for ${identifiers.join(", ")}; crop "${request.crop}"${request.targetPest ? `; target pest "${request.targetPest}"` : ""}. Find official registration or approved label source. Do not infer or calculate application directions.`;
}

function parseTavilyResults(payload: unknown): TavilyResult[] {
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    throw new Error("Tavily response did not include a results list.");
  }
  const results: TavilyResult[] = [];
  const seen = new Set<string>();
  for (const item of payload.results) {
    if (
      !isRecord(item) ||
      typeof item.title !== "string" ||
      typeof item.url !== "string" ||
      !item.title.trim() ||
      !isApprovedResearchUrl(item.url)
    ) continue;
    const url = new URL(item.url).toString();
    if (seen.has(url)) continue;
    seen.add(url);
    results.push({
      title: item.title.trim().slice(0, 240),
      url,
      excerpt:
        typeof item.content === "string" ? item.content.trim().slice(0, 1_200) : "",
      publishedDate:
        typeof item.published_date === "string" ? item.published_date : null,
      sourceScope: getSourceScope(url),
    });
    if (results.length >= MAX_RESULTS) break;
  }
  return results;
}

function makeEnvelope(
  retrievedAt: string | null,
  request: ProductResearchRequest,
  status: "available" | "unavailable",
  sources: ProductResearchSource[],
  errorMessage?: string
): ContextEnvelope<ProductResearchData> {
  return {
    source: "Tavily Search (official Nepal pesticide sources and references)",
    retrieved_at: retrievedAt,
    valid_time: null,
    geographic_resolution: "none",
    status,
    data: {
      research_provider: "Tavily Search",
      requested_product: request,
      sources,
      source_lookup_status:
        status === "unavailable"
          ? "not_searched"
          : sources.length > 0
            ? "sources_found"
            : "no_sources_found",
      label_match_status: "not_verified",
      adviser_verification_status: "not_checked",
      web_dosage_and_phi: null,
      next_step:
        "Use the camera to read the product label aloud. Explain only legible directions shown for the farmer's stated crop and use. Treat Tavily excerpts as unverified references; if the label is unclear or conflicts with the farmer-reported JTA direction, ask the farmer to confirm with the JTA before spraying.",
    },
    ...(errorMessage ? { error_message: errorMessage } : {}),
  };
}

export async function fetchProductResearch(
  request: ProductResearchRequest,
  options: ProductResearchOptions = {}
): Promise<ContextEnvelope<ProductResearchData>> {
  const retrievedAt = (options.now ?? (() => new Date()))().toISOString();
  const apiKey = options.env
    ? options.env.TAVILY_API_KEY
    : process.env.TAVILY_API_KEY;
  if (!apiKey?.trim()) {
    return makeEnvelope(
      retrievedAt,
      request,
      "unavailable",
      [],
      "TAVILY_API_KEY is not configured on the server."
    );
  }

  let response: Response;
  try {
    response = await (options.fetchImpl ?? globalThis.fetch)(TAVILY_SEARCH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey.trim()}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        query: buildQuery(request),
        search_depth: "advanced",
        max_results: MAX_RESULTS,
        include_domains: [...OFFICIAL_RESEARCH_DOMAINS],
        include_domains_mode: "restrict",
        country: "nepal",
        include_answer: false,
        include_raw_content: false,
        include_published_date: true,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch {
    return makeEnvelope(
      retrievedAt,
      request,
      "unavailable",
      [],
      "Tavily product research request failed or timed out."
    );
  }

  if (!response.ok) {
    return makeEnvelope(
      retrievedAt,
      request,
      "unavailable",
      [],
      `Tavily product research failed with HTTP ${response.status}.`
    );
  }

  try {
    const sources = parseTavilyResults(await response.json()).map((result) => ({
      title: result.title,
      url: result.url,
      excerpt: result.excerpt,
      excerpt_status: "unverified_search_excerpt" as const,
      published_date: result.publishedDate,
      source_scope: result.sourceScope,
    }));
    return makeEnvelope(retrievedAt, request, "available", sources);
  } catch {
    return makeEnvelope(
      retrievedAt,
      request,
      "unavailable",
      [],
      "Tavily product research returned an invalid response."
    );
  }
}
