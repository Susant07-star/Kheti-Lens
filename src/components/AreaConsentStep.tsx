"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  Compass,
  MapPin,
  Mic,
  Settings2,
  Sparkles,
} from "lucide-react";
import { t } from "@/data/i18n";
import {
  findNearestReferenceArea,
  NEPAL_DISTRICTS,
} from "@/data/nepal-locations";
import type { ConsentState, Language, UiConfirmedArea } from "@/types/ui";

interface AreaConsentStepProps {
  language: Language;
  confirmedArea: UiConfirmedArea | null;
  consent: ConsentState;
  backendHealthy: boolean | null;
  onConfirmArea: (area: UiConfirmedArea) => void;
  onConsentChange: (next: ConsentState) => void;
  onStartGuidedScan: () => void;
}

export function AreaConsentStep({
  language,
  confirmedArea,
  consent,
  backendHealthy,
  onConfirmArea,
  onConsentChange,
  onStartGuidedScan,
}: AreaConsentStepProps) {
  const copy = t(language);

  const [editingArea, setEditingArea] = useState(!confirmedArea);
  const [showExtraConsent, setShowExtraConsent] = useState(false);

  const [selectedDistrictIdx, setSelectedDistrictIdx] = useState(0);
  const [selectedMuniIdx, setSelectedMuniIdx] = useState(0);
  const [selectedWard, setSelectedWard] = useState(
    NEPAL_DISTRICTS[0].municipalities[0].wards[0]
  );

  const [gpsStatus, setGpsStatus] = useState<
    "IDLE" | "LOCATING" | "PENDING_CONFIRM" | "ERROR"
  >("IDLE");
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [pendingGps, setPendingGps] = useState<{
    lat: number;
    lng: number;
    nearestDistrictEn: string;
    nearestDistrictNe: string;
    nearestMuniEn: string;
    nearestMuniNe: string;
    elevationMeters: number;
    elevationSource: string;
  } | null>(null);

  const activeDistrict =
    NEPAL_DISTRICTS[selectedDistrictIdx] || NEPAL_DISTRICTS[0];
  const activeMuni =
    activeDistrict.municipalities[selectedMuniIdx] ||
    activeDistrict.municipalities[0];

  const handleDistrictChange = (idx: number) => {
    setSelectedDistrictIdx(idx);
    setSelectedMuniIdx(0);
    setSelectedWard(NEPAL_DISTRICTS[idx].municipalities[0].wards[0]);
  };

  const handleMuniChange = (idx: number) => {
    setSelectedMuniIdx(idx);
    setSelectedWard(activeDistrict.municipalities[idx].wards[0]);
  };

  const requestOneTimeGps = () => {
    setGpsError(null);
    if (typeof window !== "undefined" && !window.isSecureContext) {
      setGpsError(copy.gpsRequiresHttps);
      setGpsStatus("ERROR");
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsError(
        language === "ne"
          ? "GPS उपलब्ध छैन"
          : "GPS unavailable on this device"
      );
      setGpsStatus("ERROR");
      return;
    }

    setGpsStatus("LOCATING");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nearest = findNearestReferenceArea(
          pos.coords.latitude,
          pos.coords.longitude
        );
        setPendingGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          nearestDistrictEn: nearest.district.nameEn,
          nearestDistrictNe: nearest.district.nameNe,
          nearestMuniEn: nearest.municipality.nameEn,
          nearestMuniNe: nearest.municipality.nameNe,
          elevationMeters: nearest.municipality.elevationMeters,
          elevationSource: nearest.municipality.elevationSource,
        });
        setGpsStatus("PENDING_CONFIRM");
      },
      () => {
        setGpsError(
          language === "ne"
            ? "GPS अनुमति मिलेन — तल क्षेत्र छान्नुहोस्"
            : "GPS declined — choose area below"
        );
        setGpsStatus("ERROR");
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 }
    );
  };

  const confirmGpsArea = () => {
    if (!pendingGps) return;
    onConfirmArea({
      mode: "GPS_CONFIRMED",
      district: pendingGps.nearestDistrictEn,
      municipality: pendingGps.nearestMuniEn,
      ward: null,
      displayLabelEn: `${pendingGps.nearestMuniEn}, ${pendingGps.nearestDistrictEn}`,
      displayLabelNe: `${pendingGps.nearestMuniNe}, ${pendingGps.nearestDistrictNe}`,
      latitude: pendingGps.lat,
      longitude: pendingGps.lng,
      elevationMeters: pendingGps.elevationMeters,
      elevationSource: pendingGps.elevationSource,
      preciseGpsConsentedForQuery: consent.exactGpsForQueryConsented,
      confirmedAt: new Date().toISOString(),
    });
    setEditingArea(false);
  };

  const confirmManualArea = () => {
    onConfirmArea({
      mode: "MANUAL_AREA",
      district: activeDistrict.nameEn,
      municipality: activeMuni.nameEn,
      ward: selectedWard,
      displayLabelEn: `${activeMuni.nameEn} (${selectedWard}), ${activeDistrict.nameEn}`,
      displayLabelNe: `${activeMuni.nameNe} (${selectedWard}), ${activeDistrict.nameNe}`,
      latitude: activeMuni.repLat,
      longitude: activeMuni.repLng,
      elevationMeters: activeMuni.elevationMeters,
      elevationSource: activeMuni.elevationSource,
      preciseGpsConsentedForQuery: false,
      confirmedAt: new Date().toISOString(),
    });
    setEditingArea(false);
  };

  const chooseVisualOnly = () => {
    onConfirmArea({
      mode: "VISUAL_ONLY",
      district: null,
      municipality: null,
      ward: null,
      displayLabelEn: "Visual-Only Mode",
      displayLabelNe: "स्थान बिनाको जाँच",
      latitude: null,
      longitude: null,
      elevationMeters: null,
      elevationSource: null,
      preciseGpsConsentedForQuery: false,
      confirmedAt: new Date().toISOString(),
    });
    setEditingArea(false);
  };

  const canProceed = Boolean(
    confirmedArea && consent.liveMediaAndFinalAiConsented
  );

  return (
    <div className="space-y-4">
      {/* Compact Clean Hero */}
      <section className="rounded-3xl bg-gradient-to-br from-[#0F3D2E] to-[#1B634B] p-5 text-white shadow-md">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-100">
            <Sparkles className="h-3 w-3 text-amber-300" />
            {copy.pilotChip}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/20 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-100">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                backendHealthy === true
                  ? "bg-emerald-400"
                  : backendHealthy === false
                    ? "bg-amber-300"
                    : "bg-stone-300"
              }`}
            />
            {backendHealthy === true
              ? language === "ne"
                ? "मौसम API तयार"
                : "Weather API Ready"
              : backendHealthy === false
                ? language === "ne"
                  ? "अफलाइन मोड"
                  : "Offline Mode"
                : language === "ne"
                  ? "जाँच हुँदै..."
                  : "Checking..."}
          </span>
        </div>
        <h1 className="mt-3 text-xl font-black leading-snug sm:text-2xl">
          {copy.heroTitle}
        </h1>
        <p className="mt-1 text-xs text-emerald-100/85">{copy.heroSub}</p>
      </section>

      {/* Step 1: Location Card (Collapses cleanly once confirmed) */}
      <section className="rounded-3xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
        {confirmedArea && !editingArea ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-stone-400">
                  {language === "ne" ? "छानिएको क्षेत्र" : "Growing Area"}
                </div>
                <div className="truncate text-sm font-extrabold text-stone-900">
                  {language === "ne"
                    ? confirmedArea.displayLabelNe
                    : confirmedArea.displayLabelEn}
                </div>
                {confirmedArea.mode === "MANUAL_AREA" && (
                  <div className="text-[10px] text-stone-500">
                    {language === "ne"
                      ? "पालिकाको अनुमानित प्रतिनिधि बिन्दु (खेतको ठ्याक्कै GPS होइन)"
                      : "Approximate municipality representative point (not exact farm GPS)"}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setEditingArea(true)}
              className="shrink-0 rounded-xl border border-stone-200 px-3 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-50"
            >
              {language === "ne" ? "फेर्नुहोस्" : "Change"}
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[#0F3D2E]" />
                <h2 className="text-sm font-extrabold text-stone-900">
                  {language === "ne"
                    ? "खेती क्षेत्र छान्नुहोस्"
                    : "Where is your farm?"}
                </h2>
              </div>

              <button
                type="button"
                onClick={requestOneTimeGps}
                disabled={gpsStatus === "LOCATING"}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-50 px-3 text-xs font-bold text-[#0F3D2E] transition active:scale-95 hover:bg-emerald-100"
              >
                <Compass
                  className={`h-3.5 w-3.5 ${
                    gpsStatus === "LOCATING" ? "animate-spin" : ""
                  }`}
                />
                {gpsStatus === "LOCATING" ? copy.locating : copy.gpsBtn}
              </button>
            </div>

            {gpsStatus === "PENDING_CONFIRM" && pendingGps && (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-50 p-3 text-xs ring-1 ring-emerald-200">
                <div className="min-w-0">
                  <div className="truncate font-bold text-emerald-950">
                    {language === "ne"
                      ? `${pendingGps.nearestMuniNe}, ${pendingGps.nearestDistrictNe}`
                      : `${pendingGps.nearestMuniEn}, ${pendingGps.nearestDistrictEn}`}
                  </div>
                  <div className="font-mono text-[10px] text-emerald-700">
                    {pendingGps.lat.toFixed(3)}°N, {pendingGps.lng.toFixed(3)}°E
                  </div>
                </div>
                <button
                  type="button"
                  onClick={confirmGpsArea}
                  className="shrink-0 rounded-xl bg-[#0F3D2E] px-3 py-2 text-xs font-bold text-white"
                >
                  {language === "ne" ? "पक्का" : "Confirm"}
                </button>
              </div>
            )}

            {gpsError && (
              <p
                role="alert"
                className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
              >
                {gpsError}
              </p>
            )}

            {/* Clean 3-Dropdown Manual Picker */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="district-select"
                  className="mb-1 block text-[11px] font-bold text-stone-500"
                >
                  {copy.district}
                </label>
                <select
                  id="district-select"
                  value={selectedDistrictIdx}
                  onChange={(e) => handleDistrictChange(Number(e.target.value))}
                  className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm font-semibold text-stone-900 focus:border-[#0F3D2E] focus:bg-white focus:outline-none"
                >
                  {NEPAL_DISTRICTS.map((d, idx) => (
                    <option key={d.nameEn} value={idx}>
                      {language === "ne" ? d.nameNe : d.nameEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="municipality-select"
                  className="mb-1 block text-[11px] font-bold text-stone-500"
                >
                  {copy.municipality}
                </label>
                <select
                  id="municipality-select"
                  value={selectedMuniIdx}
                  onChange={(e) => handleMuniChange(Number(e.target.value))}
                  className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm font-semibold text-stone-900 focus:border-[#0F3D2E] focus:bg-white focus:outline-none"
                >
                  {activeDistrict.municipalities.map((m, idx) => (
                    <option key={m.nameEn} value={idx}>
                      {language === "ne" ? m.nameNe : m.nameEn}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="ward-select"
                  className="mb-1 block text-[11px] font-bold text-stone-500"
                >
                  {copy.ward}
                </label>
                <select
                  id="ward-select"
                  value={selectedWard}
                  onChange={(e) => setSelectedWard(e.target.value)}
                  className="h-11 w-full rounded-xl border border-stone-200 bg-stone-50 px-3 text-sm font-semibold text-stone-900 focus:border-[#0F3D2E] focus:bg-white focus:outline-none"
                >
                  {activeMuni.wards.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={chooseVisualOnly}
                className="text-xs font-semibold text-stone-500 underline-offset-2 hover:text-stone-800 hover:underline"
              >
                {copy.visualOnly}
              </button>

              <button
                type="button"
                onClick={confirmManualArea}
                className="inline-flex h-11 items-center justify-center rounded-xl bg-[#0F3D2E] px-5 text-xs font-extrabold text-white shadow-xs transition active:scale-98 hover:bg-[#175943]"
              >
                {copy.confirmArea}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Step 2: Clean Single-Row Consent + Collapsible Extra Options */}
      <section className="rounded-3xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-stone-900">
              {copy.consentShort}
            </div>
            <div className="text-[11px] text-stone-500">
              {language === "ne"
                ? "≤१ FPS क्यामेरा र आवाज AI जाँचका लागि मात्र"
                : "≤1 FPS camera frames & voice for live AI guidance"}
            </div>
          </div>
          <input
            type="checkbox"
            checked={consent.liveMediaAndFinalAiConsented}
            onChange={(e) =>
              onConsentChange({
                ...consent,
                liveMediaAndFinalAiConsented: e.target.checked,
              })
            }
            className="h-6 w-6 shrink-0 rounded-lg accent-[#0F3D2E]"
          />
        </label>

        {/* Collapsible Extra Privacy Toggles */}
        <button
          type="button"
          onClick={() => setShowExtraConsent((v) => !v)}
          className="mt-3 flex w-full items-center justify-between border-t border-stone-100 pt-2.5 text-xs font-semibold text-stone-500 hover:text-stone-800"
        >
          <span className="inline-flex items-center gap-1.5">
            <Settings2 className="h-3.5 w-3.5" />
            {copy.moreOptions}
          </span>
          <ChevronDown
            className={`h-4 w-4 transition-transform ${
              showExtraConsent ? "rotate-180" : ""
            }`}
          />
        </button>

        {showExtraConsent && (
          <div className="mt-2.5 space-y-2.5 rounded-2xl bg-stone-50 p-3 text-xs">
            {confirmedArea?.mode === "GPS_CONFIRMED" && (
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="font-medium text-stone-700">
                  {language === "ne"
                    ? "५ कि.मि. नजिकको रिपोर्ट खोज (GPS)"
                    : "5 km nearby check (GPS)"}
                </span>
                <input
                  type="checkbox"
                  checked={consent.exactGpsForQueryConsented}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    onConsentChange({
                      ...consent,
                      exactGpsForQueryConsented: checked,
                    });
                    onConfirmArea({
                      ...confirmedArea,
                      preciseGpsConsentedForQuery: checked,
                    });
                  }}
                  className="h-4 w-4 accent-[#0F3D2E]"
                />
              </label>
            )}

            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="font-medium text-stone-700">
                {language === "ne"
                  ? "फोनमै भिडियो सेभ गर्ने"
                  : "Save session video on device"}
              </span>
              <input
                type="checkbox"
                checked={consent.localSessionRecordingConsented}
                onChange={(e) =>
                  onConsentChange({
                    ...consent,
                    localSessionRecordingConsented: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-[#0F3D2E]"
              />
            </label>

            {consent.localSessionRecordingConsented && (
              <label className="ml-3 flex cursor-pointer items-center justify-between gap-2 text-[11px] text-stone-600">
                <span>
                  {language === "ne"
                    ? "आवाज पनि रेकर्ड गर्ने"
                    : "Include mic audio"}
                </span>
                <input
                  type="checkbox"
                  checked={consent.localRecordingIncludeAudio}
                  onChange={(e) =>
                    onConsentChange({
                      ...consent,
                      localRecordingIncludeAudio: e.target.checked,
                    })
                  }
                  className="h-3.5 w-3.5 accent-[#0F3D2E]"
                />
              </label>
            )}

            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="font-medium text-stone-700">
                {language === "ne"
                  ? "क्लाउड ब्याकअप अनुमति"
                  : "Allow cloud report backup"}
              </span>
              <input
                type="checkbox"
                checked={consent.cloudStorageUploadConsented}
                onChange={(e) =>
                  onConsentChange({
                    ...consent,
                    cloudStorageUploadConsented: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-[#0F3D2E]"
              />
            </label>
          </div>
        )}
      </section>

      {/* Primary Start Button */}
      <button
        type="button"
        disabled={!canProceed}
        onClick={onStartGuidedScan}
        className="flex h-14 w-full items-center justify-center gap-2.5 rounded-2xl bg-[#0F3D2E] text-base font-extrabold text-white shadow-lg shadow-[#0F3D2E]/20 transition active:scale-99 hover:bg-[#175943] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Mic className="h-5 w-5" />
        {copy.startScan}
      </button>
    </div>
  );
}
