"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AreaConsentStep } from "@/components/AreaConsentStep";
import { AccountAccessGate } from "@/components/AccountAccessGate";
import { AlertCenter } from "@/components/AlertCenter";
import { GuidedScanStep } from "@/components/GuidedScanStep";
import { LocalContextPanel } from "@/components/LocalContextPanel";
import { OfflineQueueModal } from "@/components/OfflineQueueModal";
import { StepStepper } from "@/components/StepStepper";
import { TopBar } from "@/components/TopBar";
import { TriageResultView } from "@/components/TriageResultView";
import { VoiceQaLedgerStep } from "@/components/VoiceQaLedgerStep";
import { LiveVoiceSessionClient } from "@/lib/client/live-voice-client";
import { calculateLabelMix, LabelMixValidationError } from "@/lib/label-mix";
import {
  deleteOfflineCase,
  listOfflineCases,
  MAX_OFFLINE_CASE_PHOTOS,
  markOfflineCaseSubmitted,
  saveOfflineCase,
} from "@/lib/offline-store";
import { toContactSearchArea } from "@/lib/agriculture-contact-utils";
import { fetchEvidencePacketPdfBlob } from "@/lib/summary-pdf";
import { findNearestDashboardPartner, type VoiceHandoffHandler } from "@/lib/client/crop-case-handoff";
import type {
  AgricultureContactsContextData,
  ContextEnvelope,
  NearbyReportsContextData,
  SeasonalAlertsContextData,
  SoilResearchResult,
  WeatherContextData,
} from "@/types/context";
import type {
  LiveConnectionState,
  LiveToolCallHandler,
  ProductLabelPanelId,
} from "@/types/live";
import type { FinalTriageReport } from "@/types/triage";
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

function summarizeSoilResearch(result: SoilResearchResult): string {
  const lines = [
    result.answer
      ? `Unverified search summary: ${result.answer.slice(0, 900).trim()}${result.answer.length > 900 ? "…" : ""}`
      : null,
    ...result.sources.slice(0, 3).map((source) => {
      const excerpt = source.content.slice(0, 450).trim();
      return `Source: ${source.title.slice(0, 120)} — ${excerpt}${source.content.length > 450 ? "…" : ""} (${source.url.slice(0, 240)})`;
    }),
    result.sources.length > 3 ? "Additional search sources omitted." : null,
  ].filter((line): line is string => line !== null);

  return lines.join("\n").slice(0, 3_800);
}

function KhetiLensAppContent() {
  const [hasMounted, setHasMounted] = useState(false);
  const [language, setLanguage] = useState<Language>("ne");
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
  const [seasonalAlertsEnvelope, setSeasonalAlertsEnvelope] =
    useState<ContextEnvelope<SeasonalAlertsContextData> | null>(null);
  const [seasonalAlertsLoading, setSeasonalAlertsLoading] = useState(false);
  const [alertCenterOpen, setAlertCenterOpen] = useState(false);
  const [unreadAlertCount, setUnreadAlertCount] = useState(0);
  const [nearbyReportsEnvelope, setNearbyReportsEnvelope] =
    useState<ContextEnvelope<NearbyReportsContextData> | null>(null);
  const [nearbyReportsLoading, setNearbyReportsLoading] = useState(false);
  const [agricultureContactsEnvelope, setAgricultureContactsEnvelope] =
    useState<ContextEnvelope<AgricultureContactsContextData> | null>(null);
  const [agricultureContactsLoading, setAgricultureContactsLoading] =
    useState(false);
  const agricultureContactsRequestId = useRef(0);
  const agricultureContactsAreaKey = useRef<string | null>(null);
  const [lowBandwidth, setLowBandwidth] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [liveState, setLiveState] = useState<LiveConnectionState>("idle");
  const [liveModelUsed, setLiveModelUsed] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [productHelpMode, setProductHelpMode] = useState(false);
  const liveClientRef = useRef<LiveVoiceSessionClient | null>(null);
  const cameraToolHandlerRef = useRef<LiveToolCallHandler | null>(null);
  const voiceHandoffHandlerRef = useRef<VoiceHandoffHandler | null>(null);
  const runVoiceTriageRef = useRef<() => Promise<Record<string, unknown>>>(async () => ({ ok: false, error: "Crop triage is unavailable." }));
  const voiceTriageLockRef = useRef(false);
  const productLabelDirectionsCapturedRef = useRef(false);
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
  const [triageResult, setTriageResult] = useState<FinalTriageReport | null>(null);
  const [resultVisited, setResultVisited] = useState(false);
  const [pregeneratedPdfPromise, setPregeneratedPdfPromise] =
    useState<Promise<Blob> | null>(null);

  const [offlineModalOpen, setOfflineModalOpen] = useState(false);
  const [pendingOfflineCases, setPendingOfflineCases] = useState<
    OfflinePendingCase[]
  >([]);

  useEffect(() => {
    setHasMounted(true);
    void listOfflineCases().then(setPendingOfflineCases);

    fetch("/api/health")
      .then((res) => setBackendHealthy(res.ok))
      .catch(() => setBackendHealthy(false));

    if (typeof window !== "undefined") {
      setIsOnline(navigator.onLine);
      if ("serviceWorker" in navigator) {
        void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
      }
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
      const id = `led-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 6)}`;
      setLedger((prev) => [
        {
          ...entry,
          id,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ]);
      return id;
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

  const fetchSeasonalAlertsForArea = useCallback(
    async (areaToQuery: UiConfirmedArea) => {
      if (areaToQuery.mode === "VISUAL_ONLY") {
        setSeasonalAlertsEnvelope({
          source: "Public agricultural/weather alert sources",
          retrieved_at: null,
          valid_time: null,
          geographic_resolution: "none",
          status: "unavailable",
          data: null,
          error_message:
            "No confirmed area; localized seasonal alerts are unavailable.",
        });
        return;
      }

      const cropName = triageResult?.crop_name?.trim();
      if (!cropName) {
        setSeasonalAlertsEnvelope({
          source: "Public agricultural/weather alert sources",
          retrieved_at: null,
          valid_time: null,
          geographic_resolution: "none",
          status: "unavailable",
          data: null,
          error_message:
            "Confirm the farmer's crop before requesting localized seasonal alerts.",
        });
        return;
      }

      setSeasonalAlertsLoading(true);
      try {
        const response = await fetch("/api/research/alerts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            area: toBackendConfirmedArea(areaToQuery),
            crop: cropName,
          }),
        });
        if (!response.ok) {
          throw new Error(`Seasonal alerts API HTTP ${response.status}`);
        }
        const envelope =
          (await response.json()) as ContextEnvelope<SeasonalAlertsContextData>;
        setSeasonalAlertsEnvelope(envelope);
      } catch (error) {
        setSeasonalAlertsEnvelope({
          source: "Public agricultural/weather alert sources",
          retrieved_at: new Date().toISOString(),
          valid_time: null,
          geographic_resolution: "none",
          status: "unavailable",
          data: null,
          error_message:
            error instanceof Error
              ? error.message
              : "Seasonal alert request failed.",
        });
      } finally {
        setSeasonalAlertsLoading(false);
      }
    },
    [triageResult?.crop_name]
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
      const areaKey = [
        areaToQuery.district?.trim() ?? "",
        areaToQuery.municipality?.trim() ?? "",
      ].join("|");
      if (agricultureContactsAreaKey.current !== areaKey) {
        agricultureContactsAreaKey.current = areaKey;
        setAgricultureContactsEnvelope(null);
      }
      setAgricultureContactsLoading(true);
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
          content: contactSummary.slice(0, 1_800),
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
      if (areaToQuery.mode === "VISUAL_ONLY") return;

      const district = areaToQuery.district?.trim();
      const municipality = areaToQuery.municipality?.trim();
      if (!district || !municipality) {
        appendLedger({
          type: "LOCAL_CONTEXT",
          label: "Soil web research (unverified; unavailable)",
          content: "District and municipality are required; exact GPS is not sent to this search.",
          source: "Tavily Search",
        });
        return;
      }

      try {
        const res = await fetch("/api/research/soil", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            area: {
              mode: "manual_locality",
              district,
              municipality,
              ...(areaToQuery.ward ? { ward: areaToQuery.ward } : {}),
              confirmed_at: areaToQuery.confirmedAt,
            },
          }),
        });
        const responseBody: unknown = await res.json();
        if (!res.ok) {
          throw new Error(
            typeof responseBody === "object" && responseBody !== null &&
              "error" in responseBody && typeof responseBody.error === "string"
              ? responseBody.error
              : `Soil research API HTTP ${res.status}`
          );
        }

        if (requestId === soilResearchRequestIdRef.current) {
          const result = responseBody as SoilResearchResult;
          appendLedger({
            type: "LOCAL_CONTEXT",
            label: `Soil web research (${result.sources.length} source${result.sources.length === 1 ? "" : "s"}; unverified)`,
            content:
              summarizeSoilResearch(result) ||
              "No soil research summary or sources were returned.",
            source: `Tavily Search · ${result.location} · ${result.retrieved_at}`,
          });
        }
      } catch (error) {
        if (requestId === soilResearchRequestIdRef.current) {
          appendLedger({
            type: "LOCAL_CONTEXT",
            label: "Soil web research (unavailable)",
            content:
              error instanceof Error
                ? error.message
                : "Could not fetch soil research for selected location.",
            source: "Tavily Search",
          });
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
    void fetchSeasonalAlertsForArea(area);
    void fetchNearbyReportsForArea(area);
    void fetchAgricultureContactsForArea(area);
    void fetchSoilResearchForArea(area);
  };

  const handleFrameCaptured = useCallback(
    (frame: CapturedEvidenceFrame) => {
      setPregeneratedPdfPromise(null);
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
    setPregeneratedPdfPromise(null);
    setEvidenceFrames((prev) => prev.filter((f) => f.id !== frameId));
  };

  const handleAddFarmerFact = (factText: string) => {
    setPregeneratedPdfPromise(null);
    return appendLedger({
      type: "FARMER_FACT",
      label: factText,
      content: factText,
      editable: true,
    });
  };

  const handleRemoveFarmerFact = (entryId: string) => {
    setLedger((prev) => prev.filter((entry) => entry.id !== entryId));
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
        onToolCall: async (name, args) => {
          if (name === "enter_product_help") {
            setProductHelpMode(true);
            return {
              ok: true,
              product_help_mode: "active",
              triage_pdf_submission: "disabled_for_this_request",
              next_step: "Ask the farmer to show the product packet to the camera.",
            };
          }

          if (name === "resume_crop_triage") {
            setProductHelpMode(false);
            productLabelDirectionsCapturedRef.current = false;
            return { ok: true, product_help_mode: "closed", crop_triage: "active" };
          }

          if (name === "request_final_triage") {
            return runVoiceTriageRef.current();
          }

          if (name === "send_case_to_nearest_jta") {
            if (args.confirmation !== "explicit_yes") {
              return { ok: false, error: "The farmer's explicit yes to sharing is required." };
            }
            return voiceHandoffHandlerRef.current
              ? voiceHandoffHandlerRef.current("explicit_yes")
              : { ok: false, error: "The case sharing action is not ready." };
          }

          if (name === "stop_camera_scan" && !cameraToolHandlerRef.current) {
            return { ok: true, camera_active: false };
          }

          if (name === "research_product_label") {
            const productName =
              typeof args.product_name === "string" ? args.product_name.trim() : "";
            const crop = typeof args.crop === "string" ? args.crop.trim() : "";
            if (!productName || !crop) {
              return {
                ok: false,
                error: "Read the product name from the label and confirm the crop before searching.",
              };
            }
            try {
              const response = await fetch("/api/research/product", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                cache: "no-store",
                body: JSON.stringify({
                  product_name: productName,
                  crop,
                  ...(typeof args.target_pest === "string" && args.target_pest.trim()
                    ? { target_pest: args.target_pest.trim() }
                    : {}),
                  ...(typeof args.active_ingredient === "string" && args.active_ingredient.trim()
                    ? { active_ingredient: args.active_ingredient.trim() }
                    : {}),
                  ...(typeof args.formulation === "string" && args.formulation.trim()
                    ? { formulation: args.formulation.trim() }
                    : {}),
                }),
              });
              const result: unknown = await response.json();
              return response.ok
                ? { ok: true, research: result }
                : { ok: false, error: "Product research service returned an error." };
            } catch {
              return {
                ok: false,
                error: "Product research is unavailable. Continue by reading the visible label; do not invent directions.",
              };
            }
          }

          if (name === "calculate_label_mix") {
            if (!productLabelDirectionsCapturedRef.current) {
              return {
                ok: false,
                error: "First capture the product directions panel with a passing local quality check.",
              };
            }
            try {
              return {
                ok: true,
                source: "farmer-shown product directions panel",
                ...calculateLabelMix({
                  labelRateAmount: args.label_rate_amount,
                  labelRateUnit: args.label_rate_unit,
                  labelRateBasisLiters: args.label_rate_basis_liters,
                  sprayerWaterLiters: args.sprayer_water_liters,
                }),
              };
            } catch (error) {
              return {
                ok: false,
                error:
                  error instanceof LabelMixValidationError
                    ? error.message
                    : "Could not calculate the label amount.",
              };
            }
          }

          return cameraToolHandlerRef.current
            ? cameraToolHandlerRef.current(name, args)
            : {
                ok: false,
                error:
                  name === "capture_product_label"
                    ? "The camera is off. Ask the farmer to tap Show label to camera, then capture the panel."
                    : "Camera scan controls are unavailable.",
              };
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

  const handleSendLiveVideoFrame = useCallback((jpegDataUrl: string) => {
    return liveClientRef.current?.sendVideoFrame(jpegDataUrl) ?? false;
  }, []);

  const handleRegisterLiveToolHandler = useCallback(
    (handler: LiveToolCallHandler | null) => {
      cameraToolHandlerRef.current = handler;
    },
    []
  );

  const handleRegisterVoiceHandoff = useCallback((handler: VoiceHandoffHandler | null) => {
    voiceHandoffHandlerRef.current = handler;
  }, []);

  const handleProductLabelPanelCaptured = useCallback(
    (panel: ProductLabelPanelId) => {
      productLabelDirectionsCapturedRef.current = panel === "directions";
    },
    []
  );

  const handleEndCameraScan = useCallback(() => {
    liveClientRef.current?.injectNonInterruptingContext(
      "Camera scan ended at the farmer's request. The camera is off. Continue the voice consultation without asking for camera frames unless the farmer starts a new scan."
    );
    setStage("QA_LEDGER");
  }, []);

  const handleOpenProductLabelCamera = useCallback(() => {
    liveClientRef.current?.injectNonInterruptingContext(
      "The farmer reopened the camera to show another panel of the product label. Continue in product-help mode and inspect the new frames; the voice session remains active."
    );
    setStage("SCAN");
  }, []);

  const handleRunFinalTriage = async (): Promise<Record<string, unknown>> => {
    if (productHelpMode) return { ok: false, error: "Product help is active; crop triage and PDF sharing are disabled for this request." };
    if (triageResult) return { ok: false, error: "A result already exists for this scan." };
    if (voiceTriageLockRef.current) return { ok: false, error: "Final triage is already running." };
    voiceTriageLockRef.current = true;
    setIsSubmittingTriage(true);
    setTriageError(null);
    try {
      const area =
        confirmedArea && confirmedArea.mode !== "VISUAL_ONLY"
          ? {
              display_label: confirmedArea.displayLabelEn,
              ...(confirmedArea.district ? { district: confirmedArea.district } : {}),
              ...(confirmedArea.municipality
                ? { municipality: confirmedArea.municipality }
                : {}),
              ...(confirmedArea.ward ? { ward: confirmedArea.ward } : {}),
            }
          : undefined;
      const passingFrames = evidenceFrames
        .filter((frame) => frame.quality.passed)
        .slice(0, 6);

      let warmupPromise: Promise<Blob> | null = null;
      if (confirmedArea) {
        warmupPromise = fetchEvidencePacketPdfBlob({
          area: confirmedArea,
          evidenceFrames: passingFrames,
          ledger,
          transcript: [],
          farmerNotes,
          weatherEnvelope,
          nearbyReportsEnvelope,
          agricultureContactsEnvelope,
        });
        warmupPromise.catch(() => undefined);
        setPregeneratedPdfPromise(warmupPromise);
      } else {
        setPregeneratedPdfPromise(null);
      }

      const response = await fetch("/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          language,
          ...(area ? { area } : {}),
          farmer_notes: farmerNotes.trim().slice(0, 2_000),
          transcript: transcript
            .filter((turn) => turn.text.trim().length > 0)
            .slice(-100)
            .map((turn) => ({
              speaker: turn.speaker,
              text: turn.text.trim().slice(0, 2_400),
              corrected: turn.corrected === true,
            })),
          ledger: ledger
            .filter((entry) => entry.content.trim().length > 0)
            .slice(0, 100)
            .map((entry) => ({
              type: entry.type.slice(0, 40),
              label: entry.label.slice(0, 180),
              content: entry.content.slice(0, 3_900),
              ...(entry.source ? { source: entry.source.slice(0, 500) } : {}),
              timestamp: entry.timestamp.slice(0, 80),
            })),
          frames: passingFrames.map((frame) => ({
            data_url: frame.dataUrl,
            requested_part: frame.requestedPart.slice(0, 80),
            captured_at: frame.capturedAt.slice(0, 80),
            quality_passed: frame.quality.passed,
          })),
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const errorMessage =
          typeof payload === "object" && payload !== null &&
          "error" in payload && typeof payload.error === "string"
            ? payload.error
            : `Final triage could not be completed (HTTP ${response.status}).`;
        throw new Error(errorMessage);
      }
      if (
        typeof payload !== "object" || payload === null ||
        !("report" in payload) || typeof payload.report !== "object" ||
        payload.report === null || !("triage_state" in payload.report)
      ) {
        throw new Error("Final triage returned an invalid result. Please retry.");
      }

      const report = payload.report as FinalTriageReport;
      setTriageResult(report);
      setResultVisited(true);
      setStage("RESULT");
      let pdfReady = false;
      if (warmupPromise) {
        try {
          await warmupPromise;
          pdfReady = true;
        } catch {
          pdfReady = false;
        }
      }

      let contactEnvelope = agricultureContactsEnvelope;
      if (
        confirmedArea && confirmedArea.mode !== "VISUAL_ONLY" &&
        (!contactEnvelope || contactEnvelope.status === "loading")
      ) {
        try {
          const contactsResponse = await fetch("/api/research/contacts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            cache: "no-store",
            body: JSON.stringify({ area: toContactSearchArea(confirmedArea) }),
          });
          if (contactsResponse.ok) {
            contactEnvelope = await contactsResponse.json() as ContextEnvelope<AgricultureContactsContextData>;
            setAgricultureContactsEnvelope(contactEnvelope);
          }
        } catch {
          // Contact lookup failure is returned as unavailable context below.
        }
      }

      let nearestJta: Record<string, unknown> | null = null;
      if (pdfReady && confirmedArea && contactEnvelope?.data?.contacts) {
        try {
          const match = await findNearestDashboardPartner(confirmedArea, contactEnvelope.data.contacts);
          if (match) {
            nearestJta = {
              name: match.partner.display_name,
              organization_type: match.partner.organization_type,
              source_name: match.contact.source_title,
              source_url: match.contact.source_url,
              is_demo: match.partner.is_demo,
              dashboard_available: true,
            };
          }
        } catch {
          nearestJta = null;
        }
      }
      const resultContext = {
        triage_state: report.triage_state,
        severity: report.severity,
        crop_name: report.crop_name,
        evidence_quality: report.evidence_quality,
        summary: report.summary,
        observed_signs: report.observed_signs,
        possible_causes: report.possible_causes,
        uncertainty: report.uncertainty,
        safe_next_step: report.safe_next_step,
      };
      return {
        ok: true,
        report: resultContext,
        pdf_ready: pdfReady,
        nearest_dashboard_jta: nearestJta,
        sharing_requires_new_explicit_yes: true,
      };
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : "Final triage could not be completed. Please retry or contact a local agriculture adviser.";
      setTriageError(
        message
      );
      return { ok: false, error: message };
    } finally {
      voiceTriageLockRef.current = false;
      setIsSubmittingTriage(false);
    }
  };

  runVoiceTriageRef.current = handleRunFinalTriage;

  const handleResetCase = () => {
    disconnectLiveVoice();
    setLiveState("idle");
    setLiveError(null);
    setEvidenceFrames([]);
    setLedger([]);
    setTranscript([]);
    setFarmerNotes("");
    setProductHelpMode(false);
    productLabelDirectionsCapturedRef.current = false;
    setTriageError(null);
    setTriageResult(null);
    setPregeneratedPdfPromise(null);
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
      .slice(0, MAX_OFFLINE_CASE_PHOTOS)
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
        unreadAlertCount={unreadAlertCount}
        onOpenAlerts={() => setAlertCenterOpen(true)}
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
      <main className="mx-auto w-full max-w-lg flex-1 space-y-3.5 px-4 py-4 sm:max-w-2xl lg:max-w-5xl lg:px-6 xl:max-w-6xl">
        {confirmedArea && stage !== "RESULT" && (
          <LocalContextPanel
            language={language}
            area={confirmedArea}
            cropName={triageResult?.crop_name ?? ""}
            weatherEnvelope={weatherEnvelope}
            weatherLoading={weatherLoading}
            nearbyReportsEnvelope={nearbyReportsEnvelope}
            nearbyReportsLoading={nearbyReportsLoading}
            agricultureContactsEnvelope={agricultureContactsEnvelope}
            agricultureContactsLoading={agricultureContactsLoading}
            seasonalAlertsEnvelope={seasonalAlertsEnvelope}
            seasonalAlertsLoading={seasonalAlertsLoading}
            onRefreshAgricultureContacts={() =>
              void fetchAgricultureContactsForArea(confirmedArea)
            }
            onRefreshWeather={() => void fetchWeatherForArea(confirmedArea)}
            onRefreshSeasonalAlerts={() =>
              void fetchSeasonalAlertsForArea(confirmedArea)
            }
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
            productHelpMode={productHelpMode}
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
            onProductLabelPanelCaptured={handleProductLabelPanelCaptured}
            onSendVideoFrame={handleSendLiveVideoFrame}
            onRegisterLiveToolHandler={handleRegisterLiveToolHandler}
            onDeleteFrame={handleDeleteFrame}
            onStopVisualScan={() => {
              handleEndCameraScan();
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
            productHelpMode={productHelpMode}
            isSubmittingTriage={isSubmittingTriage}
            triageError={triageError}
            onStartLiveVoice={handleStartLiveVoice}
            onReconnectLiveVoice={handleReconnectLiveVoice}
            onDisconnectLiveVoice={disconnectLiveVoice}
            onSendLiveText={handleSendLiveText}
            onToggleMute={handleToggleMute}
            onFarmerNotesChange={(notes) => {
              setPregeneratedPdfPromise(null);
              setFarmerNotes(notes);
            }}
            onAddFarmerFact={handleAddFarmerFact}
            onRemoveFarmerFact={handleRemoveFarmerFact}
            onEditTranscriptTurn={handleEditTranscriptTurn}
            onDeleteFrame={handleDeleteFrame}
            onCancelCase={handleResetCase}
            onRunFinalTriage={async () => { await handleRunFinalTriage(); }}
            onOpenProductLabelCamera={handleOpenProductLabelCamera}
          />
        )}

        {stage === "RESULT" && confirmedArea && (
          <TriageResultView
            language={language}
            area={confirmedArea}
            evidenceFrames={evidenceFrames}
            farmerNotes={farmerNotes}
            result={triageResult}
            ledger={ledger}
            transcript={transcript}
            weatherEnvelope={weatherEnvelope}
            nearbyReportsEnvelope={nearbyReportsEnvelope}
            agricultureContactsEnvelope={agricultureContactsEnvelope}
            agricultureContactsLoading={agricultureContactsLoading}
            pregeneratedPdfPromise={pregeneratedPdfPromise}
            onRetryAgricultureContacts={() =>
              void fetchAgricultureContactsForArea(confirmedArea)
            }
            onRetakeScan={() => setStage("SCAN")}
            onStartNewCase={handleResetCase}
            onRegisterVoiceHandoff={handleRegisterVoiceHandoff}
          />
        )}
      </main>

      <AlertCenter
        open={alertCenterOpen}
        language={language}
        area={confirmedArea}
        cropName={triageResult?.crop_name ?? ""}
        onClose={() => setAlertCenterOpen(false)}
        onUnreadCount={setUnreadAlertCount}
      />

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

export default function KhetiLensApp() {
  return (
    <AccountAccessGate>
      <KhetiLensAppContent />
    </AccountAccessGate>
  );
}
