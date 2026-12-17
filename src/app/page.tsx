"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AreaConsentStep } from "@/components/AreaConsentStep";
import { GuidedScanStep } from "@/components/GuidedScanStep";
import { LocalContextPanel } from "@/components/LocalContextPanel";
import { OfflineQueueModal } from "@/components/OfflineQueueModal";
import { StepStepper } from "@/components/StepStepper";
import { TopBar } from "@/components/TopBar";
import { TriageResultView } from "@/components/TriageResultView";
import { VoiceQaLedgerStep } from "@/components/VoiceQaLedgerStep";
import { t } from "@/data/i18n";
import {
  deleteOfflineCase,
  listOfflineCases,
  markOfflineCaseSubmitted,
  saveOfflineCase,
} from "@/lib/offline-store";
import { toContactSearchArea } from "@/lib/agriculture-contact-utils";
import type {
  AgricultureContactsContextData,
  ContextEnvelope,
  NearbyReportsContextData,
  WeatherContextData,
} from "@/types/context";
import {
  toBackendConfirmedArea,
  type CapturedEvidenceFrame,
  type ConsentState,
  type EvidenceLedgerEntry,
  type Language,
  type OfflinePendingCase,
  type TranscriptTurn,
  type UiConfirmedArea,
  type WorkflowStage,
} from "@/types/ui";

const DEFAULT_CONSENT: ConsentState = {
  liveMediaAndFinalAiConsented: false,
  exactGpsForQueryConsented: false,
  localSessionRecordingConsented: false,
  localRecordingIncludeAudio: false,
  cloudStorageUploadConsented: false,
};

export default function KhetiLensApp() {
  const [language, setLanguage] = useState<Language>("en");
  const [stage, setStage] = useState<WorkflowStage>("AREA");
  const [isOnline, setIsOnline] = useState(true);
  const [backendHealthy, setBackendHealthy] = useState<boolean | null>(null);

  const [confirmedArea, setConfirmedArea] = useState<UiConfirmedArea | null>(
    null
  );
  const [consent, setConsent] = useState<ConsentState>(DEFAULT_CONSENT);
  const [weatherEnvelope, setWeatherEnvelope] =
    useState<ContextEnvelope<WeatherContextData> | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [nearbyReportsEnvelope, setNearbyReportsEnvelope] =
    useState<ContextEnvelope<NearbyReportsContextData> | null>(null);
  const [nearbyReportsLoading, setNearbyReportsLoading] = useState(false);
  const [agricultureContactsEnvelope, setAgricultureContactsEnvelope] =
    useState<ContextEnvelope<AgricultureContactsContextData> | null>(null);
  const [agricultureContactsLoading, setAgricultureContactsLoading] =
    useState(false);
  const agricultureContactsRequestId = useRef(0);

  const [lowBandwidth, setLowBandwidth] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [evidenceFrames, setEvidenceFrames] = useState<CapturedEvidenceFrame[]>(
    []
  );
  const [ledger, setLedger] = useState<EvidenceLedgerEntry[]>([]);
  const [transcript, setTranscript] = useState<TranscriptTurn[]>([]);
  const [farmerNotes, setFarmerNotes] = useState("");

  const [isSubmittingTriage, setIsSubmittingTriage] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);
  const [resultVisited, setResultVisited] = useState(false);

  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [pendingOfflineCases, setPendingOfflineCases] = useState<
    OfflinePendingCase[]
  >([]);

  const copy = t(language);

  useEffect(() => {
    void listOfflineCases().then(setPendingOfflineCases);

    fetch("/api/health")
      .then((res) => setBackendHealthy(res.ok))
      .catch(() => setBackendHealthy(false));

    if (typeof window !== "undefined") {
      setIsOnline(navigator.onLine);
      const onOnline = () => setIsOnline(true);
      const onOffline = () => setIsOnline(false);
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      return () => {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
      };
    }
  }, []);

  const appendLedger = useCallback(
    (entry: Omit<EvidenceLedgerEntry, "id" | "timestamp">) => {
      setLedger((prev) => [
        {
          ...entry,
          id: `led-${Date.now().toString(36)}-${Math.random()
            .toString(36)
            .slice(2, 6)}`,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ]);
    },
    []
  );

  const fetchWeatherForArea = useCallback(
    async (areaToQuery: UiConfirmedArea) => {
      setWeatherLoading(true);
      try {
        const res = await fetch("/api/research/weather", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            area: toBackendConfirmedArea(areaToQuery),
          }),
        });
        if (!res.ok) {
          throw new Error(`Weather API HTTP ${res.status}`);
        }
        const envelope = (await res.json()) as ContextEnvelope<WeatherContextData>;
        setWeatherEnvelope(envelope);
        appendLedger({
          type: "LOCAL_CONTEXT",
          label: `Weather (${envelope.status} · ${envelope.geographic_resolution})`,
          content:
            envelope.status === "available" && envelope.data
              ? `${envelope.data.current.temperature_c ?? "?"}°C, ${envelope.data.current.relative_humidity_pct ?? "?"}% RH`
              : envelope.error_message || "Unavailable",
          source: envelope.source,
        });
      } catch (err) {
        setWeatherEnvelope({
          source: "Open-Meteo Forecast API",
          retrieved_at: new Date().toISOString(),
          valid_time: null,
          geographic_resolution: "none",
          status: "unavailable",
          data: null,
          error_message:
            err instanceof Error
              ? err.message
              : "Could not fetch weather context.",
        });
      } finally {
        setWeatherLoading(false);
      }
    },
    [appendLedger]
  );

  const fetchNearbyReportsForArea = useCallback(
    async (areaToQuery: UiConfirmedArea) => {
      setNearbyReportsLoading(true);
      setNearbyReportsEnvelope(null);
      try {
        const res = await fetch("/api/research/nearby-reports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            area: toBackendConfirmedArea(areaToQuery),
          }),
        });
        if (!res.ok) {
          throw new Error(`Nearby reports API HTTP ${res.status}`);
        }

        const envelope =
          (await res.json()) as ContextEnvelope<NearbyReportsContextData>;
        setNearbyReportsEnvelope(envelope);
        appendLedger({
          type: "LOCAL_CONTEXT",
          label: `Nearby reports (${envelope.status} · ${envelope.geographic_resolution})`,
          content:
            envelope.data?.summary_note ??
            envelope.error_message ??
            "No nearby report summary was returned.",
          source: envelope.source,
        });
      } catch (err) {
        const errorMessage =
          err instanceof Error
            ? err.message
            : "Could not fetch nearby crop reports.";
        const envelope: ContextEnvelope<NearbyReportsContextData> = {
          source: "Kheti Lens Consented Nearby Crop Reports (Supabase PostGIS aggregate)",
          retrieved_at: new Date().toISOString(),
          valid_time: null,
          geographic_resolution: "none",
          status: "unavailable",
          data: null,
          error_message: errorMessage,
        };
        setNearbyReportsEnvelope(envelope);
        appendLedger({
          type: "LOCAL_CONTEXT",
          label: `Nearby reports (unavailable · ${envelope.geographic_resolution})`,
          content: errorMessage,
          source: envelope.source,
        });
      } finally {
        setNearbyReportsLoading(false);
      }
    },
    [appendLedger]
  );

  const fetchAgricultureContactsForArea = useCallback(
    async (areaToQuery: UiConfirmedArea) => {
      const requestId = ++agricultureContactsRequestId.current;
      setAgricultureContactsLoading(true);
      setAgricultureContactsEnvelope(null);
      try {
        const res = await fetch("/api/research/contacts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            area: toContactSearchArea(areaToQuery),
          }),
        });
        if (!res.ok) {
          throw new Error(`Agriculture contacts API HTTP ${res.status}`);
        }

        const envelope =
          (await res.json()) as ContextEnvelope<AgricultureContactsContextData>;
        if (requestId !== agricultureContactsRequestId.current) return;

        setAgricultureContactsEnvelope(envelope);
        const contactSummary = envelope.data?.contacts.length
          ? envelope.data.contacts
              .map(
                (contact) =>
                  `${contact.organization_name} (${[
                    contact.service_area,
                    contact.verification_status,
                    contact.source_title,
                  ]
                    .filter((value): value is string => value !== null)
                    .join("; ")})`
              )
              .join("; ")
          : (envelope.data?.generic_referral_note ??
            envelope.error_message ??
            "No verified local agriculture contact was returned.");
        appendLedger({
          type: "LOCAL_CONTEXT",
          label: `Agriculture contacts (${envelope.status} · ${envelope.geographic_resolution})`,
          content: contactSummary,
          source: envelope.source,
        });
      } catch (err) {
        if (requestId !== agricultureContactsRequestId.current) return;

        const errorMessage =
          err instanceof Error
            ? err.message
            : "Could not fetch local agriculture contacts.";
        const envelope: ContextEnvelope<AgricultureContactsContextData> = {
          source: "Kheti Lens official agriculture contact search",
          retrieved_at: new Date().toISOString(),
          valid_time: null,
          geographic_resolution: "none",
          status: "unavailable",
          data: null,
          error_message: errorMessage,
        };
        setAgricultureContactsEnvelope(envelope);
        appendLedger({
          type: "LOCAL_CONTEXT",
          label: `Agriculture contacts (unavailable · ${envelope.geographic_resolution})`,
          content: errorMessage,
          source: envelope.source,
        });
      } finally {
        if (requestId === agricultureContactsRequestId.current) {
          setAgricultureContactsLoading(false);
        }
      }
    },
    [appendLedger]
  );

  const handleConfirmArea = (area: UiConfirmedArea) => {
    setConfirmedArea(area);
    appendLedger({
      type: "SYSTEM_EVENT",
      label: `Area Confirmed (${area.mode})`,
      content: area.displayLabelEn,
    });
    void fetchWeatherForArea(area);
    void fetchNearbyReportsForArea(area);
    void fetchAgricultureContactsForArea(area);
  };

  const handleFrameCaptured = useCallback(
    (frame: CapturedEvidenceFrame) => {
      setEvidenceFrames((prev) => (prev.length >= 6 ? prev : [...prev, frame]));
      appendLedger({
        type: "EVIDENCE_FRAME",
        label: `Photo (${frame.requestedPart})`,
        content: frame.note,
        frameId: frame.id,
      });
    },
    [appendLedger]
  );

  const handleDeleteFrame = (frameId: string) => {
    setEvidenceFrames((prev) => prev.filter((f) => f.id !== frameId));
  };

  const handleAddFarmerFact = (factText: string) => {
    appendLedger({
      type: "FARMER_FACT",
      label: factText,
      content: factText,
      editable: true,
    });
  };

  const handleEditTranscriptTurn = (turnId: string, updatedText: string) => {
    setTranscript((prev) =>
      prev.map((turn) =>
        turn.id === turnId
          ? { ...turn, text: updatedText, corrected: true }
          : turn
      )
    );
  };

  const handleRunFinalTriage = async () => {
    setIsSubmittingTriage(true);
    setTriageError(null);
    try {
      setResultVisited(true);
      setStage("RESULT");
    } finally {
      setIsSubmittingTriage(false);
    }
  };

  const handleResetCase = () => {
    setEvidenceFrames([]);
    setLedger([]);
    setTranscript([]);
    setFarmerNotes("");
    setTriageError(null);
    setResultVisited(false);
    setStage("AREA");
  };

  const handleSaveOfflineCase = async (item: OfflinePendingCase) => {
    await saveOfflineCase(item);
    setPendingOfflineCases(await listOfflineCases());
  };

  const handleDeleteOfflineCase = async (caseId: string) => {
    await deleteOfflineCase(caseId);
    setPendingOfflineCases(await listOfflineCases());
  };

  const handleSubmitPendingOfflineCase = async (item: OfflinePendingCase) => {
    const restoredFrames: CapturedEvidenceFrame[] = item.photos
      .slice(0, 2)
      .map((p, idx) => ({
        id: p.id,
        dataUrl: p.dataUrl,
        capturedAt: p.addedAt,
        requestedPart: `offline_${idx + 1}`,
        note: item.textNote || p.name,
        quality: {
          sharpnessScore: 100,
          meanBrightness: 120,
          clippedBrightRatio: 0,
          clippedDarkRatio: 0,
          passed: true,
          reasonEn: "Offline photo",
          reasonNe: "अफलाइन फोटो",
        },
        source: "MANUAL_ASSISTED",
      }));

    setEvidenceFrames(restoredFrames);
    setFarmerNotes(item.textNote);
    await markOfflineCaseSubmitted(item.id);
    setPendingOfflineCases(await listOfflineCases());
    setStage("QA_LEDGER");
  };

  const canNavigateTo = (target: WorkflowStage): boolean => {
    if (target === "AREA") return true;
    if (target === "SCAN" || target === "QA_LEDGER") {
      return Boolean(confirmedArea && consent.liveMediaAndFinalAiConsented);
    }
    if (target === "RESULT") return resultVisited;
    return false;
  };

  const pendingReviewCount = pendingOfflineCases.filter(
    (c) => c.status === "PENDING_REVIEW"
  ).length;

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F4EE]" lang={language}>
      <TopBar
        language={language}
        onLanguageChange={setLanguage}
        isOnline={isOnline}
        pendingOfflineCount={pendingReviewCount}
        onOpenOfflineQueue={() => setOfflineModalOpen(true)}
      />

      <StepStepper
        currentStage={stage}
        language={language}
        canNavigateTo={canNavigateTo}
        onSelectStage={setStage}
      />

      {/* Mobile-First Centered App Container */}
      <main className="mx-auto w-full max-w-lg flex-1 space-y-3.5 px-4 py-4 sm:max-w-2xl">
        {confirmedArea && stage !== "RESULT" && (
          <LocalContextPanel
            language={language}
            area={confirmedArea}
            weatherEnvelope={weatherEnvelope}
            weatherLoading={weatherLoading}
            nearbyReportsEnvelope={nearbyReportsEnvelope}
            nearbyReportsLoading={nearbyReportsLoading}
            agricultureContactsEnvelope={agricultureContactsEnvelope}
            agricultureContactsLoading={agricultureContactsLoading}
            onRefreshAgricultureContacts={() =>
              void fetchAgricultureContactsForArea(confirmedArea)
            }
            onRefreshWeather={() => void fetchWeatherForArea(confirmedArea)}
          />
        )}

        {stage === "AREA" && (
          <AreaConsentStep
            language={language}
            confirmedArea={confirmedArea}
            consent={consent}
            backendHealthy={backendHealthy}
            onConfirmArea={handleConfirmArea}
            onConsentChange={setConsent}
            onStartGuidedScan={() => setStage("SCAN")}
          />
        )}

        {stage === "SCAN" && (
          <GuidedScanStep
            language={language}
            lowBandwidth={lowBandwidth}
            micMuted={micMuted}
            evidenceFrames={evidenceFrames}
            onToggleLowBandwidth={() => setLowBandwidth((b) => !b)}
            onToggleMute={() => setMicMuted((m) => !m)}
            onFrameCaptured={handleFrameCaptured}
            onDeleteFrame={handleDeleteFrame}
            onStopVisualScan={() => setStage("QA_LEDGER")}
          />
        )}

        {stage === "QA_LEDGER" && (
          <VoiceQaLedgerStep
            language={language}
            micMuted={micMuted}
            evidenceFrames={evidenceFrames}
            ledger={ledger}
            transcript={transcript}
            farmerNotes={farmerNotes}
            isSubmittingTriage={isSubmittingTriage}
            triageError={triageError}
            onToggleMute={() => setMicMuted((m) => !m)}
            onFarmerNotesChange={setFarmerNotes}
            onAddFarmerFact={handleAddFarmerFact}
            onEditTranscriptTurn={handleEditTranscriptTurn}
            onDeleteFrame={handleDeleteFrame}
            onCancelCase={handleResetCase}
            onRunFinalTriage={handleRunFinalTriage}
          />
        )}

        {stage === "RESULT" && confirmedArea && (
          <TriageResultView
            language={language}
            area={confirmedArea}
            evidenceFrames={evidenceFrames}
            farmerNotes={farmerNotes}
            onRetakeScan={() => setStage("SCAN")}
            onStartNewCase={handleResetCase}
          />
        )}
      </main>

      <footer className="py-3 text-center text-[11px] font-medium text-stone-400">
        {copy.disclaimerShort}
      </footer>

      <OfflineQueueModal
        open={offlineModalOpen}
        language={language}
        isOnline={isOnline}
        area={confirmedArea}
        pendingCases={pendingOfflineCases}
        onClose={() => setOfflineModalOpen(false)}
        onSaveOfflineCase={handleSaveOfflineCase}
        onDeleteOfflineCase={handleDeleteOfflineCase}
        onSubmitPendingCase={handleSubmitPendingOfflineCase}
      />
    </div>
  );
}
