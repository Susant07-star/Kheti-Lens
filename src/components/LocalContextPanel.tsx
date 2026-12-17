"use client";

import { useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  CloudRain,
  CloudSun,
  Droplets,
  MapPin,
  RefreshCw,
} from "lucide-react";
import type {
  ContextEnvelope,
  NearbyReportsContextData,
  WeatherContextData,
} from "@/types/context";
import type { Language, UiConfirmedArea } from "@/types/ui";

interface LocalContextPanelProps {
  language: Language;
  area: UiConfirmedArea;
  weatherEnvelope: ContextEnvelope<WeatherContextData> | null;
  weatherLoading: boolean;
  nearbyReportsEnvelope: ContextEnvelope<NearbyReportsContextData> | null;
  nearbyReportsLoading: boolean;
  onRefreshWeather: () => void;
}

export function LocalContextPanel({
  language,
  area,
  weatherEnvelope,
  weatherLoading,
  nearbyReportsEnvelope,
  nearbyReportsLoading,
  onRefreshWeather,
}: LocalContextPanelProps) {
  const [expanded, setExpanded] = useState(false);

  const weather =
    weatherEnvelope?.status === "available" ? weatherEnvelope.data : null;

  const shortArea =
    area.mode === "VISUAL_ONLY"
      ? language === "ne"
        ? "स्थान बिना"
        : "Visual Only"
      : area.municipality?.replace(
          / Municipality| Metropolitan City| Sub-Metropolitan City/i,
          ""
        ) ||
        area.district ||
        "Area";

  const tempDisplay =
    weather?.current.temperature_c !== null &&
    weather?.current.temperature_c !== undefined
      ? `${Math.round(weather.current.temperature_c)}°C`
      : null;

  const humidityDisplay =
    weather?.current.relative_humidity_pct !== null &&
    weather?.current.relative_humidity_pct !== undefined
      ? `${Math.round(weather.current.relative_humidity_pct)}%`
      : null;

  const nearbyReportsStatusLabel = nearbyReportsLoading
    ? language === "ne"
      ? "लोड हुँदैछ"
      : "Loading"
    : nearbyReportsEnvelope?.status === "available"
      ? nearbyReportsEnvelope.is_demo_data
        ? language === "ne"
          ? "डेमो"
          : "Demo"
        : language === "ne"
          ? "उपलब्ध"
          : "Available"
      : nearbyReportsEnvelope?.status === "no_verified_report"
        ? language === "ne"
          ? "रिपोर्ट छैन"
          : "No reports"
        : nearbyReportsEnvelope?.status === "stale"
          ? language === "ne"
            ? "पुरानो"
            : "Stale"
          : language === "ne"
            ? "उपलब्ध छैन"
            : "Unavailable";

  const nearbyReportsMessage = nearbyReportsLoading
    ? language === "ne"
      ? "नजिकका रिपोर्ट खोज्दैछ..."
      : "Checking nearby reports..."
    : nearbyReportsEnvelope?.data?.summary_note ??
      nearbyReportsEnvelope?.error_message ??
      (language === "ne"
        ? "रिपोर्टको जानकारी उपलब्ध छैन।"
        : "Nearby report information is unavailable.");

  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
      {/* Compact Single-Line Context Strip */}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition hover:bg-stone-50"
      >
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 truncate font-bold text-[#0F3D2E]">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
            {shortArea}
          </span>

          {area.mode !== "VISUAL_ONLY" && (
            <>
              <span className="text-stone-300">•</span>
              {weatherLoading && !weather ? (
                <span className="text-stone-500">
                  {language === "ne"
                    ? "मौसम लोड हुँदै..."
                    : "Loading weather..."}
                </span>
              ) : weather && tempDisplay ? (
                <span className="inline-flex items-center gap-2 font-semibold text-stone-700">
                  <span className="inline-flex items-center gap-1">
                    <CloudSun className="h-3.5 w-3.5 text-amber-600" />
                    {tempDisplay}
                  </span>
                  {humidityDisplay && (
                    <span className="inline-flex items-center gap-0.5 text-sky-700">
                      <Droplets className="h-3 w-3" />
                      {humidityDisplay}
                    </span>
                  )}
                </span>
              ) : (
                <span className="text-stone-400">
                  {language === "ne" ? "मौसम उपलब्ध छैन" : "Weather N/A"}
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {weatherEnvelope?.status === "available" && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
              Open-Meteo
            </span>
          )}
          {weatherEnvelope?.status === "unavailable" &&
            area.mode !== "VISUAL_ONLY" && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                {language === "ne" ? "उपलब्ध छैन" : "Unavailable"}
              </span>
            )}
          <ChevronDown
            className={`h-4 w-4 text-stone-400 transition-transform ${
              expanded ? "rotate-180" : ""
            }`}
          />
        </div>
      </button>

      {/* Expandable Details Drawer */}
      {expanded && (
        <div className="space-y-3 border-t border-stone-100 bg-stone-50/70 p-3.5 text-xs">
          {/* Open-Meteo 14-Day Forecast (Wired to /api/research/weather) */}
          {area.mode === "VISUAL_ONLY" ? (
            <div className="rounded-xl bg-white p-3 text-[11px] text-stone-600 ring-1 ring-stone-200/70">
              {language === "ne"
                ? "स्थान पुष्टि नभएकोले स्थानीय मौसम र क्षेत्रीय सन्दर्भ देखाइएको छैन।"
                : "No area confirmed — local weather and regional context are omitted in Visual-Only mode."}
            </div>
          ) : weather ? (
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-stone-500">
                <span className="font-bold text-stone-700">
                  {language === "ne"
                    ? "Open-Meteo १४-दिने अनुमान"
                    : "Open-Meteo 14-Day Area Estimate"}
                </span>
                <span className="font-mono text-[10px]">
                  {area.elevationMeters ? `~${area.elevationMeters}m ASL · ` : ""}
                  {weatherEnvelope?.geographic_resolution}
                </span>
              </div>

              {weather.current.precipitation_mm !== null &&
                weather.current.precipitation_mm > 0 && (
                  <div className="mb-2 inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-900">
                    <CloudRain className="h-3.5 w-3.5" />
                    {language === "ne" ? "हाल वर्षा:" : "Current rain:"}{" "}
                    {weather.current.precipitation_mm} mm
                  </div>
                )}

              <div className="grid grid-cols-7 gap-1 rounded-xl bg-white p-2 text-center ring-1 ring-stone-200/70">
                {weather.daily_forecast.slice(0, 14).map((d) => (
                  <div key={d.date}>
                    <div className="text-[9px] text-stone-400">
                      {d.date.slice(8)}
                    </div>
                    <div className="text-[11px] font-bold text-stone-800">
                      {d.temp_max_c !== null ? `${Math.round(d.temp_max_c)}°` : "–"}
                    </div>
                    <div className="text-[9px] text-sky-700">
                      {d.precipitation_sum_mm !== null &&
                      d.precipitation_sum_mm > 0
                        ? `${Math.round(d.precipitation_sum_mm)}m`
                        : "-"}
                    </div>
                  </div>
                ))}
              </div>

              <p className="mt-1.5 text-[10px] leading-relaxed text-stone-500">
                {weatherEnvelope?.source}
                {weatherEnvelope?.retrieved_at
                  ? ` · ${new Date(weatherEnvelope.retrieved_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}`
                  : ""}
              </p>
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-[11px] text-amber-900 ring-1 ring-amber-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div>
                <div className="font-bold">
                  {language === "ne"
                    ? "मौसम जानकारी उपलब्ध भएन"
                    : "Weather estimate unavailable"}
                </div>
                {weatherEnvelope?.error_message && (
                  <p className="mt-0.5 text-[10px] opacity-85">
                    {weatherEnvelope.error_message}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl bg-white p-2.5 ring-1 ring-stone-200/70">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-stone-800">
                  {language === "ne" ? "नजिकका रिपोर्ट" : "Nearby Reports"}
                </span>
                <span
                  className={`font-mono text-[9px] ${
                    nearbyReportsEnvelope?.is_demo_data
                      ? "text-amber-700"
                      : "text-stone-400"
                  }`}
                >
                  {nearbyReportsStatusLabel}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-stone-500">
                {nearbyReportsMessage}
              </p>
              {nearbyReportsEnvelope?.data?.scope_label && (
                <p className="mt-1 text-[10px] text-stone-500">
                  {nearbyReportsEnvelope.data.scope_label}
                </p>
              )}
              {nearbyReportsEnvelope && (
                <p className="mt-1 text-[10px] text-stone-400">
                  {nearbyReportsEnvelope.source} ·{" "}
                  {nearbyReportsEnvelope.geographic_resolution}
                  {nearbyReportsEnvelope.retrieved_at
                    ? ` · ${new Date(nearbyReportsEnvelope.retrieved_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`
                    : ""}
                </p>
              )}
            </div>

            <div className="rounded-xl bg-white p-2.5 ring-1 ring-stone-200/70">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-stone-800">
                  {language === "ne" ? "सार्वजनिक बाली सूचना" : "Seasonal Alerts"}
                </span>
                <span className="font-mono text-[9px] text-stone-400">
                  unavailable
                </span>
              </div>
              <p className="mt-1 text-[11px] text-stone-500">
                {language === "ne"
                  ? "सार्वजनिक बाली सूचना सेवा अझै जोडिएको छैन।"
                  : "Public seasonal alerts endpoint not connected yet."}
              </p>
            </div>
          </div>

          <section className="rounded-xl bg-white p-2.5 ring-1 ring-stone-200/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-stone-800">
                {language === "ne"
                  ? "नजिकका JTA / कृषि ज्ञान केन्द्र"
                  : "Nearby JTA / Krishi Gyan Kendra"}
              </span>
              <span className="font-mono text-[9px] text-stone-400">
                no_verified_contact
              </span>
            </div>
            <p className="mt-1 text-[11px] text-stone-500">
              {language === "ne"
                ? "प्रमाणित सम्पर्क सेवा जोडिएपछि यहाँ स्थानीय कृषि ज्ञान केन्द्र र JTA देखिनेछ। शंका भएमा आफ्नो पालिकाको कृषि शाखामा सम्पर्क गर्नुहोस्।"
                : "Verified local Krishi Gyan Kendra / JTA directory will appear here once connected. Contact your Municipal Agriculture Office (Krishi Shakha) if unsure."}
            </p>
          </section>

          {/* Refresh Control */}
          <div className="flex items-center justify-end pt-1 text-[11px]">
            <button
              type="button"
              onClick={onRefreshWeather}
              disabled={weatherLoading || area.mode === "VISUAL_ONLY"}
              className="inline-flex items-center gap-1 font-bold text-[#0F3D2E] disabled:opacity-40"
            >
              <RefreshCw
                className={`h-3 w-3 ${weatherLoading ? "animate-spin" : ""}`}
              />
              {language === "ne" ? "मौसम ताजा पार्नुहोस्" : "Refresh Weather"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
