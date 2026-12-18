import {
  getGeminiServerConfig,
  getOrderedSearchGroundingModelChain,
  ServerEnvError,
} from "@/lib/server/env";
import {
  parseWeatherRequestPayload,
  WeatherRequestValidationError,
} from "@/lib/server/open-meteo";
import type {
  ConfirmedArea,
  ContextEnvelope,
  GeographicResolution,
  SeasonalAlertItem,
  SeasonalAlertsContextData,
} from "@/types/context";

const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_CROP_NAME_LENGTH = 80;
const MAX_ALERTS_RETURNED = 5;
const GEMINI_API_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta/models";

export const SEASONAL_ALERTS_SOURCE =
  "Gemini Google Search Grounding (public crop & regional advisories; not proof of farm outbreak)";

export class SeasonalAlertsValidationError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "SeasonalAlertsValidationError";
    this.code = code;
  }
}

export interface GroundedWebChunk {
  uri: string;
  title: string;
}

export type GroundedGeminiCallResult =
  | {
      ok: true;
      modelUsed: string;
      text: string;
      groundingChunks: GroundedWebChunk[];
    }
  | {
      ok: false;
      errorMessage: string;
    };

export interface SeasonalAlertsFetchOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    return false;
  }
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function parseSeasonalAlertsRequestPayload(payload: unknown): {
  area: ConfirmedArea;
  crop: string;
} {
  let area: ConfirmedArea;
  try {
    area = parseWeatherRequestPayload(payload);
  } catch (error) {
    if (error instanceof WeatherRequestValidationError) {
      throw new SeasonalAlertsValidationError(error.code, error.message);
    }
    throw error;
  }

  const rawRecord = payload as Record<string, unknown>;
  if (rawRecord.crop === undefined || rawRecord.crop === null) {
    throw new SeasonalAlertsValidationError(
      "CROP_REQUIRED",
      "Specify the farmer's crop before searching for seasonal alerts."
    );
  }

  if (typeof rawRecord.crop !== "string") {
    throw new SeasonalAlertsValidationError(
      "INVALID_CROP_FIELD",
      "crop must be a string when provided."
    );
  }

  const trimmedCrop = rawRecord.crop.trim();
  if (!trimmedCrop) {
    throw new SeasonalAlertsValidationError(
      "CROP_REQUIRED",
      "Specify the farmer's crop before searching for seasonal alerts."
    );
  }
  if (trimmedCrop.length > MAX_CROP_NAME_LENGTH) {
    throw new SeasonalAlertsValidationError(
      "CROP_NAME_TOO_LONG",
      `crop must be at most ${MAX_CROP_NAME_LENGTH} characters.`
    );
  }

  return {
    area,
    crop: trimmedCrop,
  };
}

function extractGroundingChunks(rawCandidate: Record<string, unknown>): GroundedWebChunk[] {
  if (!isRecord(rawCandidate.groundingMetadata)) {
    return [];
  }

  const rawChunks = rawCandidate.groundingMetadata.groundingChunks;
  if (!Array.isArray(rawChunks)) {
    return [];
  }

  const chunks: GroundedWebChunk[] = [];
  for (const item of rawChunks) {
    if (!isRecord(item) || !isRecord(item.web)) {
      continue;
    }
    const uri = item.web.uri;
    const title =
      typeof item.web.title === "string" && item.web.title.trim().length > 0
        ? item.web.title.trim()
        : "";
    if (isHttpsUrl(uri)) {
      chunks.push({
        uri: uri.trim(),
        title: title || new URL(uri.trim()).hostname,
      });
    }
  }

  return chunks;
}

function extractCandidateText(rawCandidate: Record<string, unknown>): string {
  if (!isRecord(rawCandidate.content) || !Array.isArray(rawCandidate.content.parts)) {
    return "";
  }

  return rawCandidate.content.parts
    .map((part) => (isRecord(part) && typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();
}

function resolveDisplayedModelName(
  requestedModel: string,
  responseModelVersion: unknown
): string {
  if (
    typeof responseModelVersion !== "string" ||
    responseModelVersion.trim().length === 0
  ) {
    return requestedModel;
  }

  const actual = responseModelVersion.trim().replace(/^models\//, "");
  if (actual === requestedModel || actual.startsWith(`${requestedModel}-`)) {
    return requestedModel;
  }

  return `${requestedModel} (routed:${actual})`;
}

export async function executeSearchGroundedGeminiPrompt(params: {
  prompt: string;
  apiKeys: readonly string[];
  models: readonly string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<GroundedGeminiCallResult> {
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let sawQuota429 = false;
  let sawHighDemand503 = false;
  let sawTimeout = false;
  let lastStatus: number | null = null;

  for (const model of params.models) {
    const endpoint = `${GEMINI_API_BASE_URL}/${encodeURIComponent(model)}:generateContent`;

    for (const apiKey of params.apiKeys) {
      let response: Response;
      try {
        response = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ text: params.prompt }],
              },
            ],
            tools: [{ google_search: {} }],
            generationConfig: {
              temperature: 0.1,
            },
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const isTimeout =
          error instanceof Error &&
          (error.name === "TimeoutError" || error.name === "AbortError");
        if (isTimeout) {
          sawTimeout = true;
        }
        // Rotate to the next API key for the same model first.
        continue;
      }

      if (response.ok) {
        let rawBody: unknown;
        try {
          rawBody = await response.json();
        } catch {
          return {
            ok: false,
            errorMessage: "Gemini Search Grounding returned malformed JSON.",
          };
        }

        if (
          !isRecord(rawBody) ||
          !Array.isArray(rawBody.candidates) ||
          rawBody.candidates.length === 0 ||
          !isRecord(rawBody.candidates[0])
        ) {
          return {
            ok: false,
            errorMessage: "Gemini Search Grounding returned no candidate content.",
          };
        }

        const firstCandidate = rawBody.candidates[0];
        return {
          ok: true,
          modelUsed: resolveDisplayedModelName(model, rawBody.modelVersion),
          text: extractCandidateText(firstCandidate),
          groundingChunks: extractGroundingChunks(firstCandidate),
        };
      }

      lastStatus = response.status;
      if (response.status === 429) {
        sawQuota429 = true;
        continue;
      }

      if (response.status === 503) {
        sawHighDemand503 = true;
        continue;
      }

      if (response.status === 400) {
        const errBody = await response.json().catch(() => null);
        const errMsg =
          isRecord(errBody) &&
          isRecord(errBody.error) &&
          typeof errBody.error.message === "string"
            ? errBody.error.message
            : "";

        // If a specific model does not support google_search tool, skip remaining keys for this model.
        if (/search as tool is not enabled|not supported/i.test(errMsg)) {
          break;
        }

        return {
          ok: false,
          errorMessage: "Gemini Search Grounding rejected the request (HTTP 400).",
        };
      }

      // 401, 403, 404 (e.g. model unavailable on newer free-tier account), or 5xx:
      // try remaining keys on this model, then step down to the next fallback model.
      continue;
    }
  }

  if (sawQuota429) {
    return {
      ok: false,
      errorMessage:
        "Google Search grounding quota is exhausted or unavailable (HTTP 429) across configured Gemini keys and fallback models.",
    };
  }

  if (sawHighDemand503 || sawTimeout) {
    return {
      ok: false,
      errorMessage:
        "Gemini Search Grounding models timed out or reported temporary high demand (HTTP 503).",
    };
  }

  return {
    ok: false,
    errorMessage: lastStatus
      ? `Gemini Search Grounding failed across configured models (last HTTP ${lastStatus}).`
      : "Gemini Search Grounding service could not be reached.",
  };
}

export function extractJsonObjectFromText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
    throw new Error("No JSON object found in model output.");
  }

  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

function isUrlBackedByGroundingChunks(
  citationUrl: string,
  citationTitle: string,
  chunks: readonly GroundedWebChunk[]
): boolean {
  if (chunks.length === 0) {
    return false;
  }

  let citationHost = "";
  try {
    citationHost = new URL(citationUrl).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return false;
  }

  const normalizedUrl = citationUrl.replace(/\/+$/, "").toLowerCase();
  const normalizedTitle = citationTitle.trim().toLowerCase();

  return chunks.some((chunk) => {
    const chunkUrl = chunk.uri.replace(/\/+$/, "").toLowerCase();
    if (chunkUrl === normalizedUrl) {
      return true;
    }

    let chunkHost = "";
    try {
      chunkHost = new URL(chunk.uri).hostname.replace(/^www\./i, "").toLowerCase();
    } catch {
      chunkHost = "";
    }

    if (chunkHost && chunkHost === citationHost) {
      return true;
    }

    // Gemini v1beta often wraps URLs via vertexaisearch.cloud.google.com/grounding-api-redirect
    // while placing the source domain or title in web.title.
    const chunkTitleLower = chunk.title.trim().toLowerCase().replace(/^www\./i, "");
    if (!chunkTitleLower) {
      return false;
    }

    return (
      (citationHost.length > 0 &&
        (chunkTitleLower === citationHost ||
          citationHost.endsWith(`.${chunkTitleLower}`) ||
          chunkTitleLower.includes(citationHost))) ||
      (normalizedTitle.length >= 6 && chunkTitleLower === normalizedTitle)
    );
  });
}

function normalizeAlertsFromModelText(params: {
  rawText: string;
  groundingChunks: readonly GroundedWebChunk[];
  retrievedAt: string;
  defaultCrop: string;
  defaultAreaLabel: string;
}): SeasonalAlertItem[] {
  const parsed = extractJsonObjectFromText(params.rawText);
  if (!isRecord(parsed) || !Array.isArray(parsed.alerts)) {
    throw new Error("Model output JSON is missing an alerts array.");
  }

  const normalized: SeasonalAlertItem[] = [];

  for (const item of parsed.alerts) {
    if (!isRecord(item)) {
      continue;
    }

    const title = typeof item.title === "string" ? item.title.trim() : "";
    const summary = typeof item.summary === "string" ? item.summary.trim() : "";
    let citationUrl =
      typeof item.citation_url === "string" ? item.citation_url.trim() : "";
    let citationTitle =
      typeof item.citation_title === "string" ? item.citation_title.trim() : "";

    // If the model omitted a direct URL or gave a non-HTTPS URL, check if a single matching chunk title exists.
    if (!isHttpsUrl(citationUrl) && citationTitle && params.groundingChunks.length > 0) {
      const matchedChunk = params.groundingChunks.find(
        (c) => c.title.toLowerCase() === citationTitle.toLowerCase()
      );
      if (matchedChunk) {
        citationUrl = matchedChunk.uri;
      }
    }

    if (!title || !summary || !isHttpsUrl(citationUrl)) {
      continue;
    }

    if (!citationTitle) {
      citationTitle = new URL(citationUrl).hostname;
    }

    const publishedOrRetrievedAt =
      typeof item.published_or_retrieved_at === "string" &&
      item.published_or_retrieved_at.trim().length > 0
        ? item.published_or_retrieved_at.trim()
        : params.retrievedAt;

    const cropScope =
      typeof item.crop_scope === "string" && item.crop_scope.trim().length > 0
        ? item.crop_scope.trim()
        : params.defaultCrop;

    const geographicScope =
      typeof item.geographic_scope === "string" &&
      item.geographic_scope.trim().length > 0
        ? item.geographic_scope.trim()
        : params.defaultAreaLabel;

    const isGrounded = isUrlBackedByGroundingChunks(
      citationUrl,
      citationTitle,
      params.groundingChunks
    );

    normalized.push({
      title,
      summary,
      citation_url: citationUrl,
      citation_title: citationTitle,
      published_or_retrieved_at: publishedOrRetrievedAt,
      crop_scope: cropScope,
      geographic_scope: geographicScope,
      grounding_status: isGrounded ? "grounded" : "unverified",
    });

    if (normalized.length >= MAX_ALERTS_RETURNED) {
      break;
    }
  }

  return normalized;
}

function resolveCoarseLocalityForAlerts(
  area: Exclude<ConfirmedArea, { mode: "none" }>
):
  | {
      localityQuery: string;
      resolution: GeographicResolution;
    }
  | {
      unavailableMessage: string;
    } {
  const district = area.district?.trim() || "";
  const municipality = area.municipality?.trim() || "";

  if (!district && !municipality) {
    return {
      unavailableMessage:
        "Administrative district or municipality is required for public seasonal alerts; exact GPS coordinates are never sent to external search.",
    };
  }

  if (municipality && district) {
    return {
      localityQuery: `${municipality}, ${district} District, Nepal`,
      resolution: "municipality",
    };
  }

  if (district) {
    return {
      localityQuery: `${district} District, Nepal`,
      resolution: "district",
    };
  }

  return {
    localityQuery: `${municipality}, Nepal`,
    resolution: "municipality",
  };
}

function buildAlertsPrompt(crop: string, localityQuery: string): string {
  return [
    `Use Google Search to find current or seasonal public crop pest and disease advisories relevant to growing "${crop}" in or near "${localityQuery}".`,
    "Prioritize credible official agriculture bodies (Ministry of Agriculture and Livestock Development Nepal / MoALD, NARC, Plant Quarantine and Pesticide Management Centre / PQPMC, Krishi Gyan Kendra, provincial agriculture ministries, or FAO).",
    "Rules:",
    "1. Never invent alerts, URLs, or outbreaks. If no credible public seasonal alert is found, return {\"alerts\": []}.",
    "2. Treat advisories strictly as regional awareness, never as proof of disease on a specific farm, and do not include chemical pesticide dosages.",
    "3. Return ONLY a JSON object with this exact shape:",
    '{ "alerts": [ { "title": "short advisory title", "summary": "1-2 sentence neutral summary", "citation_url": "https://...", "citation_title": "publisher or page title", "published_or_retrieved_at": "YYYY-MM-DD or ISO date if stated", "crop_scope": "crop covered", "geographic_scope": "district/province/national scope" } ] }',
  ].join("\n");
}

function buildUnavailableEnvelope(params: {
  retrievedAt: string | null;
  geographicResolution: GeographicResolution;
  errorMessage: string;
}): ContextEnvelope<SeasonalAlertsContextData> {
  return {
    source: SEASONAL_ALERTS_SOURCE,
    retrieved_at: params.retrievedAt,
    valid_time: null,
    geographic_resolution: params.geographicResolution,
    status: "unavailable",
    data: null,
    error_message: params.errorMessage,
  };
}

export async function fetchSeasonalAlertsContext(
  area: ConfirmedArea,
  crop: string,
  options: SeasonalAlertsFetchOptions = {}
): Promise<ContextEnvelope<SeasonalAlertsContextData>> {
  const now = options.now ?? (() => new Date());

  if (area.mode === "none") {
    return buildUnavailableEnvelope({
      retrievedAt: null,
      geographicResolution: "none",
      errorMessage:
        "No confirmed growing area provided; running in visual-only mode without localized seasonal alert claims.",
    });
  }

  const retrievedAt = now().toISOString();
  const locality = resolveCoarseLocalityForAlerts(area);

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
  const prompt = buildAlertsPrompt(crop, locality.localityQuery);

  const geminiResult = await executeSearchGroundedGeminiPrompt({
    prompt,
    apiKeys: geminiConfig.apiKeys,
    models: searchModels,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
  });

  if (!geminiResult.ok) {
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: locality.resolution,
      errorMessage: geminiResult.errorMessage,
    });
  }

  let alerts: SeasonalAlertItem[];
  try {
    alerts = normalizeAlertsFromModelText({
      rawText: geminiResult.text,
      groundingChunks: geminiResult.groundingChunks,
      retrievedAt,
      defaultCrop: crop,
      defaultAreaLabel: locality.localityQuery,
    });
  } catch {
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: locality.resolution,
      errorMessage:
        "Gemini Search Grounding output did not match the expected seasonal alerts JSON schema.",
    });
  }

  if (alerts.length === 0) {
    return {
      source: SEASONAL_ALERTS_SOURCE,
      retrieved_at: retrievedAt,
      valid_time: retrievedAt,
      geographic_resolution: locality.resolution,
      status: "no_verified_report",
      data: {
        model_used: geminiResult.modelUsed,
        alerts: [],
      },
    };
  }

  return {
    source: SEASONAL_ALERTS_SOURCE,
    retrieved_at: retrievedAt,
    valid_time: retrievedAt,
    geographic_resolution: locality.resolution,
    status: "available",
    data: {
      model_used: geminiResult.modelUsed,
      alerts,
    },
  };
}
