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
import { rankAgricultureContacts } from "@/lib/agriculture-contact-utils";
import { evaluateWeatherRisks } from "@/lib/server/weather-risk-engine";
import type {
  AgricultureContactsContextData,
  ContextEnvelope,
  NearbyReportsContextData,
  SeasonalAlertsContextData,
  WeatherContextData,
} from "@/types/context";
import type { Language, UiConfirmedArea } from "@/types/ui";

interface LocalContextPanelProps {
  language: Language;
  area: UiConfirmedArea;
  cropName: string;
  weatherEnvelope: ContextEnvelope<WeatherContextData> | null;
  weatherLoading: boolean;
  nearbyReportsEnvelope: ContextEnvelope<NearbyReportsContextData> | null;
  nearbyReportsLoading: boolean;
  agricultureContactsEnvelope: ContextEnvelope<AgricultureContactsContextData> | null;
  agricultureContactsLoading: boolean;
  seasonalAlertsEnvelope: ContextEnvelope<SeasonalAlertsContextData> | null;
  seasonalAlertsLoading: boolean;
  onRefreshAgricultureContacts: () => void;
  onRefreshWeather: () => void;
  onRefreshSeasonalAlerts: () => void;
}

export function LocalContextPanel({
  language,
  area,
  cropName,
  weatherEnvelope,
  weatherLoading,
  nearbyReportsEnvelope,
  nearbyReportsLoading,
  agricultureContactsEnvelope,
  agricultureContactsLoading,
  onRefreshAgricultureContacts,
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

  const futureWatches =
    weather && area.mode !== "VISUAL_ONLY"
      ? evaluateWeatherRisks(weather, {
        cropName,
          areaLabel:
            area.displayLabelEn ||
            [area.municipality, area.district].filter(Boolean).join(", "),
        })
      : [];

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

  const rankedAgricultureContacts = rankAgricultureContacts(
    area,
    agricultureContactsEnvelope?.data?.contacts ?? []
  );
  const isDemoPartnerDirectory =
    agricultureContactsEnvelope?.data?.listing_mode === "demo_partner_directory";
  const agricultureContactListingsFound = rankedAgricultureContacts.length > 0;
  const agricultureContactsStatusLabel = agricultureContactsLoading
    ? language === "ne"
      ? "खोज्दैछ"
      : "Searching"
    : agricultureContactsEnvelope?.status === "available"
      ? isDemoPartnerDirectory
        ? "Demo partner"
        : language === "ne"
        ? "प्रमाणित सम्पर्क"
        : "Verified contact"
      : agricultureContactsEnvelope?.status === "no_verified_contact"
        ? isDemoPartnerDirectory
          ? "No demo partner configured"
          : agricultureContactListingsFound
          ? language === "ne"
            ? "नम्बर प्रमाणित छैन"
            : "Number not verified"
          : language === "ne"
            ? "कार्यालय भेटिएन"
            : "Office not found"
        : agricultureContactsEnvelope?.status === "stale"
          ? language === "ne"
            ? "पुरानो जानकारी"
            : "Stale"
          : language === "ne"
            ? "उपलब्ध छैन"
            : "Unavailable";

  const agricultureContactsRateLimited =
    agricultureContactsEnvelope?.error_message?.includes("HTTP 429") ?? false;
  const agricultureContactsAuthFailed =
    agricultureContactsEnvelope?.error_message?.includes("HTTP 401") ?? false;
  const agricultureContactsNoVerifiedNumber =
    agricultureContactsEnvelope?.status === "no_verified_contact";
  const agricultureContactsMessage = isDemoPartnerDirectory &&
    agricultureContactsEnvelope?.status === "no_verified_contact"
    ? "No demo partner is configured for this area. Add one in Admin review with its map pin."
    : agricultureContactsLoading
    ? language === "ne"
      ? "आधिकारिक स्थानीय कृषि सम्पर्क खोज्दैछ..."
      : "Searching official local agriculture contacts..."
    : rankedAgricultureContacts.length > 0
      ? area.mode === "GPS_CONFIRMED"
        ? language === "ne"
          ? "पुष्टि गरिएको GPS बाट सीधा दूरीका आधारमा क्रमबद्ध। सडक दूरी होइन।"
          : "Ordered by straight-line distance from confirmed GPS, not road distance."
        : language === "ne"
          ? "पहिले पालिका र त्यसपछि जिल्ला सेवा क्षेत्रका सम्पर्क देखाइएका छन्।"
          : "Municipality-serving listings are shown before district listings."
      : agricultureContactsRateLimited
        ? language === "ne"
          ? "सम्पर्क खोज सेवा अहिले सीमित छ। पछि फेरि प्रयास गर्नुहोस् वा पालिकाको कृषि शाखामा नजिकको प्राविधिकबारे सोध्नुहोस्।"
          : "Contact search is rate-limited. Try again later; meanwhile, ask your municipal Agriculture Section for the nearest adviser."
        : agricultureContactsAuthFailed
          ? language === "ne"
            ? "Tavily API key स्वीकार भएन। .env मा सक्रिय TAVILY_API_KEY राखेर Next.js पुनः सुरु गर्नुहोस्।"
            : "Tavily rejected the API key. Set an active TAVILY_API_KEY in .env, then restart Next.js."
          : agricultureContactsNoVerifiedNumber
            ? agricultureContactListingsFound
              ? language === "ne"
                ? "कार्यालय भेटियो, तर यसको सार्वजनिक फोन पुष्टि गर्न सकिएन। फेरि खोज्नुहोस् वा नजिकको कृषि शाखामा सोध्नुहोस्।"
                : "An office listing was found, but its public phone could not be verified. Retry the search or ask your municipal Agriculture Section."
              : language === "ne"
                ? "यस स्थानका लागि आधिकारिक कृषि कार्यालय भेटिएन। फेरि खोज्नुहोस् वा नजिकको कृषि शाखामा सोध्नुहोस्।"
                : "No matching official agriculture office was found for this area. Retry the search or ask your municipal Agriculture Section."
            : (agricultureContactsEnvelope?.error_message ??
              (language === "ne"
                ? "स्थान पुष्टि भएपछि नजिकका कृषि सम्पर्क देखिनेछन्।"
                : "Confirm an area to look up local agriculture contacts."));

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
                  {language === "ne" ? "आगामी मौसम चेतावनी" : "Seasonal Alerts"}
                </span>
                <span className="font-mono text-[9px] text-stone-400">
                  {weatherLoading
                    ? language === "ne" ? "लोड हुँदैछ" : "Loading"
                    : weatherEnvelope?.status === "available"
                      ? futureWatches.length > 0
                        ? language === "ne" ? "चेतावनी" : "Alerts"
                        : language === "ne" ? "चेतावनी छैन" : "No seasonal alerts"
                      : language === "ne" ? "उपलब्ध छैन" : "Unavailable"}
                </span>
              </div>
              {weatherLoading ? (
                <p className="mt-1 text-[11px] text-stone-500">
                  {language === "ne"
                    ? "आगामी मौसम अनुमान खोजिँदैछ..."
                    : "Checking future weather forecasts..."}
                </p>
              ) : weatherEnvelope?.status === "available" ? (
                futureWatches.length > 0 ? (
                  <ul className="mt-1.5 space-y-1.5">
                    {futureWatches.slice(0, 5).map((watch) => (
                      <li
                        key={watch.dedupeKey}
                        className="border-l-2 border-amber-400 pl-2"
                      >
                        <p className="text-[11px] font-bold text-stone-800">
                          {watch.title}
                        </p>
                        <p className="text-[10px] text-stone-500">
                          {new Date(watch.forecastTime).toLocaleDateString(
                            language === "ne" ? "ne-NP" : "en-US",
                            { month: "short", day: "numeric" }
                          )}
                          {" · "}
                          {watch.description}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[11px] text-stone-500">
                    {language === "ne"
                      ? "आगामी दिनका लागि भारी वर्षा, आँधी वा कीरा कार्यकलाप चेतावनी भेटिएन।"
                      : "No heavy rain, storm, or insect activity watch for the forecast days."}
                  </p>
                )
              ) : (
                <p className="mt-1 text-[11px] text-stone-500">
                  {language === "ne"
                    ? "आगामी मौसम चेतावनी उपलब्ध छैन।"
                    : "Future weather alerts unavailable."}
                </p>
              )}
              {weatherEnvelope && (
                <p className="mt-1 text-[9px] text-stone-400">
                  {weatherEnvelope.source} · {weatherEnvelope.geographic_resolution}
                  {weatherEnvelope.retrieved_at
                    ? ` · ${new Date(weatherEnvelope.retrieved_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                    : ""}
                </p>
              )}
              {weatherEnvelope?.status === "unavailable" && (
                <button
                  type="button"
                  onClick={onRefreshWeather}
                  className="mt-2 text-[10px] font-semibold text-emerald-800 underline underline-offset-2"
                >
                  {language === "ne" ? "फेरि प्रयास" : "Try again"}
                </button>
              )}
            </div>
          </div>

          <section className="rounded-xl bg-white p-2.5 ring-1 ring-stone-200/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-stone-800">
                {isDemoPartnerDirectory
                  ? "Kheti Lens demo partner directory"
                  : language === "ne"
                  ? "नजिकका JTA / कृषि ज्ञान केन्द्र"
                  : "Nearby JTA / Krishi Gyan Kendra"}
              </span>
              <span
                className={`font-mono text-[9px] ${
                  agricultureContactsEnvelope?.status === "available"
                    ? "text-emerald-700"
                    : "text-stone-400"
                }`}
              >
                {agricultureContactsStatusLabel}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-stone-500">
              {agricultureContactsMessage}
            </p>
            {agricultureContactsEnvelope && (
              <p className="mt-1 text-[9px] text-stone-400">
                {isDemoPartnerDirectory
                  ? "Kheti Lens demo directory"
                  : agricultureContactsEnvelope.source.startsWith("Tavily Search")
                  ? "Tavily Search"
                  : agricultureContactsEnvelope.source} ·{" "}
                {agricultureContactsEnvelope.geographic_resolution}
                {agricultureContactsEnvelope.retrieved_at
                  ? ` · ${new Date(agricultureContactsEnvelope.retrieved_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}`
                  : ""}
              </p>
            )}
            {rankedAgricultureContacts.length > 0 && (
              <ul className="mt-2 space-y-2">
                {rankedAgricultureContacts.map(
                  ({ contact, distanceKm, isClosestListed }) => (
                    <li
                      key={`${contact.organization_name}:${contact.office_location?.maps_url ?? "no-map"}`}
                      className="rounded-lg border border-stone-100 bg-stone-50 p-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-stone-800">
                            {contact.organization_name}
                          </div>
                          {contact.is_demo_listing && (
                            <div className="mt-1 inline-flex rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-900">
                              DEMO · not an official public office
                            </div>
                          )}
                          {(contact.role ||
                            contact.person_or_office_name !==
                              contact.organization_name) && (
                            <div className="mt-0.5 text-[10px] text-stone-600">
                              {contact.role ?? contact.person_or_office_name}
                            </div>
                          )}
                          {contact.service_area && (
                            <div className="mt-0.5 text-[10px] text-stone-500">
                              {contact.service_area}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          {isClosestListed && (
                            <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-800">
                              {language === "ne"
                                ? "नजिकको सूची"
                                : "Closest listed"}
                            </span>
                          )}
                          {distanceKm !== null && (
                            <span className="text-[9px] text-stone-500">
                              {language === "ne"
                                ? `करिब ${distanceKm.toFixed(1)} किमि सीधा`
                                : `~${distanceKm.toFixed(1)} km straight-line`}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-1.5 text-[10px]">
                        {contact.phone_e164 ? (
                          <a
                            href={`tel:${contact.phone_e164}`}
                            className="font-semibold text-emerald-800 underline underline-offset-2"
                          >
                            {contact.phone_display}
                          </a>
                        ) : contact.phone_display ? (
                          <span className="text-stone-600">
                            {contact.phone_display} ·{" "}
                            {contact.is_demo_listing
                              ? "Demo number · display only"
                              : language === "ne"
                              ? "नम्बर प्रमाणित छैन"
                              : "Number not verified"}
                          </span>
                        ) : (
                          <span className="text-stone-500">
                            {language === "ne"
                              ? "सार्वजनिक फोन नम्बर छैन"
                              : "No public phone listed"}
                          </span>
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]">
                        {contact.is_demo_listing ? (
                          contact.website_url && <a href={contact.website_url} target="_blank" rel="noopener noreferrer" className="font-medium text-emerald-800 underline underline-offset-2">Website</a>
                        ) : contact.source_url && <a
                          href={contact.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-emerald-800 underline underline-offset-2"
                        >
                          {language === "ne" ? "आधिकारिक स्रोत" : "Official source"}
                        </a>}
                        {contact.office_location?.maps_url && (
                          <a
                            href={contact.office_location.maps_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-stone-600 underline underline-offset-2"
                          >
                            {language === "ne" ? "नक्सा" : "Map"}
                          </a>
                        )}
                      </div>
                    </li>
                  )
                )}
              </ul>
            )}
            {(agricultureContactsEnvelope?.status === "unavailable" ||
              agricultureContactsEnvelope?.status === "no_verified_contact") &&
              !agricultureContactsRateLimited && (
                <button
                  type="button"
                  onClick={onRefreshAgricultureContacts}
                  disabled={agricultureContactsLoading}
                  className="mt-2 text-[10px] font-semibold text-emerald-800 underline underline-offset-2 disabled:opacity-50"
                >
                  {language === "ne" ? "फेरि प्रयास गर्नुहोस्" : "Try again"}
                </button>
              )}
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
