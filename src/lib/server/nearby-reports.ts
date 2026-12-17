import { getSupabaseServerConfig } from "@/lib/server/env";
import {
  parseWeatherRequestPayload,
  WeatherRequestValidationError,
} from "@/lib/server/open-meteo";
import type {
  ConfirmedArea,
  ContextEnvelope,
  GeographicResolution,
  NearbyReportsContextData,
} from "@/types/context";

const DEFAULT_TIMEOUT_MS = 8_000;
const NEARBY_WINDOW_DAYS = 14;
const NEARBY_RADIUS_METERS = 5_000;

export const POSTGIS_NEARBY_REPORTS_SOURCE =
  "KrishiDrishti Consented Nearby Crop Reports (Supabase PostGIS aggregate)";

export {
  parseWeatherRequestPayload as parseNearbyReportsRequestPayload,
  WeatherRequestValidationError as NearbyReportsValidationError,
};

export interface NearbyReportsFetchOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
}

interface ResolvedAggregateScope {
  queryMode: "consented_5km_radius" | "administrative_area";
  geographicResolution: GeographicResolution;
  scopeLabel: string;
  rpcBody: Record<string, unknown>;
}

interface RawNearbyOutbreakRow {
  report_count: number;
  has_demo_data: boolean;
  latest_reported_at: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatAdministrativeLabel(params: {
  district: string;
  municipality: string;
  ward?: string;
}): { label: string; resolution: GeographicResolution } {
  const district = params.district.trim();
  const municipality = params.municipality.trim();
  const ward = params.ward?.trim();

  if (ward && ward.length > 0) {
    return {
      label: `${municipality} Ward ${ward}, ${district} (administrative aggregate; not a 5 km farm radius)`,
      resolution: "ward",
    };
  }

  return {
    label: `${municipality}, ${district} (administrative aggregate; not a 5 km farm radius)`,
    resolution: "municipality",
  };
}

function resolveNearbyQueryScope(
  area: Exclude<ConfirmedArea, { mode: "none" }>
): ResolvedAggregateScope | { unavailableReason: string; resolution: GeographicResolution } {
  if (area.mode === "precise_gps") {
    if (area.consent_for_nearby_5km_query) {
      return {
        queryMode: "consented_5km_radius",
        geographicResolution: "precise_gps_5km",
        scopeLabel: "Within 5 km of consented precise GPS location (past 14 days)",
        rpcBody: {
          p_query_mode: "consented_5km_radius",
          p_latitude: area.coordinates.latitude,
          p_longitude: area.coordinates.longitude,
          p_radius_m: NEARBY_RADIUS_METERS,
          p_window_days: NEARBY_WINDOW_DAYS,
        },
      };
    }

    // Separate 5 km consent was NOT granted: never run a coordinate radius query.
    // Fall back to administrative aggregate only when district + municipality are available.
    if (
      area.district &&
      area.district.trim().length > 0 &&
      area.municipality &&
      area.municipality.trim().length > 0
    ) {
      const admin = formatAdministrativeLabel({
        district: area.district,
        municipality: area.municipality,
        ward: area.ward,
      });

      return {
        queryMode: "administrative_area",
        geographicResolution: admin.resolution,
        scopeLabel: admin.label,
        rpcBody: {
          p_query_mode: "administrative_area",
          p_district: area.district.trim(),
          p_municipality: area.municipality.trim(),
          p_ward: area.ward?.trim() || null,
          p_window_days: NEARBY_WINDOW_DAYS,
        },
      };
    }

    return {
      unavailableReason:
        "Separate consent for a 5 km precise-GPS nearby report lookup was not granted, and no administrative locality was provided.",
      resolution: "none",
    };
  }

  // manual_locality: NEVER use representative_point for a 5 km query.
  const admin = formatAdministrativeLabel({
    district: area.district,
    municipality: area.municipality,
    ward: area.ward,
  });

  return {
    queryMode: "administrative_area",
    geographicResolution: admin.resolution,
    scopeLabel: admin.label,
    rpcBody: {
      p_query_mode: "administrative_area",
      p_district: area.district.trim(),
      p_municipality: area.municipality.trim(),
      p_ward: area.ward?.trim() || null,
      p_window_days: NEARBY_WINDOW_DAYS,
    },
  };
}

function parseNearbyRpcPayload(rawPayload: unknown): RawNearbyOutbreakRow {
  const rowCandidate = Array.isArray(rawPayload)
    ? rawPayload[0] ?? {
        report_count: 0,
        has_demo_data: false,
        latest_reported_at: null,
      }
    : rawPayload;

  if (!isRecord(rowCandidate)) {
    throw new Error("RPC response row is not an object.");
  }

  const count = rowCandidate.report_count;
  if (
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < 0
  ) {
    throw new Error("RPC report_count must be a non-negative integer.");
  }

  const hasDemoData =
    rowCandidate.has_demo_data === undefined
      ? false
      : Boolean(rowCandidate.has_demo_data);

  if (
    rowCandidate.latest_reported_at !== null &&
    rowCandidate.latest_reported_at !== undefined &&
    typeof rowCandidate.latest_reported_at !== "string"
  ) {
    throw new Error("RPC latest_reported_at must be a string or null.");
  }

  return {
    report_count: count,
    has_demo_data: hasDemoData,
    latest_reported_at:
      typeof rowCandidate.latest_reported_at === "string" &&
      rowCandidate.latest_reported_at.trim().length > 0
        ? rowCandidate.latest_reported_at.trim()
        : null,
  };
}

function buildUnavailableEnvelope(params: {
  retrievedAt: string | null;
  geographicResolution: GeographicResolution;
  errorMessage: string;
}): ContextEnvelope<NearbyReportsContextData> {
  return {
    source: POSTGIS_NEARBY_REPORTS_SOURCE,
    retrieved_at: params.retrievedAt,
    valid_time: null,
    geographic_resolution: params.geographicResolution,
    status: "unavailable",
    data: null,
    error_message: params.errorMessage,
  };
}

export async function fetchNearbyOutbreaksContext(
  area: ConfirmedArea,
  options: NearbyReportsFetchOptions = {}
): Promise<ContextEnvelope<NearbyReportsContextData>> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (area.mode === "none") {
    return buildUnavailableEnvelope({
      retrievedAt: null,
      geographicResolution: "none",
      errorMessage:
        "No confirmed growing area provided; running in visual-only mode without localized nearby report claims.",
    });
  }

  const retrievedAt = now().toISOString();
  const resolvedScope = resolveNearbyQueryScope(area);

  if ("unavailableReason" in resolvedScope) {
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: resolvedScope.resolution,
      errorMessage: resolvedScope.unavailableReason,
    });
  }

  const supabaseConfig = getSupabaseServerConfig(options.env);
  if (!supabaseConfig || !supabaseConfig.serviceRoleKey) {
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: resolvedScope.geographicResolution,
      errorMessage:
        "Supabase server configuration (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY) is incomplete.",
    });
  }

  let rpcUrl: URL;
  try {
    rpcUrl = new URL("/rest/v1/rpc/get_nearby_outbreaks", supabaseConfig.url);
  } catch {
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: resolvedScope.geographicResolution,
      errorMessage: "Configured NEXT_PUBLIC_SUPABASE_URL is not a valid URL.",
    });
  }

  let response: Response;
  try {
    response = await fetchImpl(rpcUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        apikey: supabaseConfig.serviceRoleKey,
        Authorization: `Bearer ${supabaseConfig.serviceRoleKey}`,
      },
      body: JSON.stringify(resolvedScope.rpcBody),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: resolvedScope.geographicResolution,
      errorMessage: isTimeout
        ? "Nearby crop reports query timed out."
        : "Supabase nearby crop reports service could not be reached.",
    });
  }

  if (!response.ok) {
    const statusHint =
      response.status === 404
        ? "Supabase RPC get_nearby_outbreaks is not deployed yet (HTTP 404)."
        : `Supabase nearby reports RPC returned HTTP ${response.status}.`;
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: resolvedScope.geographicResolution,
      errorMessage: statusHint,
    });
  }

  let rawJson: unknown;
  try {
    rawJson = await response.json();
  } catch {
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: resolvedScope.geographicResolution,
      errorMessage: "Supabase nearby reports RPC returned invalid JSON.",
    });
  }

  let parsedRow: RawNearbyOutbreakRow;
  try {
    parsedRow = parseNearbyRpcPayload(rawJson);
  } catch {
    return buildUnavailableEnvelope({
      retrievedAt,
      geographicResolution: resolvedScope.geographicResolution,
      errorMessage:
        "Supabase nearby reports RPC payload did not match expected aggregate schema.",
    });
  }

  if (parsedRow.report_count === 0) {
    return {
      source: POSTGIS_NEARBY_REPORTS_SOURCE,
      retrieved_at: retrievedAt,
      valid_time: retrievedAt,
      geographic_resolution: resolvedScope.geographicResolution,
      status: "no_verified_report",
      data: {
        scope_type: resolvedScope.queryMode,
        scope_label: resolvedScope.scopeLabel,
        window_days: NEARBY_WINDOW_DAYS,
        report_count: 0,
        summary_note:
          "No verified consented crop issue reports were recorded in this scope over the past 14 days.",
      },
    };
  }

  const demoPrefix = parsedRow.has_demo_data ? "[DEMO DATA] " : "";
  const summaryNote = `${demoPrefix}${parsedRow.report_count} consented aggregate report(s) recorded over the past ${NEARBY_WINDOW_DAYS} days. Nearby reports are regional context, not proof of disease on this farm.`;

  return {
    source: POSTGIS_NEARBY_REPORTS_SOURCE,
    retrieved_at: retrievedAt,
    valid_time: parsedRow.latest_reported_at ?? retrievedAt,
    geographic_resolution: resolvedScope.geographicResolution,
    status: "available",
    is_demo_data: parsedRow.has_demo_data ? true : undefined,
    data: {
      scope_type: resolvedScope.queryMode,
      scope_label: resolvedScope.scopeLabel,
      window_days: NEARBY_WINDOW_DAYS,
      report_count: parsedRow.report_count,
      summary_note: summaryNote,
    },
  };
}
