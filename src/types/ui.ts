import type { ConfirmedArea as BackendConfirmedArea } from "@/types/context";

export type Language = "ne" | "en";

export type WorkflowStage = "AREA" | "SCAN" | "QA_LEDGER" | "RESULT";

export type LocationMode = "GPS_CONFIRMED" | "MANUAL_AREA" | "VISUAL_ONLY";

export interface UiConfirmedArea {
  mode: LocationMode;
  district: string | null;
  municipality: string | null;
  ward: string | null;
  displayLabelEn: string;
  displayLabelNe: string;
  /** Representative point for manual area OR farmer-confirmed GPS coordinates */
  latitude: number | null;
  longitude: number | null;
  /** Sourced location elevation metadata in meters ASL (never weather telemetry) */
  elevationMeters: number | null;
  elevationSource: string | null;
  /** Explicit consent for using exact GPS for the current 5 km query only */
  preciseGpsConsentedForQuery: boolean;
  confirmedAt: string;
}

export interface ConsentState {
  liveMediaAndFinalAiConsented: boolean;
  exactGpsForQueryConsented: boolean;
  localSessionRecordingConsented: boolean;
  localRecordingIncludeAudio: boolean;
  cloudStorageUploadConsented: boolean;
}

export interface FrameQualityMetrics {
  sharpnessScore: number;
  meanBrightness: number;
  clippedBrightRatio: number;
  clippedDarkRatio: number;
  passed: boolean;
  reasonEn: string;
  reasonNe: string;
}

export interface CapturedEvidenceFrame {
  id: string;
  dataUrl: string;
  capturedAt: string;
  requestedPart: string;
  note: string;
  quality: FrameQualityMetrics;
  source: "GUIDED_AUTO_WINDOW" | "MANUAL_ASSISTED";
}

export type LedgerEntryType =
  | "FARMER_FACT"
  | "LIVE_OBSERVATION"
  | "EVIDENCE_FRAME"
  | "LOCAL_CONTEXT"
  | "SYSTEM_EVENT";

export interface EvidenceLedgerEntry {
  id: string;
  timestamp: string;
  type: LedgerEntryType;
  label: string;
  content: string;
  source?: string;
  editable?: boolean;
  frameId?: string;
}

export interface TranscriptTurn {
  id: string;
  speaker: "farmer" | "assistant";
  text: string;
  timestamp: string;
  corrected?: boolean;
}

export interface OfflinePendingCase {
  id: string;
  createdAt: string;
  cropName: string;
  areaLabel: string;
  district: string | null;
  municipality: string | null;
  ward: string | null;
  textNote: string;
  voiceNoteDataUrl: string | null;
  voiceNoteDurationSec: number | null;
  photos: {
    id: string;
    dataUrl: string;
    name: string;
    addedAt: string;
  }[];
  status: "PENDING_REVIEW" | "SUBMITTED";
}

/**
 * Maps the UI area state to the backend ConfirmedArea contract in src/types/context.ts.
 */
export function toBackendConfirmedArea(
  area: UiConfirmedArea
): BackendConfirmedArea {
  if (area.mode === "VISUAL_ONLY") {
    return { mode: "none" };
  }

  if (
    area.mode === "GPS_CONFIRMED" &&
    area.latitude !== null &&
    area.longitude !== null
  ) {
    return {
      mode: "precise_gps",
      coordinates: {
        latitude: area.latitude,
        longitude: area.longitude,
      },
      district: area.district ?? undefined,
      municipality: area.municipality ?? undefined,
      ward: area.ward ?? undefined,
      confirmed_at: area.confirmedAt,
      consent_for_nearby_5km_query: area.preciseGpsConsentedForQuery,
    };
  }

  return {
    mode: "manual_locality",
    district: area.district ?? "Unknown District",
    municipality: area.municipality ?? "Unknown Municipality",
    ward: area.ward ?? undefined,
    locality_label: area.displayLabelEn,
    representative_point:
      area.latitude !== null && area.longitude !== null
        ? {
            latitude: area.latitude,
            longitude: area.longitude,
            source:
              area.elevationSource ??
              "Administrative municipality representative point",
            is_approximate: true,
          }
        : undefined,
    elevation_m:
      area.elevationMeters !== null && area.elevationSource
        ? {
            value: area.elevationMeters,
            source: area.elevationSource,
          }
        : undefined,
    confirmed_at: area.confirmedAt,
  };
}
