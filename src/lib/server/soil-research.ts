import {
  parseWeatherRequestPayload,
  WeatherRequestValidationError,
} from "@/lib/server/open-meteo";
import type {
  ConfirmedArea,
  SoilResearchResult,
  SoilResearchSource,
} from "@/types/context";

const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
const SEARCH_TIMEOUT_MS = 12_000;
const MAX_SOURCES = 5;

export {
  parseWeatherRequestPayload as parseSoilResearchRequestPayload,
  WeatherRequestValidationError as SoilResearchValidationError,
};

export class SoilResearchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SoilResearchError";
  }
}

export interface SoilResearchOptions {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getLocation(area: ConfirmedArea): string {
  if (area.mode === "none") {
    throw new SoilResearchError(
      "Select a district or municipality before searching for soil information."
    );
  }

  const municipality = area.municipality?.trim() || "";
  const district = area.district?.trim() || "";
  const locality = [municipality, district]
    .filter(
      (part) =>
        part.length > 0 && !/^unknown (district|municipality)$/i.test(part)
    )
    .join(", ");

  if (!locality) {
    throw new SoilResearchError(
      "A selected municipality or district is required for soil research."
    );
  }

  return `${locality}, Nepal`;
}

function parseSources(value: unknown): SoilResearchSource[] {
  if (!Array.isArray(value)) return [];

  return value
    .slice(0, MAX_SOURCES)
    .flatMap((rawSource): SoilResearchSource[] => {
      if (!isRecord(rawSource)) return [];

      const title =
        typeof rawSource.title === "string" ? rawSource.title.trim() : "";
      const url = typeof rawSource.url === "string" ? rawSource.url.trim() : "";
      const content =
        typeof rawSource.content === "string" ? rawSource.content.trim() : "";

      try {
        if (!title || !content || new URL(url).protocol !== "https:") return [];
      } catch {
        return [];
      }

      return [{ title, url, content: content.slice(0, 1_200) }];
    });
}

export async function fetchSoilResearch(
  area: ConfirmedArea,
  options: SoilResearchOptions = {}
): Promise<SoilResearchResult> {
  const location = getLocation(area);
  const apiKey = options.apiKey ?? process.env.TAVILY_API_KEY;
  if (!apiKey?.trim()) {
    throw new SoilResearchError("TAVILY_API_KEY is not configured on the server.");
  }

  const query = `What soil types and soil characteristics are found in ${location}?`;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const response = await fetchImpl(TAVILY_SEARCH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      search_depth: "basic",
      topic: "general",
      country: "nepal",
      max_results: MAX_SOURCES,
      include_answer: "advanced",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new SoilResearchError(
      `Tavily Search returned HTTP ${response.status}.`
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new SoilResearchError("Tavily Search returned invalid JSON.");
  }

  if (!isRecord(payload)) {
    throw new SoilResearchError("Tavily Search returned an invalid response.");
  }

  const answer =
    typeof payload.answer === "string" && payload.answer.trim()
      ? payload.answer.trim().slice(0, 5_000)
      : null;

  return {
    location,
    query,
    answer,
    sources: parseSources(payload.results),
    retrieved_at: (options.now ?? (() => new Date()))().toISOString(),
  };
}
