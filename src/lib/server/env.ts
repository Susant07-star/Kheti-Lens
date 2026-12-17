export const ALLOWED_GEMINI_LIVE_MODELS = [
  "gemini-4-live",
  "gemini-3.8-live",
] as const;

export const ALLOWED_GEMINI_RESEARCH_TRIAGE_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash-lite",
] as const;

export const ALLOWED_GEMINI_SEARCH_GROUNDING_MODELS = [
  "gemini-2.5-flash",
  ...ALLOWED_GEMINI_RESEARCH_TRIAGE_MODELS,
] as const;

export type GeminiLiveModelId = (typeof ALLOWED_GEMINI_LIVE_MODELS)[number];
export type GeminiResearchTriageModelId =
  (typeof ALLOWED_GEMINI_RESEARCH_TRIAGE_MODELS)[number];
export type GeminiSearchGroundingModelId =
  (typeof ALLOWED_GEMINI_SEARCH_GROUNDING_MODELS)[number];

export interface GeminiServerConfig {
  apiKeys: readonly string[];
  livePrimaryModel: GeminiLiveModelId;
  liveFallbackModel: GeminiLiveModelId;
  triagePrimaryModel: GeminiResearchTriageModelId;
}

export interface SupabaseServerConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string | null;
}

const DEFAULT_OPEN_METEO_BASE_URL = "https://api.open-meteo.com/v1/forecast";

type EnvSource = Record<string, string | undefined>;

export class ServerEnvError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ServerEnvError";
    this.code = code;
  }
}

export function parseGeminiApiKeys(rawKeys: string | undefined): string[] {
  if (!rawKeys || rawKeys.trim().length === 0) {
    throw new ServerEnvError(
      "MISSING_GEMINI_API_KEYS",
      "GEMINI_API_KEYS is not configured on the server."
    );
  }

  const keys = rawKeys
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (keys.length === 0) {
    throw new ServerEnvError(
      "EMPTY_GEMINI_API_KEYS",
      "GEMINI_API_KEYS did not contain any usable server API key entries."
    );
  }

  const uniqueKeys = Array.from(new Set(keys));
  return uniqueKeys;
}

function parseLiveModel(
  rawValue: string | undefined,
  fallbackDefault: GeminiLiveModelId,
  envVarName: string
): GeminiLiveModelId {
  const candidate = rawValue?.trim() || fallbackDefault;

  if (
    (ALLOWED_GEMINI_LIVE_MODELS as readonly string[]).includes(candidate)
  ) {
    return candidate as GeminiLiveModelId;
  }

  throw new ServerEnvError(
    "UNSUPPORTED_GEMINI_LIVE_MODEL",
    `${envVarName} specifies an unapproved Live model "${candidate}". Allowed models: ${ALLOWED_GEMINI_LIVE_MODELS.join(", ")}.`
  );
}

function parseResearchTriageModel(
  rawValue: string | undefined,
  fallbackDefault: GeminiResearchTriageModelId,
  envVarName: string
): GeminiResearchTriageModelId {
  const candidate = rawValue?.trim() || fallbackDefault;

  if (candidate === "gemini-2.5-flash") {
    throw new ServerEnvError(
      "DEPRECATED_GEMINI_MODEL",
      `${envVarName} cannot use deprecated "gemini-2.5-flash" due to implicit routing. Configure an approved model (${ALLOWED_GEMINI_RESEARCH_TRIAGE_MODELS.join(", ")}).`
    );
  }

  if (
    (ALLOWED_GEMINI_RESEARCH_TRIAGE_MODELS as readonly string[]).includes(
      candidate
    )
  ) {
    return candidate as GeminiResearchTriageModelId;
  }

  throw new ServerEnvError(
    "UNSUPPORTED_GEMINI_TRIAGE_MODEL",
    `${envVarName} specifies an unapproved research/triage model "${candidate}". Allowed models: ${ALLOWED_GEMINI_RESEARCH_TRIAGE_MODELS.join(", ")}.`
  );
}

export function getGeminiServerConfig(
  env: EnvSource = process.env
): GeminiServerConfig {
  const apiKeys = Object.freeze(parseGeminiApiKeys(env.GEMINI_API_KEYS));
  const livePrimaryModel = parseLiveModel(
    env.GEMINI_LIVE_PRIMARY_MODEL,
    "gemini-4-live",
    "GEMINI_LIVE_PRIMARY_MODEL"
  );
  const liveFallbackModel = parseLiveModel(
    env.GEMINI_LIVE_FALLBACK_MODEL,
    "gemini-3.8-live",
    "GEMINI_LIVE_FALLBACK_MODEL"
  );
  const triagePrimaryModel = parseResearchTriageModel(
    env.GEMINI_TRIAGE_PRIMARY_MODEL,
    "gemini-4-hydrogen",
    "GEMINI_TRIAGE_PRIMARY_MODEL"
  );

  return {
    apiKeys,
    livePrimaryModel,
    liveFallbackModel,
    triagePrimaryModel,
  };
}

export function getOrderedTriageModelChain(
  primaryModel: GeminiResearchTriageModelId
): GeminiResearchTriageModelId[] {
  return Array.from(
    new Set<GeminiResearchTriageModelId>([
      primaryModel,
      ...ALLOWED_GEMINI_RESEARCH_TRIAGE_MODELS,
    ])
  );
}

export function getOrderedSearchGroundingModelChain(
  primaryTriageModel: GeminiResearchTriageModelId
): GeminiSearchGroundingModelId[] {
  // Gemini 2.5 carries the 1.5K/day Free-Tier Search Grounding quota on eligible keys;
  // falls back through the approved 4.x / 3.x triage models when Paid-Tier Search is active.
  return Array.from(
    new Set<GeminiSearchGroundingModelId>([
      "gemini-2.5-flash",
      ...getOrderedTriageModelChain(primaryTriageModel),
    ])
  );
}

export function getOpenMeteoBaseUrl(env: EnvSource = process.env): string {
  const candidate = env.OPEN_METEO_BASE_URL?.trim() || DEFAULT_OPEN_METEO_BASE_URL;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new ServerEnvError(
      "INVALID_OPEN_METEO_URL",
      "OPEN_METEO_BASE_URL is not a valid URL."
    );
  }

  if (parsed.protocol !== "https:") {
    throw new ServerEnvError(
      "INSECURE_OPEN_METEO_URL",
      "OPEN_METEO_BASE_URL must use https."
    );
  }

  return parsed.toString();
}

export function getSupabaseServerConfig(
  env: EnvSource = process.env
): SupabaseServerConfig | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;

  if (!url || !anonKey) {
    return null;
  }

  return {
    url,
    anonKey,
    serviceRoleKey,
  };
}
