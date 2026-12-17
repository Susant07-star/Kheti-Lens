import {
  getGeminiServerConfig,
  getOrderedSearchGroundingModelChain,
  ServerEnvError,
} from "@/lib/server/env";
import {
  parseWeatherRequestPayload,
  WeatherRequestValidationError,
} from "@/lib/server/open-meteo";
import {
  executeSearchGroundedGeminiPrompt,
  extractJsonObjectFromText,
  type GroundedWebChunk,
} from "@/lib/server/seasonal-alerts";
import type {
  AgricultureContactItem,
  AgricultureContactsContextData,
  ConfirmedArea,
  ContextEnvelope,
  GeographicResolution,
  VerifiedOfficeLocation,
} from "@/types/context";

const DEFAULT_TIMEOUT_MS = 8_000;
const SOURCE_VERIFY_TIMEOUT_MS = 4_000;
const NOMINATIM_TIMEOUT_MS = 4_000;
const MAX_CONTACTS_RETURNED = 4;
const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";

export const AGRICULTURE_CONTACTS_SOURCE =
  "Gemini Google Search Grounding + Cited Official Source Verification (Nepal Krishi Gyan Kendra / Municipal Krishi Shakha)";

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
  if (nationalDigits.startsWith("00977")) {
    nationalDigits = nationalDigits.slice(5);
  } else if (nationalDigits.startsWith("977") && nationalDigits.length >= 11) {
    nationalDigits = nationalDigits.slice(3);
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

  return {
    display: rawPhone.trim(),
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

async function verifyPhoneAgainstCitedSource(params: {
  sourceUrl: string;
  comparableSubscriberDigits: string;
  fetchImpl: typeof fetch;
}): Promise<boolean> {
  try {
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
      return false;
    }

    const bodyText = await response.text();
    return doesSourceTextContainPhone(
      bodyText.slice(0, 250_000),
      params.comparableSubscriberDigits
    );
  } catch {
    return false;
  }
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
    `${params.organizationName}, ${params.district}, Nepal`,
  ];

  // Allow municipal building lookup ONLY if the contact is explicitly a municipal agriculture office.
  if (
    params.municipality &&
    /municipality|metropolitan|rural municipality|krishi shakha|पालिका|नगरपालिका/i.test(
      params.organizationName
    )
  ) {
    queries.push(`${params.municipality} Office, ${params.district}, Nepal`);
  }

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

      return {
        latitude: roundedLat,
        longitude: roundedLon,
        location_source: "OpenStreetMap Nominatim (Nepal office lookup)",
        address_label: displayName,
        maps_url: `https://www.openstreetmap.org/?mlat=${roundedLat}&mlon=${roundedLon}#map=15/${roundedLat}/${roundedLon}`,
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

function buildContactsPrompt(localityQuery: string): string {
  return [
    `Use Google Search to find official public agriculture extension offices serving "${localityQuery}" — specifically the District Agriculture Knowledge Center (Krishi Gyan Kendra / AKC), Municipal Agriculture Section (Krishi Shakha), or published JTA helpdesk listings.`,
    "Prioritize official Nepal government websites (.gov.np, moald.gov.np, provincial agriculture ministries, akc*.gov.np, and municipal .gov.np portals).",
    "Rules:",
    "1. Never invent phone numbers, names, addresses, or URLs. Include a phone number ONLY if it is explicitly published on the cited official web page.",
    "2. If no official listing can be found, return {\"contacts\": []}.",
    "3. Return ONLY a JSON object with this exact shape:",
    '{ "contacts": [ { "organization_name": "Krishi Gyan Kendra / Municipal Krishi Shakha name", "person_or_office_name": "Office desk or published officer/JTA title", "role": "optional published role", "service_area": "district or municipality served", "phone_display": "published phone string or null", "source_url": "https://... official page URL", "source_title": "official page title" } ] }',
  ].join("\n");
}

function resolveFallbackSourceUrlFromChunks(
  rawUrl: string,
  rawTitle: string,
  chunks: readonly GroundedWebChunk[]
): string {
  if (isOfficialGovernmentUrl(rawUrl)) {
    return rawUrl;
  }

  if (rawTitle && chunks.length > 0) {
    const matched = chunks.find(
      (chunk) => chunk.title.toLowerCase() === rawTitle.toLowerCase()
    );
    if (matched) {
      return matched.uri;
    }
  }

  return "";
}

async function normalizeAndVerifyContacts(params: {
  rawText: string;
  groundingChunks: readonly GroundedWebChunk[];
  retrievedAt: string;
  district: string;
  municipality: string;
  defaultServiceArea: string;
  fetchImpl: typeof fetch;
}): Promise<AgricultureContactItem[]> {
  const parsed = extractJsonObjectFromText(params.rawText);
  if (!isRecord(parsed) || !Array.isArray(parsed.contacts)) {
    throw new Error("Model output JSON is missing a contacts array.");
  }

  const results: AgricultureContactItem[] = [];

  for (const rawItem of parsed.contacts) {
    if (!isRecord(rawItem)) {
      continue;
    }

    const organizationName =
      typeof rawItem.organization_name === "string"
        ? rawItem.organization_name.trim()
        : "";
    const personOrOfficeName =
      typeof rawItem.person_or_office_name === "string" &&
      rawItem.person_or_office_name.trim().length > 0
        ? rawItem.person_or_office_name.trim()
        : organizationName;
    const rawSourceTitle =
      typeof rawItem.source_title === "string" ? rawItem.source_title.trim() : "";
    const rawSourceUrl =
      typeof rawItem.source_url === "string" ? rawItem.source_url.trim() : "";

    const sourceUrl = resolveFallbackSourceUrlFromChunks(
      rawSourceUrl,
      rawSourceTitle,
      params.groundingChunks
    );

    if (!organizationName || !isOfficialGovernmentUrl(sourceUrl)) {
      continue;
    }

    const sourceTitle = rawSourceTitle || new URL(sourceUrl).hostname;
    const role =
      typeof rawItem.role === "string" && rawItem.role.trim().length > 0
        ? rawItem.role.trim()
        : undefined;
    const serviceArea =
      typeof rawItem.service_area === "string" &&
      rawItem.service_area.trim().length > 0
        ? rawItem.service_area.trim()
        : params.defaultServiceArea;

    const rawPhone =
      typeof rawItem.phone_display === "string" &&
      rawItem.phone_display.trim().length > 0
        ? rawItem.phone_display.trim()
        : null;

    let phoneDisplay: string | null = rawPhone;
    let phoneE164: string | null = null;
    let verificationStatus: "verified" | "unverified" = "unverified";

    if (rawPhone) {
      const parsedPhone = parseNepalPhoneCandidate(rawPhone);
      if (parsedPhone) {
        const verifiedInPage = await verifyPhoneAgainstCitedSource({
          sourceUrl,
          comparableSubscriberDigits: parsedPhone.comparableSubscriberDigits,
          fetchImpl: params.fetchImpl,
        });

        if (verifiedInPage) {
          verificationStatus = "verified";
          phoneDisplay = parsedPhone.display;
          phoneE164 = parsedPhone.e164;
        }
      }
    }

    const officeLocation = await lookupSourcedNepalOfficeLocation({
      organizationName,
      district: params.district,
      municipality: params.municipality,
      fetchImpl: params.fetchImpl,
    });

    results.push({
      organization_name: organizationName,
      person_or_office_name: personOrOfficeName,
      role,
      service_area: serviceArea,
      phone_display: phoneDisplay,
      // Only verified numbers populate phone_e164 so tel:/sms: actions cannot fire on unverified numbers.
      phone_e164: phoneE164,
      source_url: sourceUrl,
      source_title: sourceTitle,
      retrieved_at: params.retrievedAt,
      verification_status: verificationStatus,
      office_location: officeLocation,
    });

    if (results.length >= MAX_CONTACTS_RETURNED) {
      break;
    }
  }

  return results;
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

  let geminiConfig;
  try {
    geminiConfig = getGeminiServerConfig(options.env);
  } catch (error) {
    const message =
      error instanceof ServerEnvError
        ? error.message
        : "Gemini server credentials are not configured.";
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: locality.resolution,
      errorMessage: message,
    });
  }

  const searchModels = getOrderedSearchGroundingModelChain(
    geminiConfig.triagePrimaryModel
  );
  const prompt = buildContactsPrompt(locality.localityQuery);

  const geminiResult = await executeSearchGroundedGeminiPrompt({
    prompt,
    apiKeys: geminiConfig.apiKeys,
    models: searchModels,
    fetchImpl,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  });

  if (!geminiResult.ok) {
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: locality.resolution,
      errorMessage: geminiResult.errorMessage,
    });
  }

  let contacts: AgricultureContactItem[];
  try {
    contacts = await normalizeAndVerifyContacts({
      rawText: geminiResult.text,
      groundingChunks: geminiResult.groundingChunks,
      retrievedAt,
      district: locality.district,
      municipality: locality.municipality,
      defaultServiceArea: locality.localityQuery,
      fetchImpl,
    });
  } catch {
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: locality.resolution,
      errorMessage:
        "Gemini contact search output did not match the expected agriculture contacts JSON schema.",
    });
  }

  const genericReferralNote = buildGenericReferralNote(
    locality.district,
    locality.municipality
  );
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
      model_used: geminiResult.modelUsed,
      contacts,
      generic_referral_note: genericReferralNote,
    },
  };
}
