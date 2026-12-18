import type { GeminiLiveModelId } from "@/lib/server/env";

export type LiveSessionLanguage = "ne" | "en";

export type LiveConnectionState =
  | "idle"
  | "provisioning_token"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "error";

export const GUIDED_PLANT_PART_IDS = [
  "whole_plant",
  "leaf_upper",
  "leaf_underside",
  "stem_crown",
] as const;

export type GuidedPlantPartId = (typeof GUIDED_PLANT_PART_IDS)[number];

export const PRODUCT_LABEL_PANEL_IDS = [
  "front",
  "directions",
  "safety",
] as const;

export type ProductLabelPanelId = (typeof PRODUCT_LABEL_PANEL_IDS)[number];

export type LiveToolName =
  | "capture_evidence_frame"
  | "stop_camera_scan"
  | "enter_product_help"
  | "capture_product_label"
  | "research_product_label"
  | "calculate_label_mix"
  | "resume_crop_triage"
  | "request_final_triage"
  | "send_case_to_nearest_jta";

export type LiveToolParameterProperty =
  | {
      type: "STRING";
      description: string;
      enum?: readonly string[];
    }
  | {
      type: "NUMBER";
      description: string;
      minimum?: number;
      maximum?: number;
    };

export interface LiveFunctionDeclaration {
  name: LiveToolName;
  description: string;
  behavior: "NON_BLOCKING";
  parameters: {
    type: "OBJECT";
    properties: Record<string, LiveToolParameterProperty>;
    required: readonly string[];
  };
}

export type LiveToolCallHandler = (
  name: LiveToolName,
  args: Record<string, unknown>
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export interface LiveTokenRequestPayload {
  language?: LiveSessionLanguage;
  mode?: "adviser_scribe" | "case_follow_up";
  scribe_context?: string;
  crop?: string;
  area_label?: string;
  resumption_handle?: string;
}

export interface LiveBidiSetupPayload {
  model: `models/${GeminiLiveModelId}`;
  generationConfig: {
    responseModalities: ["AUDIO"];
  };
  systemInstruction: {
    parts: Array<{ text: string }>;
  };
  tools: Array<{
    functionDeclarations: LiveFunctionDeclaration[];
  }>;
  inputAudioTranscription: Record<string, never>;
  outputAudioTranscription: Record<string, never>;
  contextWindowCompression: {
    slidingWindow: Record<string, never>;
  };
  sessionResumption: {
    handle?: string;
  };
}

export interface LiveTokenResponsePayload {
  token: string;
  websocket_url: string;
  model_used: GeminiLiveModelId;
  expires_at: string;
  new_session_expires_at: string;
  setup: LiveBidiSetupPayload;
}
