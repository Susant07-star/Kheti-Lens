export type GeographicResolution =
  | "precise_gps_5km"
  | "ward"
  | "municipality"
  | "district"
  | "area_model_grid"
  | "none";

export interface PreciseGpsArea {
  mode: "precise_gps";
  coordinates: {
    latitude: number;
    longitude: number;
  };
  district?: string;
  municipality?: string;
  ward?: string;
  confirmed_at: string;
  consent_for_nearby_5km_query: boolean;
}

export interface ApproximateRepresentativePoint {
  latitude: number;
  longitude: number;
  source: string;
  is_approximate: true;
}

export interface ManualLocalityArea {
  mode: "manual_locality";
  district: string;
  municipality: string;
  ward?: string;
  locality_label?: string;
  representative_point?: ApproximateRepresentativePoint;
  elevation_m?: {
    value: number;
    source: string;
  };
  confirmed_at: string;
}

export interface UnspecifiedArea {
  mode: "none";
}

export type ConfirmedArea =
  | PreciseGpsArea
  | ManualLocalityArea
  | UnspecifiedArea;

export type ContextSourceStatus =
  | "loading"
  | "available"
  | "stale"
  | "unavailable"
  | "no_verified_report"
  | "no_verified_contact";

export interface ContextEnvelope<TData> {
  source: string;
  retrieved_at: string | null;
  valid_time: string | null;
  geographic_resolution: GeographicResolution;
  status: ContextSourceStatus;
  data: TData | null;
  error_message?: string;
  is_demo_data?: boolean;
}

export interface DailyWeatherForecastItem {
  date: string;
  temp_max_c: number | null;
  temp_min_c: number | null;
  precipitation_sum_mm: number | null;
  wind_speed_max_kmh: number | null;
}

export interface HourlyWeatherForecastItem {
  time: string;
  relative_humidity_pct: number | null;
}

export interface WeatherContextData {
  current: {
    temperature_c: number | null;
    relative_humidity_pct: number | null;
    precipitation_mm: number | null;
    observed_at: string;
  };
  daily_forecast: DailyWeatherForecastItem[];
  hourly_forecast: HourlyWeatherForecastItem[] | null;
}

export interface NearbyReportsContextData {
  scope_type: "consented_5km_radius" | "administrative_area";
  scope_label: string;
  window_days: number;
  report_count: number;
  summary_note?: string;
}

export interface SeasonalAlertItem {
  title: string;
  summary: string;
  citation_url: string;
  citation_title: string;
  published_or_retrieved_at: string;
  crop_scope: string;
  geographic_scope: string;
  grounding_status: "grounded" | "unverified";
}

export interface SeasonalAlertsContextData {
  model_used: string;
  alerts: SeasonalAlertItem[];
}

export interface VerifiedOfficeLocation {
  latitude: number;
  longitude: number;
  location_source: string;
  address_label?: string;
  maps_url: string;
}

export interface AgricultureContactItem {
  organization_name: string;
  person_or_office_name: string;
  role?: string;
  service_area: string | null;
  phone_display: string | null;
  phone_e164: string | null;
  source_url: string | null;
  source_title: string;
  retrieved_at: string;
  verification_status: "verified" | "unverified";
  is_demo_listing?: boolean;
  website_url?: string | null;
  office_location?: VerifiedOfficeLocation;
}

export interface AgricultureContactsContextData {
  research_provider: string;
  listing_mode?: "official_search" | "demo_partner_directory";
  contacts: AgricultureContactItem[];
  generic_referral_note: string;
}

export interface SoilResearchSource {
  title: string;
  url: string;
  content: string;
}

export interface SoilResearchResult {
  location: string;
  query: string;
  answer: string | null;
  sources: SoilResearchSource[];
  retrieved_at: string;
}

export interface LocalContextBundle {
  weather: ContextEnvelope<WeatherContextData>;
  nearby_reports: ContextEnvelope<NearbyReportsContextData>;
  seasonal_alerts: ContextEnvelope<SeasonalAlertsContextData>;
  agriculture_contacts: ContextEnvelope<AgricultureContactsContextData>;
}

export type WeatherAlertSeverity = "LOW" | "MEDIUM" | "HIGH";

export interface WeatherAlertItem {
  id: string;
  title: string;
  description: string;
  severity: WeatherAlertSeverity;
  affected_area: string;
  crop_name: string;
  forecast_time: string;
  expires_at: string;
  precautions: string[];
  source: string;
  retrieved_at: string;
  read_at: string | null;
  is_demo_data: boolean;
}
