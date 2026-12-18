import {
  parseWeatherRequestPayload,
  WeatherRequestValidationError,
} from "@/lib/server/open-meteo";
import type {
  AgricultureContactItem,
  AgricultureContactsContextData,
  ConfirmedArea,
  ContextEnvelope,
  GeographicResolution,
  VerifiedOfficeLocation,
} from "@/types/context";
import { getSupabaseServerConfig } from "@/lib/server/env";

const DEFAULT_TIMEOUT_MS = 8_000;
const SOURCE_VERIFY_TIMEOUT_MS = 4_000;
const NOMINATIM_TIMEOUT_MS = 4_000;
const MAX_CONTACTS_RETURNED = 4;
const MAX_TAVILY_SEARCH_RESULTS = 8;
const MAX_TAVILY_FALLBACK_RESULTS = 12;
const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";
const DEMO_DIRECTORY_SOURCE = "Kheti Lens demo partner directory";

type DemoPartnerDirectoryRow = {
  display_name: string;
  organization_type: string;
  is_demo: boolean;
  district: string;
  municipality: string;
  service_area: string | null;
  phone_display: string | null;
  website_url: string | null;
  verified_source_url: string | null;
  latitude: number | null;
  longitude: number | null;
};

type VerifiedPartnerDirectoryRow = {
  display_name: string;
  district: string;
  municipality: string;
  service_area: string | null;
  verified_source_url: string;
  phone_display: string | null;
};

export const AGRICULTURE_CONTACTS_SOURCE =
  "Tavily Search + Official Nepal Government Source Verification (Krishi Gyan Kendra / Municipal Krishi Shakha)";

class TavilySearchError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly retryable = false
  ) {
    super(message);
    this.name = "TavilySearchError";
  }
}

interface TavilySearchResult {
  title: string;
  url: string;
  content: string;
  rawContent: string;
}

export {
  parseWeatherRequestPayload as parseAgricultureContactsRequestPayload,
  WeatherRequestValidationError as AgricultureContactsValidationError,
};

export interface AgricultureContactsFetchOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
}

const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0",
  "१": "1",
  "२": "2",
  "३": "3",
  "४": "4",
  "५": "5",
  "६": "6",
  "७": "7",
  "८": "8",
  "९": "9",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOfficialGovernmentUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    return false;
  }
  try {
    const parsed = new URL(value.trim());
    const hostname = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port &&
      (hostname === "gov.np" || hostname.endsWith(".gov.np"))
    );
  } catch {
    return false;
  }
}

function isOfficialNepalGovernmentUrl(value: unknown): value is string {
  return isOfficialGovernmentUrl(value);
}

export function transliterateDevanagariDigits(input: string): string {
  return input.replace(/[०-९]/g, (ch) => DEVANAGARI_DIGITS[ch] ?? ch);
}

export function parseNepalPhoneCandidate(rawPhone: string): {
  display: string;
  comparableSubscriberDigits: string;
  e164: string;
} | null {
  const ascii = transliterateDevanagariDigits(rawPhone).trim();
  if (!ascii) {
    return null;
  }

  const digitsOnly = ascii.replace(/\D/g, "");
  if (!digitsOnly) {
    return null;
  }

  let nationalDigits = digitsOnly;
  let hasInternationalPrefix = false;
  if (nationalDigits.startsWith("00977")) {
    nationalDigits = nationalDigits.slice(5);
    hasInternationalPrefix = true;
  } else if (nationalDigits.startsWith("977") && nationalDigits.length >= 11) {
    nationalDigits = nationalDigits.slice(3);
    hasInternationalPrefix = true;
  }

  // Strip trunk prefix '0' for Nepal E.164 (+977-1-XXXXXXX or +977-56-XXXXXX).
  const withoutLeadingZero = nationalDigits.startsWith("0")
    ? nationalDigits.slice(1)
    : nationalDigits;

  // Nepal numbers without trunk 0 are 8 digits (landline: 1+7 or 2+6) or 10 digits (mobile 98/97..., toll-free 1660...).
  if (withoutLeadingZero.length < 8 || withoutLeadingZero.length > 10) {
    return null;
  }

  // Last 6–10 digits uniquely match the subscriber number even if area code is formatted separately on the page.
  const comparableSubscriberDigits =
    withoutLeadingZero.length === 10
      ? withoutLeadingZero
      : withoutLeadingZero.slice(-7);
  let display = ascii;
  if (!/[\s\-()/]/.test(ascii)) {
    if (withoutLeadingZero.length === 8) {
      const areaCodeLength = withoutLeadingZero.startsWith("1") ? 1 : 2;
      const areaCode = withoutLeadingZero.slice(0, areaCodeLength);
      const subscriberNumber = withoutLeadingZero.slice(areaCodeLength);
      display = hasInternationalPrefix
        ? `+977 ${areaCode} ${subscriberNumber}`
        : `0${areaCode}-${subscriberNumber}`;
    } else if (withoutLeadingZero.length === 10) {
      display = hasInternationalPrefix
        ? `+977 ${withoutLeadingZero.slice(0, 2)} ${withoutLeadingZero.slice(2, 6)} ${withoutLeadingZero.slice(6)}`
        : `${withoutLeadingZero.slice(0, 2)} ${withoutLeadingZero.slice(2, 6)} ${withoutLeadingZero.slice(6)}`;
    }
  }

  return {
    display,
    comparableSubscriberDigits,
    e164: `+977${withoutLeadingZero}`,
  };
}

function extractVisibleTextFromHtml(rawHtml: string): string {
  return transliterateDevanagariDigits(
    rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/\s+/g, " ")
  );
}

export function doesSourceTextContainPhone(
  rawHtmlOrText: string,
  comparableSubscriberDigits: string
): boolean {
  const visibleText = extractVisibleTextFromHtml(rawHtmlOrText);
  // Extract phone-shaped tokens (allowing spaces, hyphens, slashes, parentheses) so random timestamps do not false-match.
  const phoneLikeTokens =
    visibleText.match(/(?:\+?\d[\d\s\-()/]{6,18}\d)/g) ?? [];

  for (const token of phoneLikeTokens) {
    const digits = token.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) {
      continue;
    }
    if (digits.endsWith(comparableSubscriberDigits)) {
      return true;
    }
  }

  return false;
}

function isWithinNepalBounds(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= 26.0 &&
    lat <= 30.6 &&
    lon >= 80.0 &&
    lon <= 88.3
  );
}

async function lookupSourcedNepalOfficeLocation(params: {
  organizationName: string;
  district: string;
  municipality: string;
  fetchImpl: typeof fetch;
}): Promise<VerifiedOfficeLocation | undefined> {
  const queries = [
    [params.organizationName, params.municipality, params.district, "Nepal"]
      .filter(Boolean)
      .join(", "),
  ];

  for (const query of queries) {
    try {
      const url = new URL(NOMINATIM_SEARCH_URL);
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("countrycodes", "np");
      url.searchParams.set("limit", "1");
      url.searchParams.set("q", query);

      const response = await params.fetchImpl(url.toString(), {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": "KhetiLens-Hackathon/0.1 (nepal-ag-office-lookup)",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(NOMINATIM_TIMEOUT_MS),
      });

      if (!response.ok) {
        continue;
      }

      const results: unknown = await response.json();
      if (!Array.isArray(results) || results.length === 0 || !isRecord(results[0])) {
        continue;
      }

      const first = results[0];
      const lat = Number.parseFloat(String(first.lat ?? ""));
      const lon = Number.parseFloat(String(first.lon ?? ""));
      if (!isWithinNepalBounds(lat, lon)) {
        continue;
      }

      const roundedLat = Number(lat.toFixed(6));
      const roundedLon = Number(lon.toFixed(6));
      const displayName =
        typeof first.display_name === "string" && first.display_name.trim().length > 0
          ? first.display_name.trim()
          : `${params.organizationName}, ${params.district}`;
      const normalizedDisplayName = normalizeLocalityForMatching(displayName);
      const municipality = normalizeLocalityForMatching(params.municipality);
      const district = normalizeLocalityForMatching(params.district);
      const localityMatches = Boolean(
        (municipality && normalizedDisplayName.includes(municipality)) ||
          (district && normalizedDisplayName.includes(district))
      );
      const officeNameMatches = mentionsAgricultureExtensionOffice(displayName);
      if (!localityMatches || !officeNameMatches) {
        continue;
      }

      return {
        latitude: roundedLat,
        longitude: roundedLon,
        location_source: "OpenStreetMap Nominatim (Nepal office lookup)",
        address_label: displayName,
        maps_url: `https://www.google.com/maps/search/?api=1&query=${roundedLat}%2C${roundedLon}`,
      };
    } catch {
      continue;
    }
  }

  return undefined;
}

function buildGenericReferralNote(district: string, municipality: string): string {
  if (municipality && district) {
    return `Visit or contact the Agriculture Section (Krishi Shakha) at ${municipality} Office or the ${district} Agriculture Knowledge Center (Krishi Gyan Kendra) with your Summary PDF and clear symptom views.`;
  }
  if (district) {
    return `Visit or contact the ${district} Agriculture Knowledge Center (Krishi Gyan Kendra) or your local Municipal Agriculture Section (Krishi Shakha) with your Summary PDF.`;
  }
  return "Visit or contact your local Municipal Agriculture Section (Krishi Shakha) or District Agriculture Knowledge Center (Krishi Gyan Kendra) with your Summary PDF.";
}

function resolveLocalityForContacts(
  area: Exclude<ConfirmedArea, { mode: "none" }>
):
  | {
      district: string;
      municipality: string;
      localityQuery: string;
      resolution: GeographicResolution;
    }
  | {
      unavailableMessage: string;
    } {
  const district = area.district?.trim() || "";
  const municipality = area.municipality?.trim() || "";
  const ward = area.ward?.trim() || "";

  if (!district && !municipality) {
    return {
      unavailableMessage:
        "Administrative district or municipality is required to look up official JTA / Krishi Gyan Kendra offices; exact GPS coordinates are never sent to contact search.",
    };
  }

  const localityParts = [municipality, district ? `${district} District` : "", "Nepal"].filter(
    (part) => part.length > 0
  );

  const resolution: GeographicResolution = ward
    ? "ward"
    : municipality
      ? "municipality"
      : "district";

  return {
    district,
    municipality,
    localityQuery: localityParts.join(", "),
    resolution,
  };
}

function buildTavilyContactsQuery(localityQuery: string): string {
  return `Find the official contact page and published phone number for agriculture extension serving "${localityQuery}": District Agriculture Development Office (ADO), Agriculture Knowledge Center (Krishi Gyan Kendra / AKC), Municipal Agriculture Section (Krishi Shakha), or JTA. Prefer official contact pages on site:gov.np. Exclude livestock-only research, veterinary, and training centers.`;
}

function buildTavilyContactsFallbackQueries(locality: {
  district: string;
  municipality: string;
}): string[] {
  const queries = [
    locality.municipality
      ? `${locality.municipality} Krishi Shakha कृषि शाखा JTA agriculture section official contact Nepal`
      : "",
    locality.district
      ? `${locality.district} Agriculture Knowledge Center Krishi Gyan Kendra कृषि ज्ञान केन्द्र AKC JTA official contact Nepal`
      : "",
  ];

  return Array.from(new Set(queries.map((query) => query.trim()).filter(Boolean)));
}

function parseTavilySearchResults(payload: unknown): TavilySearchResult[] {
  if (!isRecord(payload) || !Array.isArray(payload.results)) {
    throw new TavilySearchError(
      "Tavily Search returned a response without a results list."
    );
  }

  return payload.results.flatMap((item): TavilySearchResult[] => {
    if (
      !isRecord(item) ||
      typeof item.title !== "string" ||
      typeof item.url !== "string" ||
      typeof item.content !== "string" ||
      !item.title.trim() ||
      !isOfficialNepalGovernmentUrl(item.url)
    ) {
      return [];
    }

    return [
      {
        title: item.title.trim(),
        url: item.url.trim(),
        content: item.content,
        rawContent:
          typeof item.raw_content === "string"
            ? item.raw_content.slice(0, 100_000)
            : "",
      },
    ];
  });
}

async function searchTavilyContacts(params: {
  apiKey: string;
  query: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;
  searchDepth?: "basic" | "advanced";
  maxResults?: number;
}): Promise<TavilySearchResult[]> {
  let response: Response;
  try {
    response = await params.fetchImpl(TAVILY_SEARCH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        query: params.query,
        search_depth: params.searchDepth ?? "basic",
        max_results: params.maxResults ?? MAX_TAVILY_SEARCH_RESULTS,
        country: "nepal",
        include_answer: false,
        include_raw_content: "text",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(params.timeoutMs),
    });
  } catch {
    throw new TavilySearchError(
      "Tavily Search request failed or timed out.",
      undefined,
      true
    );
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new TavilySearchError(
        "Tavily rejected TAVILY_API_KEY (HTTP 401). Verify that the key is active, then restart Next.js after updating .env."
      );
    }

    const retryAfter = response.headers.get("Retry-After");
    throw new TavilySearchError(
      `Tavily Search failed with HTTP ${response.status}${
        retryAfter ? ` (Retry-After: ${retryAfter})` : ""
      }.`,
      response.status,
      response.status === 429 || response.status >= 500
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new TavilySearchError("Tavily Search returned malformed JSON.");
  }

  return parseTavilySearchResults(payload);
}

async function searchTavilyWithKeyFailover(params: {
  apiKeys: readonly string[];
  query: string;
  timeoutMs: number;
  fetchImpl: typeof fetch;
  searchDepth?: "basic" | "advanced";
  maxResults?: number;
}): Promise<TavilySearchResult[]> {
  for (let index = 0; index < params.apiKeys.length; index += 1) {
    try {
      return await searchTavilyContacts({
        apiKey: params.apiKeys[index],
        query: params.query,
        timeoutMs: params.timeoutMs,
        fetchImpl: params.fetchImpl,
        searchDepth: params.searchDepth,
        maxResults: params.maxResults,
      });
    } catch (error) {
      const hasNextKey = index < params.apiKeys.length - 1;
      if (
        !(error instanceof TavilySearchError) ||
        !error.retryable ||
        !hasNextKey
      ) {
        throw error;
      }
    }
  }

  return [];
}

function getTavilyApiKeys(env: Record<string, string | undefined>): string[] {
  return Array.from(
    new Set(
      [
        ...(env.TAVILY_API_KEY?.split(",") ?? []),
        ...(env.TAVILY_API_KEYS?.split(",") ?? []),
      ]
        .map((key) => key?.trim())
        .filter((key): key is string => Boolean(key))
    )
  );
}

function normalizeLocalityForMatching(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b(?:district|municipality|metropolitan city|rural municipality)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function mentionsAgricultureExtensionOffice(value: string): boolean {
  return /\b(?:jta|akc|agriculture knowledge cent(?:er|re)|agriculture development office|agriculture extension office|municipal agriculture section|agriculture section|krishi gyan kendra|krishi shakha)\b|कृषि\s*(?:ज्ञान\s*केन्द्र|विकास\s*कार्यालय|शाखा)|जेटिए/i.test(
    value
  );
}

function isRelevantLocalAgricultureResult(
  result: TavilySearchResult,
  locality: {
    district: string;
    municipality: string;
  }
): boolean {
  const searchableText = `${result.title} ${result.content} ${result.url}`;
  if (!mentionsAgricultureExtensionOffice(searchableText)) {
    return false;
  }

  const normalizedResult = normalizeLocalityForMatching(searchableText);
  const municipality = locality.municipality
    ? normalizeLocalityForMatching(locality.municipality)
    : "";
  const district = locality.district
    ? normalizeLocalityForMatching(locality.district)
    : "";

  return Boolean(
    (municipality && normalizedResult.includes(municipality)) ||
      (district && normalizedResult.includes(district))
  );
}

function resolveExplicitServiceArea(
  title: string,
  locality: { district: string; municipality: string }
): string | null {
  const normalizedTitle = normalizeLocalityForMatching(title);
  const municipality = locality.municipality
    ? normalizeLocalityForMatching(locality.municipality)
    : "";
  const district = locality.district
    ? normalizeLocalityForMatching(locality.district)
    : "";

  if (municipality && normalizedTitle.includes(municipality)) {
    return locality.municipality;
  }
  if (district && normalizedTitle.includes(district)) {
    return `${locality.district} District`;
  }
  return null;
}

function normalizeContactOrganizationName(title: string): string {
  const titleParts = title
    .split("|")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const organizationName =
    titleParts.find((part) => mentionsAgricultureExtensionOffice(part)) ??
    titleParts.find((part) => !/^(welcome|home|homepage)$/i.test(part)) ??
    title;

  return organizationName;
}

function extractPhoneCandidateFromOfficialText(
  rawHtmlOrText: string
): ReturnType<typeof parseNepalPhoneCandidate> {
  for (const match of rawHtmlOrText.matchAll(/\bhref\s*=\s*["']\s*tel:([^"']+)["']/gi)) {
    const rawPhone = match[1]
      .replace(/&(?:#43|plus);?/gi, "+")
      .replace(/&nbsp;/gi, " ");
    const phone = parseNepalPhoneCandidate(rawPhone);
    if (phone) {
      return phone;
    }
  }

  const visibleText = extractVisibleTextFromHtml(rawHtmlOrText);

  for (const match of visibleText.matchAll(/(?:\+?\d[\d\s\-()/]{6,18}\d)/g)) {
    const token = match[0];
    const phone = parseNepalPhoneCandidate(token);
    if (!phone) {
      continue;
    }

    const index = match.index ?? 0;
    const nearbyText = visibleText.slice(
      Math.max(0, index - 160),
      index + token.length + 160
    );
    if (
      !/\b(?:phone|telephone|tel|mobile|contact|office)\b|सम्पर्क|फोन|मोबाइल|टेलिफोन/i.test(
        nearbyText
      )
    ) {
      continue;
    }
    if (doesSourceTextContainPhone(visibleText, phone.comparableSubscriberDigits)) {
      return phone;
    }
  }

  return null;
}

async function normalizeTavilyContacts(params: {
  searchResults: readonly TavilySearchResult[];
  retrievedAt: string;
  district: string;
  municipality: string;
  fetchImpl: typeof fetch;
}): Promise<AgricultureContactItem[]> {
  const results: AgricultureContactItem[] = [];
  const seenSourceUrls = new Set<string>();

  for (const result of params.searchResults) {
    if (results.length >= MAX_CONTACTS_RETURNED) {
      break;
    }
    if (!isRelevantLocalAgricultureResult(result, params)) {
      continue;
    }

    if (seenSourceUrls.has(result.url)) {
      continue;
    }
    seenSourceUrls.add(result.url);

    const organizationName = normalizeContactOrganizationName(result.title);
    const sourceDetails = await fetchOfficialSourceDetails({
      result,
      sourceUrl: result.url,
      fetchImpl: params.fetchImpl,
    });
    if (!sourceDetails) {
      continue;
    }

    const officeLocation = await lookupSourcedNepalOfficeLocation({
      organizationName,
      district: params.district,
      municipality: params.municipality,
      fetchImpl: params.fetchImpl,
    });

    results.push({
      organization_name: organizationName,
      person_or_office_name: organizationName,
      service_area: resolveExplicitServiceArea(result.title, params),
      phone_display: sourceDetails.phoneDisplay,
      // Only a number found on this official page may enable tel:/sms: actions.
      phone_e164: sourceDetails.phoneCandidate?.e164 ?? null,
      source_url: result.url,
      source_title: result.title,
      retrieved_at: params.retrievedAt,
      verification_status: sourceDetails.phoneCandidate ? "verified" : "unverified",
      office_location: officeLocation,
    });
  }

  return results;
}

async function fetchDemoPartnerDirectory(params: {
  district: string;
  municipality: string;
  retrievedAt: string;
  fetchImpl: typeof fetch;
  env: Record<string, string | undefined>;
}): Promise<ContextEnvelope<AgricultureContactsContextData>> {
  const config = getSupabaseServerConfig(params.env);
  if (!config?.serviceRoleKey) {
    return {
      source: DEMO_DIRECTORY_SOURCE,
      retrieved_at: params.retrievedAt,
      valid_time: params.retrievedAt,
      geographic_resolution: "district",
      status: "unavailable",
      data: null,
      error_message: "Demo partner directory is unavailable. Configure the server-only Supabase service role key.",
    };
  }

  const query = new URLSearchParams({
    select: "display_name,organization_type,is_demo,district,municipality,service_area,phone_display,website_url,verified_source_url,latitude,longitude",
    is_active: "eq.true",
    district: `ilike.%${params.district}%`,
    order: "display_name.asc",
    limit: "30",
  });

  let rows: DemoPartnerDirectoryRow[];
  try {
    const response = await params.fetchImpl(`${config.url}/rest/v1/partner_organizations?${query}`, {
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    });
    if (!response.ok) {
      return {
        source: DEMO_DIRECTORY_SOURCE,
        retrieved_at: params.retrievedAt,
        valid_time: params.retrievedAt,
        geographic_resolution: "district",
        status: "unavailable",
        data: null,
        error_message: `Demo partner directory returned HTTP ${response.status}. Apply the demo partner SQL migration and retry.`,
      };
    }
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) throw new Error("Invalid demo directory response.");
    rows = payload as DemoPartnerDirectoryRow[];
  } catch {
    return {
      source: DEMO_DIRECTORY_SOURCE,
      retrieved_at: params.retrievedAt,
      valid_time: params.retrievedAt,
      geographic_resolution: "district",
      status: "unavailable",
      data: null,
      error_message: "Demo partner directory could not be reached.",
    };
  }

  const contacts: AgricultureContactItem[] = rows
    .map((row) => {
      const hasValidMapPin =
        row.latitude !== null &&
        row.longitude !== null &&
        Number.isFinite(row.latitude) &&
        Number.isFinite(row.longitude) &&
        isWithinNepalBounds(Number(row.latitude), Number(row.longitude));
      const latitude = hasValidMapPin ? Number(row.latitude) : null;
      const longitude = hasValidMapPin ? Number(row.longitude) : null;
      const officialSourceUrl = isOfficialNepalGovernmentUrl(
        row.verified_source_url
      )
        ? row.verified_source_url
        : null;
      return {
        organization_name: row.display_name,
        person_or_office_name: row.display_name,
        role: row.is_demo ? "Kheti Lens demo partner" : "JTA / agriculture partner",
        service_area: row.service_area?.trim() || `${row.municipality}, ${row.district}`,
        phone_display: row.phone_display?.trim() || null,
        // Demo numbers are display-only. Never create a call or SMS action for them.
        phone_e164: null,
        source_url: row.is_demo ? null : officialSourceUrl,
        source_title: row.is_demo
          ? DEMO_DIRECTORY_SOURCE
          : "Kheti Lens partner directory",
        retrieved_at: params.retrievedAt,
        verification_status: "unverified",
        ...(row.is_demo ? { is_demo_listing: true } : {}),
        ...(row.is_demo && row.website_url ? { website_url: row.website_url } : {}),
        ...(latitude !== null && longitude !== null
          ? {
              office_location: {
                latitude,
                longitude,
                location_source: row.is_demo
                  ? "Admin-entered demo pin"
                  : "Admin-entered partner pin",
                address_label: row.is_demo
                  ? `${row.display_name}, ${row.municipality}, ${row.district} (demo listing)`
                  : `${row.display_name}, ${row.municipality}, ${row.district}`,
                maps_url: `https://www.google.com/maps/search/?api=1&query=${latitude}%2C${longitude}`,
              },
            }
          : {}),
      };
    });

  const hasDemoListings = contacts.some((contact) => contact.is_demo_listing);
  const hasNonDemoListings = contacts.some((contact) => !contact.is_demo_listing);
  const hasOnlyDemoListings = hasDemoListings && !hasNonDemoListings;

  return {
    source: hasOnlyDemoListings
      ? DEMO_DIRECTORY_SOURCE
      : "Kheti Lens partner directory",
    retrieved_at: params.retrievedAt,
    valid_time: params.retrievedAt,
    geographic_resolution: "district",
    status: hasOnlyDemoListings ? "available" : "no_verified_contact",
    data: {
      research_provider: hasOnlyDemoListings
        ? "Admin-entered Kheti Lens directory"
        : "Kheti Lens partner directory",
      listing_mode: hasOnlyDemoListings
        ? "demo_partner_directory"
        : "official_search",
      contacts,
      generic_referral_note: hasOnlyDemoListings
        ? "Demo listing only. This is not a real public agriculture office; case PDFs go to the assigned in-app demo adviser."
        : contacts.length > 0
          ? buildGenericReferralNote(params.district, params.municipality)
          : `No active partner listing was found for ${params.district}. Add or activate one in Admin review.`,
    },
  };
}

async function fetchVerifiedPartnerDirectory(params: {
  district: string;
  municipality: string;
  retrievedAt: string;
  fetchImpl: typeof fetch;
  env: Record<string, string | undefined>;
}): Promise<AgricultureContactItem[]> {
  const config = getSupabaseServerConfig(params.env);
  if (!config?.serviceRoleKey) return [];

  const query = new URLSearchParams({
    select: "display_name,district,municipality,service_area,verified_source_url,phone_display",
    is_active: "eq.true",
    is_demo: "eq.false",
    district: `ilike.${params.district}`,
    municipality: `ilike.${params.municipality}`,
    order: "display_name.asc",
    limit: String(MAX_CONTACTS_RETURNED),
  });

  try {
    const response = await params.fetchImpl(
      `${config.url}/rest/v1/partner_organizations?${query}`,
      {
        headers: {
          apikey: config.serviceRoleKey,
          Authorization: `Bearer ${config.serviceRoleKey}`,
          Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
      }
    );
    if (!response.ok) return [];
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) return [];

    return (payload as VerifiedPartnerDirectoryRow[])
      .filter((row) => isOfficialNepalGovernmentUrl(row.verified_source_url))
      .map((row) => ({
        organization_name: row.display_name,
        person_or_office_name: row.display_name,
        role: "JTA / agriculture partner",
        service_area:
          row.service_area?.trim() || `${row.municipality}, ${row.district}`,
        // The directory's phone field is not checked against the cited source.
        // Keep phone actions disabled until that verification happens.
        phone_display: row.phone_display?.trim() || null,
        phone_e164: null,
        source_url: row.verified_source_url,
        source_title: "Kheti Lens verified partner directory",
        retrieved_at: params.retrievedAt,
        verification_status: "unverified" as const,
      }));
  } catch {
    return [];
  }
}

async function fetchOfficialSourceDetails(params: {
  result: TavilySearchResult;
  sourceUrl: string;
  fetchImpl: typeof fetch;
}): Promise<{
  phoneCandidate: ReturnType<typeof parseNepalPhoneCandidate>;
  phoneDisplay: string | null;
} | null> {
  try {
    if (!isOfficialNepalGovernmentUrl(params.sourceUrl)) {
      return null;
    }

    const response = await params.fetchImpl(params.sourceUrl, {
      method: "GET",
      headers: {
        Accept: "text/html, text/plain, application/xhtml+xml;q=0.9, */*;q=0.5",
        "User-Agent": "KhetiLens-ContactVerifier/0.1",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(SOURCE_VERIFY_TIMEOUT_MS),
    });

    if (!response.ok) {
      return response.status >= 500
        ? { phoneCandidate: null, phoneDisplay: null }
        : null;
    }
    if (response.url && !isOfficialNepalGovernmentUrl(response.url)) {
      return null;
    }

    const sourceText = (await response.text()).slice(0, 250_000);
    if (
      !mentionsAgricultureExtensionOffice(
        `${extractVisibleTextFromHtml(sourceText)} ${params.result.rawContent}`
      )
    ) {
      return null;
    }

    const rawContentCandidate = extractPhoneCandidateFromOfficialText(
      params.result.rawContent
    );
    const pageCandidate = extractPhoneCandidateFromOfficialText(sourceText);
    const verifiedCandidate =
      pageCandidate ??
      (rawContentCandidate &&
      doesSourceTextContainPhone(
        sourceText,
        rawContentCandidate.comparableSubscriberDigits
      )
        ? rawContentCandidate
        : null);

    return {
      phoneCandidate: verifiedCandidate,
      phoneDisplay:
        verifiedCandidate?.display ?? rawContentCandidate?.display ?? null,
    };
  } catch {
    // A timeout/network exception does not invalidate a relevant official
    // Tavily listing. Keep its office entry, but expose no unverified number.
    return { phoneCandidate: null, phoneDisplay: null };
  }
}

function buildUnavailableEnvelope(params: {
  retrievedAt: string | null;
  geographicResolution: GeographicResolution;
  errorMessage: string;
}): ContextEnvelope<AgricultureContactsContextData> {
  return {
    source: AGRICULTURE_CONTACTS_SOURCE,
    retrieved_at: params.retrievedAt,
    valid_time: null,
    geographic_resolution: params.geographicResolution,
    status: "unavailable",
    data: null,
    error_message: params.errorMessage,
  };
}

export async function fetchAgricultureContactsContext(
  area: ConfirmedArea,
  options: AgricultureContactsFetchOptions = {}
): Promise<ContextEnvelope<AgricultureContactsContextData>> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());

  if (area.mode === "none") {
    return buildUnavailableEnvelope({
      retrievedAt: null,
      geographicResolution: "none",
      errorMessage:
        "No confirmed growing area provided; running in visual-only mode without localized JTA / Krishi Gyan Kendra lookup.",
    });
  }

  const retrievedAt = now().toISOString();
  const locality = resolveLocalityForContacts(area);

  if ("unavailableMessage" in locality) {
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: "none",
      errorMessage: locality.unavailableMessage,
    });
  }

  const env = options.env ?? process.env;
  if (env.NEXT_PUBLIC_AGRICULTURE_CONTACTS_MODE?.trim().toLowerCase() === "demo") {
    return fetchDemoPartnerDirectory({
      district: locality.district,
      municipality: locality.municipality,
      retrievedAt,
      fetchImpl,
      env,
    });
  }

  const partnerDirectoryContacts = await fetchVerifiedPartnerDirectory({
    district: locality.district,
    municipality: locality.municipality,
    retrievedAt,
    fetchImpl,
    env,
  });
  const tavilyApiKeys = getTavilyApiKeys(env);
  if (tavilyApiKeys.length === 0) {
    if (partnerDirectoryContacts.length > 0) {
      return {
        source: "Kheti Lens verified partner directory",
        retrieved_at: retrievedAt,
        valid_time: retrievedAt,
        geographic_resolution: locality.resolution,
        status: "no_verified_contact",
        data: {
          research_provider: "Kheti Lens partner directory",
          contacts: partnerDirectoryContacts,
          generic_referral_note: buildGenericReferralNote(
            locality.district,
            locality.municipality
          ),
        },
      };
    }
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: locality.resolution,
      errorMessage:
        "TAVILY_API_KEY is not configured on the server; official agriculture contacts cannot be searched.",
    });
  }

  let searchResults: TavilySearchResult[];
  let contacts: AgricultureContactItem[];
  try {
    searchResults = await searchTavilyWithKeyFailover({
      apiKeys: tavilyApiKeys,
      query: buildTavilyContactsQuery(locality.localityQuery),
      fetchImpl,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    });

    contacts = await normalizeTavilyContacts({
      searchResults,
      retrievedAt,
      district: locality.district,
      municipality: locality.municipality,
      fetchImpl,
    });

    if (contacts.length === 0) {
      for (const query of buildTavilyContactsFallbackQueries(locality)) {
        const fallbackResults = await searchTavilyWithKeyFailover({
          apiKeys: tavilyApiKeys,
          query,
          fetchImpl,
          timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          searchDepth: "advanced",
          maxResults: MAX_TAVILY_FALLBACK_RESULTS,
        });
        contacts = await normalizeTavilyContacts({
          searchResults: fallbackResults,
          retrievedAt,
          district: locality.district,
          municipality: locality.municipality,
          fetchImpl,
        });
        if (contacts.length > 0) {
          break;
        }
      }
    }
  } catch (error) {
    if (partnerDirectoryContacts.length > 0) {
      return {
        source: "Kheti Lens verified partner directory",
        retrieved_at: retrievedAt,
        valid_time: retrievedAt,
        geographic_resolution: locality.resolution,
        status: "no_verified_contact",
        error_message:
          error instanceof TavilySearchError
            ? error.message
            : "Tavily Search request failed.",
        data: {
          research_provider: "Kheti Lens partner directory",
          contacts: partnerDirectoryContacts,
          generic_referral_note: buildGenericReferralNote(
            locality.district,
            locality.municipality
          ),
        },
      };
    }
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: locality.resolution,
      errorMessage:
        error instanceof TavilySearchError
          ? error.message
          : "Tavily Search request failed.",
    });
  }

  const genericReferralNote = buildGenericReferralNote(
    locality.district,
    locality.municipality
  );
  const partnerContactNames = new Set(
    partnerDirectoryContacts.map((contact) =>
      contact.organization_name.trim().toLowerCase()
    )
  );
  contacts = [
    ...partnerDirectoryContacts,
    ...contacts.filter(
      (contact) => !partnerContactNames.has(contact.organization_name.trim().toLowerCase())
    ),
  ];
  const hasVerifiedContact = contacts.some(
    (item) => item.verification_status === "verified" && item.phone_e164 !== null
  );

  return {
    source: AGRICULTURE_CONTACTS_SOURCE,
    retrieved_at: retrievedAt,
    valid_time: retrievedAt,
    geographic_resolution: locality.resolution,
    status: hasVerifiedContact ? "available" : "no_verified_contact",
    data: {
      research_provider: "Tavily Search",
      contacts,
      generic_referral_note: genericReferralNote,
    },
  };
}
