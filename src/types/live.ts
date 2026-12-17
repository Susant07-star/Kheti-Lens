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

export interface LiveTokenRequestPayload {
  language?: LiveSessionLanguage;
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
