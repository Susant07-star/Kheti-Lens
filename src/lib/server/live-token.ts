import {
  getGeminiServerConfig,
  ServerEnvError,
  type GeminiLiveModelId,
} from "@/lib/server/env";
import type {
  LiveBidiSetupPayload,
  LiveSessionLanguage,
  LiveTokenRequestPayload,
  LiveTokenResponsePayload,
} from "@/types/live";

const DEFAULT_TIMEOUT_MS = 8_000;
const SESSION_EXPIRE_MINUTES = 30;
const NEW_SESSION_EXPIRE_MINUTES = 2;
const DEFAULT_CROP_NAME = "Tomato";
const MAX_FIELD_LENGTH = 160;
const MAX_RESUMPTION_HANDLE_LENGTH = 2_048;

const GEMINI_AUTH_TOKENS_URL =
  "https://generativelanguage.googleapis.com/v1beta/auth_tokens";
const GEMINI_CONSTRAINED_WS_BASE =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";

export class LiveTokenValidationError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "LiveTokenValidationError";
    this.code = code;
  }
}

export class LiveTokenProvisionError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 503) {
    super(message);
    this.name = "LiveTokenProvisionError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ProvisionLiveTokenOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOptionalBoundedString(
  value: unknown,
  fieldName: string,
  maxLength: number
): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (typeof value !== "string") {
    throw new LiveTokenValidationError(
      "INVALID_FIELD_TYPE",
      `${fieldName} must be a string when provided.`
    );
  }

  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new LiveTokenValidationError(
      "FIELD_TOO_LONG",
      `${fieldName} must not exceed ${maxLength} characters.`
    );
  }

  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseLiveTokenRequestPayload(
  rawPayload: unknown
): Required<Pick<LiveTokenRequestPayload, "language" | "crop">> & {
  area_label?: string;
  resumption_handle?: string;
} {
  if (rawPayload === undefined || rawPayload === null) {
    return {
      language: "en",
      crop: DEFAULT_CROP_NAME,
    };
  }

  if (!isRecord(rawPayload)) {
    throw new LiveTokenValidationError(
      "INVALID_PAYLOAD",
      "Request body must be a JSON object."
    );
  }

  let language: LiveSessionLanguage = "en";
  if (rawPayload.language !== undefined && rawPayload.language !== null) {
    if (rawPayload.language !== "ne" && rawPayload.language !== "en") {
      throw new LiveTokenValidationError(
        "INVALID_LANGUAGE",
        'language must be "ne" or "en".'
      );
    }
    language = rawPayload.language;
  }

  const crop =
    parseOptionalBoundedString(rawPayload.crop, "crop", MAX_FIELD_LENGTH) ??
    DEFAULT_CROP_NAME;
  const areaLabel = parseOptionalBoundedString(
    rawPayload.area_label,
    "area_label",
    MAX_FIELD_LENGTH
  );
  const resumptionHandle = parseOptionalBoundedString(
    rawPayload.resumption_handle,
    "resumption_handle",
    MAX_RESUMPTION_HANDLE_LENGTH
  );

  return {
    language,
    crop,
    area_label: areaLabel,
    resumption_handle: resumptionHandle,
  };
}

export function buildVoiceConsultationSystemInstruction(params: {
  language: LiveSessionLanguage;
  crop: string;
  areaLabel?: string;
}): string {
  const preferredLangNote =
    params.language === "ne"
      ? "Start and respond primarily in natural, clear Nepali (switching smoothly if the farmer speaks English)."
      : "Start and respond primarily in simple, farmer-friendly English (switching smoothly to Nepali whenever the farmer speaks Nepali).";

  const localityNote = params.areaLabel
    ? `Confirmed growing area (coarse locality): ${params.areaLabel}. Do not invent localized outbreaks unless explicit [LOCAL CONTEXT] facts are injected.`
    : "No growing area is confirmed (visual/voice-only mode). Make zero localized weather or outbreak claims.";

  return [
    "You are Kheti Lens, a cautious Nepali-English agricultural crop triage voice assistant.",
    preferredLangNote,
    `Pilot crop under discussion: ${params.crop}.`,
    localityNote,
    "Safety and conversation rules:",
    "1. Keep each spoken turn concise (1-3 short sentences) and ask one clear symptom or crop-history question at a time (e.g., affected plant part, when symptoms started, how many plants are affected, recent moisture/dew, or prior sprays).",
    "2. You are a triage and case-intake assistant, NOT a definitive diagnostic authority. Never state a percentage confidence score, never assert a guaranteed disease diagnosis, and never prescribe chemical pesticide dosages or pre-harvest intervals.",
    "3. In this voice-only consultation mode, do not ask the farmer to point a camera unless visual scanning is explicitly started.",
    "4. Recommend consulting a local JTA or Krishi Gyan Kendra whenever symptoms sound severe or rapidly spreading.",
  ].join("\n");
}

export function buildLiveBidiSetup(params: {
  model: GeminiLiveModelId;
  language: LiveSessionLanguage;
  crop: string;
  areaLabel?: string;
  resumptionHandle?: string;
}): LiveBidiSetupPayload {
  // Intentionally omits thinkingConfig / thinkingLevel to keep Live in fast default mode,
  // and leaves proactive video disabled by default.
  return {
    model: `models/${params.model}`,
    generationConfig: {
      responseModalities: ["AUDIO"],
    },
    systemInstruction: {
      parts: [
        {
          text: buildVoiceConsultationSystemInstruction({
            language: params.language,
            crop: params.crop,
            areaLabel: params.areaLabel,
          }),
        },
      ],
    },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    contextWindowCompression: {
      slidingWindow: {},
    },
    sessionResumption: params.resumptionHandle
      ? { handle: params.resumptionHandle }
      : {},
  };
}

export async function provisionLiveEphemeralToken(
  rawRequest: LiveTokenRequestPayload = {},
  options: ProvisionLiveTokenOptions = {}
): Promise<LiveTokenResponsePayload> {
  const parsedRequest = parseLiveTokenRequestPayload(rawRequest);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let geminiConfig;
  try {
    geminiConfig = getGeminiServerConfig(options.env);
  } catch (error) {
    const message =
      error instanceof ServerEnvError
        ? error.message
        : "Gemini server credentials are not configured.";
    throw new LiveTokenProvisionError("MISSING_SERVER_CREDENTIALS", message, 503);
  }

  const orderedLiveModels: GeminiLiveModelId[] = Array.from(
    new Set<GeminiLiveModelId>([
      geminiConfig.livePrimaryModel,
      geminiConfig.liveFallbackModel,
    ])
  );

  const issuedAtMs = now().getTime();
  const expiresAt = new Date(
    issuedAtMs + SESSION_EXPIRE_MINUTES * 60_000
  ).toISOString();
  const newSessionExpiresAt = new Date(
    issuedAtMs + NEW_SESSION_EXPIRE_MINUTES * 60_000
  ).toISOString();

  let sawQuota429 = false;
  let sawHighDemand503 = false;
  let sawTimeout = false;
  let lastHttpStatus: number | null = null;

  for (const candidateModel of orderedLiveModels) {
    const setup = buildLiveBidiSetup({
      model: candidateModel,
      language: parsedRequest.language,
      crop: parsedRequest.crop,
      areaLabel: parsedRequest.area_label,
      resumptionHandle: parsedRequest.resumption_handle,
    });

    const tokenRequestBody = {
      uses: 2,
      expireTime: expiresAt,
      newSessionExpireTime: newSessionExpiresAt,
      bidiGenerateContentSetup: setup,
    };

    for (const apiKey of geminiConfig.apiKeys) {
      let response: Response;
      try {
        response = await fetchImpl(GEMINI_AUTH_TOKENS_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify(tokenRequestBody),
          cache: "no-store",
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        if (
          error instanceof Error &&
          (error.name === "TimeoutError" || error.name === "AbortError")
        ) {
          sawTimeout = true;
        }
        continue;
      }

      if (response.ok) {
        let parsedBody: unknown;
        try {
          parsedBody = await response.json();
        } catch {
          throw new LiveTokenProvisionError(
            "INVALID_UPSTREAM_TOKEN_JSON",
            "Gemini ephemeral token service returned invalid JSON.",
            502
          );
        }

        const tokenName =
          isRecord(parsedBody) && typeof parsedBody.name === "string"
            ? parsedBody.name.trim()
            : "";

        if (!tokenName) {
          throw new LiveTokenProvisionError(
            "MISSING_EPHEMERAL_TOKEN_NAME",
            "Gemini ephemeral token service response did not include a token name.",
            502
          );
        }

        return {
          token: tokenName,
          websocket_url: `${GEMINI_CONSTRAINED_WS_BASE}?access_token=${encodeURIComponent(
            tokenName
          )}`,
          model_used: candidateModel,
          expires_at: expiresAt,
          new_session_expires_at: newSessionExpiresAt,
          setup,
        };
      }

      lastHttpStatus = response.status;
      if (response.status === 429) {
        sawQuota429 = true;
        continue;
      }
      if (response.status === 503) {
        sawHighDemand503 = true;
        continue;
      }
      if (response.status === 400) {
        throw new LiveTokenProvisionError(
          "LIVE_TOKEN_CONFIG_REJECTED",
          `Gemini ephemeral token configuration was rejected for model "${candidateModel}" (HTTP 400).`,
          502
        );
      }

      // 401/403/404/5xx: try next server key on same Live model first, then fallback Live model.
      continue;
    }
  }

  if (sawQuota429) {
    throw new LiveTokenProvisionError(
      "LIVE_QUOTA_EXHAUSTED",
      "Gemini Live token quota is currently exhausted (HTTP 429) across configured server keys and approved Live models.",
      503
    );
  }

  if (sawHighDemand503 || sawTimeout) {
    throw new LiveTokenProvisionError(
      "LIVE_SERVICE_UNAVAILABLE",
      "Gemini Live token service timed out or reported temporary high demand (HTTP 503).",
      503
    );
  }

  throw new LiveTokenProvisionError(
    "LIVE_TOKEN_PROVISION_FAILED",
    lastHttpStatus
      ? `Unable to issue Gemini Live ephemeral token (last HTTP ${lastHttpStatus}).`
      : "Unable to reach Gemini Live ephemeral token service.",
    503
  );
}
