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
import { PILOT_CROP } from "@/data/pilot-crop";
import { LiveVoiceSessionClient } from "@/lib/client/live-voice-client";
import type { LiveConnectionState } from "@/types/live";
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
  SoilResearchResult,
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
  const [hasMounted, setHasMounted] = useState(false);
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
  const [soilResearch, setSoilResearch] = useState<SoilResearchResult | null>(
    null
  );

  const [lowBandwidth, setLowBandwidth] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [liveState, setLiveState] = useState<LiveConnectionState>("idle");
  const [liveModelUsed, setLiveModelUsed] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const liveClientRef = useRef<LiveVoiceSessionClient | null>(null);
  const activeTurnSpeakerRef = useRef<"farmer" | "assistant" | null>(null);
  const injectedWeatherKeyRef = useRef<string | null>(null);
  const soilResearchRequestIdRef = useRef(0);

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
    setHasMounted(true);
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

  useEffect(() => {
    if (soilResearch) {
      console.log("Selected location soil research:", soilResearch);
    }
  }, [soilResearch]);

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

  const fetchSoilResearchForArea = useCallback(
    async (areaToQuery: UiConfirmedArea) => {
      const requestId = ++soilResearchRequestIdRef.current;
      setSoilResearch(null);
      if (areaToQuery.mode === "VISUAL_ONLY") return;

      try {
        const res = await fetch("/api/research/soil", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            area: toBackendConfirmedArea(areaToQuery),
          }),
        });
        const responseBody = await res.json();
        if (!res.ok) {
          throw new Error(
            typeof responseBody.error === "string"
              ? responseBody.error
              : `Soil research API HTTP ${res.status}`
          );
        }

        if (requestId === soilResearchRequestIdRef.current) {
          setSoilResearch(responseBody as SoilResearchResult);
        }
      } catch (error) {
        if (requestId === soilResearchRequestIdRef.current) {
          console.error(
            "Could not fetch soil research for selected location.",
            error
          );
        }
      }
    },
    []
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
    void fetchSoilResearchForArea(area);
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

  const appendTranscriptChunk = useCallback(
    (speaker: "farmer" | "assistant", chunkText: string) => {
      if (!chunkText) return;

      setTranscript((prev) => {
        const last = prev[prev.length - 1];
        if (
          last &&
          last.speaker === speaker &&
          activeTurnSpeakerRef.current === speaker &&
          !last.corrected
        ) {
          const updated = [...prev];
          updated[updated.length - 1] = {
            ...last,
            text: `${last.text}${chunkText}`,
          };
          return updated;
        }

        activeTurnSpeakerRef.current = speaker;
        return [
          ...prev,
          {
            id: `trn-${Date.now().toString(36)}-${Math.random()
              .toString(36)
              .slice(2, 6)}`,
            speaker,
            text: chunkText.trimStart(),
            timestamp: new Date().toISOString(),
          },
        ];
      });
    },
    []
  );

  const ensureLiveClient = useCallback((): LiveVoiceSessionClient => {
    if (!liveClientRef.current) {
      liveClientRef.current = new LiveVoiceSessionClient({
        onStateChange: (nextState, detail) => {
          setLiveState(nextState);
          if (detail?.modelUsed) {
            setLiveModelUsed(detail.modelUsed);
          }
          if (nextState === "error") {
            setLiveError(detail?.error ?? "Live voice connection failed.");
          } else if (nextState === "connected") {
            setLiveError(null);
          }
        },
        onTranscriptChunk: (speaker, chunkText) => {
          appendTranscriptChunk(speaker, chunkText);
        },
        onTurnBoundary: () => {
          activeTurnSpeakerRef.current = null;
        },
      });
    }
    return liveClientRef.current;
  }, [appendTranscriptChunk]);

  const disconnectLiveVoice = useCallback(() => {
    activeTurnSpeakerRef.current = null;
    injectedWeatherKeyRef.current = null;
    liveClientRef.current?.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      liveClientRef.current?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (
      liveState === "connected" &&
      weatherEnvelope?.status === "available" &&
      weatherEnvelope.data &&
      confirmedArea &&
      confirmedArea.mode !== "VISUAL_ONLY"
    ) {
      const dedupeKey = `${confirmedArea.displayLabelEn}:${weatherEnvelope.retrieved_at}`;
      if (injectedWeatherKeyRef.current !== dedupeKey) {
        injectedWeatherKeyRef.current = dedupeKey;
        liveClientRef.current?.injectNonInterruptingContext(
          `Source: ${weatherEnvelope.source} (${weatherEnvelope.geographic_resolution}). Current model estimate: ${weatherEnvelope.data.current.temperature_c ?? "?"}°C, ${weatherEnvelope.data.current.relative_humidity_pct ?? "?"}% relative humidity, ${weatherEnvelope.data.current.precipitation_mm ?? 0} mm rain.`
        );
      }
    }
  }, [liveState, weatherEnvelope, confirmedArea]);

  const handleStartLiveVoice = useCallback(() => {
    if (!consent.liveMediaAndFinalAiConsented) {
      setLiveError(
        "Please accept Live voice & AI processing consent on Step 1 first."
      );
      return;
    }

    const client = ensureLiveClient();
    const areaLabel =
      confirmedArea && confirmedArea.mode !== "VISUAL_ONLY"
        ? confirmedArea.displayLabelEn
        : undefined;

    void client.connect({
      language,
      crop: PILOT_CROP.nameEn,
      areaLabel,
      initialMuted: micMuted,
      greetOnConnect: true,
    });
  }, [
    consent.liveMediaAndFinalAiConsented,
    confirmedArea,
    ensureLiveClient,
    language,
    micMuted,
  ]);

  const handleReconnectLiveVoice = useCallback(() => {
    const client = ensureLiveClient();
    if (client.getState() === "idle") {
      handleStartLiveVoice();
      return;
    }
    void client.reconnectManual();
  }, [ensureLiveClient, handleStartLiveVoice]);

  const handleSendLiveText = useCallback(
    (message: string): boolean => {
      const sent = liveClientRef.current?.sendTextMessage(message) ?? false;
      if (sent) {
        activeTurnSpeakerRef.current = null;
        setTranscript((prev) => [
          ...prev,
          {
            id: `trn-${Date.now().toString(36)}`,
            speaker: "farmer",
            text: message.trim(),
            timestamp: new Date().toISOString(),
          },
        ]);
      }
      return sent;
    },
    []
  );

  const handleToggleMute = useCallback(() => {
    setMicMuted((prev) => {
      const next = !prev;
      liveClientRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const handleRunFinalTriage = async () => {
    setIsSubmittingTriage(true);
    setTriageError(null);
    try {
      disconnectLiveVoice();
      setResultVisited(true);
      setStage("RESULT");
    } finally {
      setIsSubmittingTriage(false);
    }
  };

  const handleResetCase = () => {
    disconnectLiveVoice();
    setLiveState("idle");
    setLiveError(null);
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

  if (!hasMounted) {
    return (
      <div
        suppressHydrationWarning
        className="flex min-h-screen flex-col bg-[#F5F4EE]"
      />
    );
  }

  return (
    <div
      suppressHydrationWarning
      className="flex min-h-screen flex-col bg-[#F5F4EE]"
      lang={language}
    >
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
        onSelectStage={(nextStage) => {
          setStage(nextStage);
          if (
            (nextStage === "SCAN" || nextStage === "QA_LEDGER") &&
            liveState === "idle" &&
            consent.liveMediaAndFinalAiConsented
          ) {
            handleStartLiveVoice();
          }
        }}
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
            onStartGuidedScan={() => {
              setStage("SCAN");
              handleStartLiveVoice();
            }}
          />
        )}

        {stage === "SCAN" && (
          <GuidedScanStep
            language={language}
            lowBandwidth={lowBandwidth}
            micMuted={micMuted}
            liveState={liveState}
            liveModelUsed={liveModelUsed}
            liveError={liveError}
            latestTranscriptText={
              transcript.length > 0
                ? `${transcript[transcript.length - 1].speaker === "assistant" ? "AI" : "You"}: ${transcript[transcript.length - 1].text}`
                : null
            }
            evidenceFrames={evidenceFrames}
            onStartLiveVoice={handleStartLiveVoice}
            onReconnectLiveVoice={handleReconnectLiveVoice}
            onToggleLowBandwidth={() => setLowBandwidth((b) => !b)}
            onToggleMute={handleToggleMute}
            onFrameCaptured={handleFrameCaptured}
            onDeleteFrame={handleDeleteFrame}
            onStopVisualScan={() => {
              setStage("QA_LEDGER");
              if (
                liveState === "idle" &&
                consent.liveMediaAndFinalAiConsented
              ) {
                handleStartLiveVoice();
              }
            }}
          />
        )}

        {stage === "QA_LEDGER" && (
          <VoiceQaLedgerStep
            language={language}
            micMuted={micMuted}
            liveState={liveState}
            liveModelUsed={liveModelUsed}
            liveError={liveError}
            evidenceFrames={evidenceFrames}
            ledger={ledger}
            transcript={transcript}
            farmerNotes={farmerNotes}
            isSubmittingTriage={isSubmittingTriage}
            triageError={triageError}
            onStartLiveVoice={handleStartLiveVoice}
            onReconnectLiveVoice={handleReconnectLiveVoice}
            onDisconnectLiveVoice={disconnectLiveVoice}
            onSendLiveText={handleSendLiveText}
            onToggleMute={handleToggleMute}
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
