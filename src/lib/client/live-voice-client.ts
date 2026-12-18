import type { GeminiLiveModelId } from "@/lib/server/env";
import type {
  LiveConnectionState,
  LiveSessionLanguage,
  LiveToolCallHandler,
  LiveToolName,
  LiveTokenResponsePayload,
} from "@/types/live";

const INPUT_SAMPLE_RATE = 16_000;
const OUTPUT_SAMPLE_RATE = 24_000;
const MAX_AUTO_RECONNECT_ATTEMPTS = 2;
const MIN_VIDEO_FRAME_INTERVAL_MS = 1_000;

const MIC_PCM_WORKLET_SOURCE = `
class KhetiLensMicPcmProcessor extends AudioWorkletProcessor {
  private hasSentGreetingForCurrentRun = false;

  constructor() {
    super();
    this._targetRate = 16000;
    this._chunkSamples = 1600; // 100 ms at 16 kHz
    this._outBuffer = new Int16Array(this._chunkSamples);
    this._outOffset = 0;
    this._resampleCursor = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }
    const channel = input[0];
    if (!channel || channel.length === 0) {
      return true;
    }

    const ratio = sampleRate / this._targetRate;
    let cursor = this._resampleCursor;

    while (cursor < channel.length) {
      const idx = Math.floor(cursor);
      const frac = cursor - idx;
      const s0 = channel[idx] || 0;
      const s1 = idx + 1 < channel.length ? channel[idx + 1] : s0;
      const sample = s0 + (s1 - s0) * frac;
      const clamped = Math.max(-1, Math.min(1, sample));

      this._outBuffer[this._outOffset++] =
        clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

      if (this._outOffset >= this._chunkSamples) {
        const copy = new Int16Array(this._outBuffer);
        this.port.postMessage(copy.buffer, [copy.buffer]);
        this._outOffset = 0;
      }

      cursor += ratio;
    }

    this._resampleCursor = cursor - channel.length;
    return true;
  }
}

registerProcessor("kheti-lens-mic-pcm", KhetiLensMicPcmProcessor);
`;

export interface LiveVoiceAudioAdapter {
  startMicrophone: (onPcm16kBase64: (base64Pcm: string) => void) => Promise<void>;
  stopMicrophone: () => void;
  enqueueModelPcm24k: (base64Pcm: string) => void;
  stopPlaybackQueue: () => void;
  dispose: () => void;
}

export interface LiveVoiceClientCallbacks {
  onStateChange?: (state: LiveConnectionState, detail?: { modelUsed?: GeminiLiveModelId; error?: string }) => void;
  onTranscriptChunk?: (speaker: "farmer" | "assistant", chunkText: string) => void;
  onTurnBoundary?: () => void;
  onInterrupted?: () => void;
  onToolCall?: LiveToolCallHandler;
}

export interface LiveVoiceConnectParams {
  language: LiveSessionLanguage;
  crop?: string;
  areaLabel?: string;
  initialMuted?: boolean;
  greetOnConnect?: boolean;
  greetingText?: string;
  tokenEndpoint?: string;
  authorizationToken?: string;
  sessionId?: string;
}

export interface WebSocketLike {
  readonly readyState: number;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
  addEventListener: (
    type: "open" | "message" | "error" | "close",
    listener: (event: unknown) => void
  ) => void;
}

export interface LiveVoiceClientDependencies {
  fetchImpl?: typeof fetch;
  createWebSocket?: (url: string) => WebSocketLike;
  createAudioAdapter?: () => LiveVoiceAudioAdapter;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function decodeBase64Pcm16ToFloat32(base64Pcm: string): Float32Array {
  const binary = atob(base64Pcm);
  const sampleCount = Math.floor(binary.length / 2);
  const floatSamples = new Float32Array(sampleCount);

  for (let i = 0; i < sampleCount; i++) {
    const lo = binary.charCodeAt(i * 2);
    const hi = binary.charCodeAt(i * 2 + 1);
    let int16 = (hi << 8) | lo;
    if (int16 >= 0x8000) {
      int16 -= 0x10000;
    }
    floatSamples[i] = int16 / 32768;
  }

  return floatSamples;
}

export function resampleFloat32Linear(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || samples.length === 0) {
    return samples;
  }

  const ratio = fromRate / toRate;
  const outputLength = Math.max(1, Math.round(samples.length / ratio));
  const output = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = samples[Math.min(idx, samples.length - 1)];
    const s1 = samples[Math.min(idx + 1, samples.length - 1)];
    output[i] = s0 + (s1 - s0) * frac;
  }

  return output;
}

export function createBrowserLiveVoiceAudioAdapter(): LiveVoiceAudioAdapter {
  let micStream: MediaStream | null = null;
  let inputCtx: AudioContext | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let workletNode: AudioWorkletNode | null = null;
  let fallbackProcessorNode: ScriptProcessorNode | null = null;
  let muteGainNode: GainNode | null = null;

  let playbackCtx: AudioContext | null = null;
  let nextPlayTime = 0;
  const scheduledSources = new Set<AudioBufferSourceNode>();

  function getAudioContextConstructor(): typeof AudioContext {
    return (
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext
    );
  }

  function ensurePlaybackContext(): AudioContext {
    if (!playbackCtx || playbackCtx.state === "closed") {
      const AudioCtx = getAudioContextConstructor();
      // Use the OS audio device's native sample rate so Windows WASAPI / mobile mixers never stall.
      playbackCtx = new AudioCtx();
      nextPlayTime = 0;
    }

    if (playbackCtx.state === "suspended") {
      void playbackCtx.resume().catch(() => undefined);
    }

    return playbackCtx;
  }

  function stopMicrophone() {
    if (workletNode) {
      workletNode.port.onmessage = null;
      workletNode.disconnect();
      workletNode = null;
    }
    if (fallbackProcessorNode) {
      fallbackProcessorNode.onaudioprocess = null;
      fallbackProcessorNode.disconnect();
      fallbackProcessorNode = null;
    }
    if (sourceNode) {
      sourceNode.disconnect();
      sourceNode = null;
    }
    if (muteGainNode) {
      muteGainNode.disconnect();
      muteGainNode = null;
    }
    if (micStream) {
      micStream.getTracks().forEach((track) => track.stop());
      micStream = null;
    }
    if (inputCtx && inputCtx.state !== "closed") {
      void inputCtx.close().catch(() => undefined);
    }
    inputCtx = null;
  }

  function stopPlaybackQueue() {
    for (const src of scheduledSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Source may have already finished playback.
      }
    }
    scheduledSources.clear();
    nextPlayTime = 0;
  }

  async function attachAudioWorkletOrFallback(
    ctx: AudioContext,
    src: MediaStreamAudioSourceNode,
    sink: GainNode,
    onPcm16kBase64: (base64Pcm: string) => void
  ): Promise<void> {
    if (ctx.audioWorklet) {
      let moduleLoaded = false;
      try {
        await ctx.audioWorklet.addModule("/mic-pcm-worklet.js");
        moduleLoaded = true;
      } catch {
        const blobUrl = URL.createObjectURL(
          new Blob([MIC_PCM_WORKLET_SOURCE], { type: "application/javascript" })
        );
        try {
          await ctx.audioWorklet.addModule(blobUrl);
          moduleLoaded = true;
        } catch {
          moduleLoaded = false;
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      }

      if (moduleLoaded) {
        workletNode = new AudioWorkletNode(ctx, "kheti-lens-mic-pcm");
        workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
          if (event.data && event.data.byteLength > 0) {
            onPcm16kBase64(arrayBufferToBase64(event.data));
          }
        };
        src.connect(workletNode);
        workletNode.connect(sink);
        return;
      }
    }

    // Fallback when a strict browser shield/extension blocks AudioWorklet modules.
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    fallbackProcessorNode = processor;
    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      const input = event.inputBuffer.getChannelData(0);
      if (!input || input.length === 0) {
        return;
      }
      const downsampled = resampleFloat32Linear(
        input,
        ctx.sampleRate,
        INPUT_SAMPLE_RATE
      );
      const pcm16 = new Int16Array(downsampled.length);
      for (let i = 0; i < downsampled.length; i++) {
        const clamped = Math.max(-1, Math.min(1, downsampled[i]));
        pcm16[i] =
          clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
      }
      onPcm16kBase64(arrayBufferToBase64(pcm16.buffer));
    };
    src.connect(processor);
    processor.connect(sink);
  }

  async function startMicrophone(onPcm16kBase64: (base64Pcm: string) => void) {
    stopMicrophone();

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      throw new Error(
        "Microphone access is unavailable in this browser (HTTPS or localhost is required)."
      );
    }

    // Unlock playback AudioContext inside the same user-initiated start flow.
    ensurePlaybackContext();

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    micStream = stream;

    const AudioCtx = getAudioContextConstructor();
    // Keep inputCtx at the OS microphone's native sampleRate (e.g. 48000 Hz) so
    // createMediaStreamSource never mismatches hardware tracks; the worklet resamples to 16 kHz.
    inputCtx = new AudioCtx();

    if (inputCtx.state === "suspended") {
      await inputCtx.resume();
    }

    sourceNode = inputCtx.createMediaStreamSource(stream);
    muteGainNode = inputCtx.createGain();
    muteGainNode.gain.value = 0;

    await attachAudioWorkletOrFallback(
      inputCtx,
      sourceNode,
      muteGainNode,
      onPcm16kBase64
    );

    muteGainNode.connect(inputCtx.destination);
  }

  function enqueueModelPcm24k(base64Pcm: string) {
    if (!base64Pcm) {
      return;
    }

    const ctx = ensurePlaybackContext();
    const raw24k = decodeBase64Pcm16ToFloat32(base64Pcm);
    if (raw24k.length === 0) {
      return;
    }

    let audioBuffer: AudioBuffer;
    if (ctx.sampleRate === OUTPUT_SAMPLE_RATE) {
      audioBuffer = ctx.createBuffer(1, raw24k.length, OUTPUT_SAMPLE_RATE);
      audioBuffer.getChannelData(0).set(raw24k);
    } else {
      const adapted = resampleFloat32Linear(
        raw24k,
        OUTPUT_SAMPLE_RATE,
        ctx.sampleRate
      );
      audioBuffer = ctx.createBuffer(1, adapted.length, ctx.sampleRate);
      audioBuffer.getChannelData(0).set(adapted);
    }

    const bufferSource = ctx.createBufferSource();
    bufferSource.buffer = audioBuffer;
    bufferSource.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime + 0.01, nextPlayTime);
    nextPlayTime = startTime + audioBuffer.duration;

    scheduledSources.add(bufferSource);
    bufferSource.onended = () => {
      scheduledSources.delete(bufferSource);
    };

    bufferSource.start(startTime);
  }

  function dispose() {
    stopMicrophone();
    stopPlaybackQueue();
    if (playbackCtx && playbackCtx.state !== "closed") {
      void playbackCtx.close().catch(() => undefined);
    }
    playbackCtx = null;
  }

  return {
    startMicrophone,
    stopMicrophone,
    enqueueModelPcm24k,
    stopPlaybackQueue,
    dispose,
  };
}

const WS_OPEN = 1;

export class LiveVoiceSessionClient {
  private readonly fetchImpl: typeof fetch;
  private readonly createWebSocket: (url: string) => WebSocketLike;
  private readonly createAudioAdapter: () => LiveVoiceAudioAdapter;
  private readonly callbacks: LiveVoiceClientCallbacks;

  private ws: WebSocketLike | null = null;
  private audioAdapter: LiveVoiceAudioAdapter | null = null;
  private state: LiveConnectionState = "idle";
  private modelUsed: GeminiLiveModelId | undefined;
  private muted = false;
  private setupComplete = false;
  private intentionalClose = false;
  private resumptionHandle: string | undefined;
  private reconnectAttempts = 0;
  private lastConnectParams: LiveVoiceConnectParams | null = null;
  private pendingContextSummaries: string[] = [];
  private lastVideoFrameAt = 0;

  private hasSentGreetingForCurrentRun = false;

  constructor(
    callbacks: LiveVoiceClientCallbacks = {},
    deps: LiveVoiceClientDependencies = {}
  ) {
    this.callbacks = callbacks;
    this.fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.createWebSocket =
      deps.createWebSocket ?? ((url: string) => new WebSocket(url));
    this.createAudioAdapter =
      deps.createAudioAdapter ?? createBrowserLiveVoiceAudioAdapter;
  }

  public getState(): LiveConnectionState {
    return this.state;
  }

  public getModelUsed(): GeminiLiveModelId | undefined {
    return this.modelUsed;
  }

  public getResumptionHandle(): string | undefined {
    return this.resumptionHandle;
  }

  public async connect(params: LiveVoiceConnectParams): Promise<void> {
    this.intentionalClose = false;
    this.reconnectAttempts = 0;
    this.resumptionHandle = undefined;
    this.hasSentGreetingForCurrentRun = false;
    this.lastConnectParams = { ...params };
    this.muted = Boolean(params.initialMuted);

    await this.establishSession(false);
  }

  public async reconnectManual(): Promise<void> {
    if (!this.lastConnectParams) {
      return;
    }
    this.intentionalClose = false;
    this.reconnectAttempts = 0;
    await this.establishSession(Boolean(this.resumptionHandle));
  }

  public setMuted(nextMuted: boolean): void {
    const wasMuted = this.muted;
    this.muted = nextMuted;

    // Hybrid VAD: notify Live server when microphone stream pauses so turn closes cleanly.
    if (!wasMuted && nextMuted && this.isReadyToSend()) {
      this.sendJson({
        realtimeInput: {
          audioStreamEnd: true,
        },
      });
    }
  }

  public sendTextMessage(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed || !this.isReadyToSend()) {
      return false;
    }

    this.sendJson({
      realtimeInput: {
        text: trimmed,
      },
    });
    return true;
  }

  public sendVideoFrame(jpegDataUrl: string): boolean {
    const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(jpegDataUrl);
    const now = Date.now();
    if (
      !match ||
      !this.isReadyToSend() ||
      now - this.lastVideoFrameAt < MIN_VIDEO_FRAME_INTERVAL_MS
    ) {
      return false;
    }

    this.sendJson({
      realtimeInput: {
        video: {
          data: match[1],
          mimeType: "image/jpeg",
        },
      },
    });
    this.lastVideoFrameAt = now;
    return true;
  }

  /**
   * Injects concise source-labeled local research context without interrupting active speech.
   */
  public injectNonInterruptingContext(summary: string): void {
    const trimmed = summary.trim();
    if (!trimmed) {
      return;
    }

    if (!this.isReadyToSend()) {
      this.pendingContextSummaries.push(trimmed);
      return;
    }

    this.sendJson({
      clientContent: {
        turns: [
          {
            role: "user",
            parts: [{ text: `[LOCAL CONTEXT] ${trimmed}` }],
          },
        ],
        turnComplete: false,
      },
    });
  }

  public disconnect(): void {
    this.intentionalClose = true;
    this.setupComplete = false;
    this.pendingContextSummaries = [];
    this.lastVideoFrameAt = 0;

    if (this.ws) {
      const activeSocket = this.ws;
      this.ws = null;
      try {
        activeSocket.close(1000, "Client ended voice session");
      } catch {
        // Ignore close errors.
      }
    }

    if (this.audioAdapter) {
      this.audioAdapter.dispose();
      this.audioAdapter = null;
    }

    this.updateState("disconnected");
  }

  private isReadyToSend(): boolean {
    return Boolean(this.ws && this.ws.readyState === WS_OPEN && this.setupComplete);
  }

  private sendJson(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WS_OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private updateState(
    nextState: LiveConnectionState,
    detail?: { error?: string }
  ): void {
    this.state = nextState;
    this.callbacks.onStateChange?.(nextState, {
      modelUsed: this.modelUsed,
      error: detail?.error,
    });
  }

  private async establishSession(isResuming: boolean): Promise<void> {
    if (!this.lastConnectParams) {
      return;
    }

    if (this.ws) {
      const previousSocket = this.ws;
      this.ws = null;
      try {
        if (previousSocket.readyState === 0 || previousSocket.readyState === WS_OPEN) {
          previousSocket.close(1000, "Replacing Live socket");
        }
      } catch {
        // Ignore close errors.
      }
    }

    this.setupComplete = false;
    this.updateState(isResuming ? "reconnecting" : "provisioning_token");

    if (!this.audioAdapter) {
      this.audioAdapter = this.createAudioAdapter();
      try {
        await this.audioAdapter.startMicrophone((base64Pcm) => {
          if (!this.muted && this.isReadyToSend()) {
            this.sendJson({
              realtimeInput: {
                audio: {
                  data: base64Pcm,
                  mimeType: "audio/pcm;rate=16000",
                },
              },
            });
          }
        });
      } catch (micError) {
        this.audioAdapter.dispose();
        this.audioAdapter = null;
        const message =
          micError instanceof Error
            ? micError.message
            : "Microphone permission was declined.";
        this.updateState("error", { error: message });
        return;
      }
    }

    let tokenPayload: LiveTokenResponsePayload;
    try {
      const response = await this.fetchImpl(this.lastConnectParams.tokenEndpoint ?? "/api/live/token", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.lastConnectParams.authorizationToken
            ? { Authorization: `Bearer ${this.lastConnectParams.authorizationToken}` }
            : {}),
        },
        body: JSON.stringify({
          language: this.lastConnectParams.language,
          crop: this.lastConnectParams.crop,
          area_label: this.lastConnectParams.areaLabel,
          session_id: this.lastConnectParams.sessionId,
          resumption_handle: isResuming ? this.resumptionHandle : undefined,
        }),
      });

      const body: unknown = await response.json().catch(() => null);
      if (!response.ok || !isRecord(body) || typeof body.websocket_url !== "string") {
        const errMsg =
          isRecord(body) && typeof body.error === "string"
            ? body.error
            : `Live token endpoint returned HTTP ${response.status}.`;
        throw new Error(errMsg);
      }

      tokenPayload = body as unknown as LiveTokenResponsePayload;
    } catch (tokenError) {
      const message =
        tokenError instanceof Error
          ? tokenError.message
          : "Could not obtain short-lived Gemini Live token.";
      this.updateState("error", { error: message });
      return;
    }

    if (this.intentionalClose) {
      return;
    }

    this.modelUsed = tokenPayload.model_used;
    this.updateState(isResuming ? "reconnecting" : "connecting");

    let socket: WebSocketLike;
    try {
      socket = this.createWebSocket(tokenPayload.websocket_url);
    } catch (wsError) {
      const message =
        wsError instanceof Error
          ? wsError.message
          : "Failed to open Gemini Live WebSocket.";
      this.updateState("error", { error: message });
      return;
    }

    this.ws = socket;

    socket.addEventListener("open", () => {
      if (this.ws !== socket || this.intentionalClose) {
        return;
      }
      this.sendJson({ setup: tokenPayload.setup });
    });

    socket.addEventListener("message", (event: unknown) => {
      if (this.ws !== socket || this.intentionalClose) {
        return;
      }
      void this.handleRawSocketMessage(event);
    });

    socket.addEventListener("error", () => {
      if (this.ws !== socket || this.intentionalClose) {
        return;
      }
      // The subsequent close event drives bounded resumption or surfaces a visible error.
    });

    socket.addEventListener("close", (event: unknown) => {
      if (this.ws !== socket || this.intentionalClose) {
        return;
      }

      this.setupComplete = false;
      const closeCode =
        isRecord(event) && typeof event.code === "number" ? event.code : 1006;
      const closeReason =
        isRecord(event) && typeof event.reason === "string" && event.reason.trim()
          ? event.reason.trim()
          : `Live connection closed (code ${closeCode}).`;

      if (
        this.resumptionHandle &&
        this.reconnectAttempts < MAX_AUTO_RECONNECT_ATTEMPTS
      ) {
        this.reconnectAttempts += 1;
        void this.establishSession(true);
        return;
      }

      this.updateState("error", { error: closeReason });
    });
  }

  private async handleRawSocketMessage(event: unknown): Promise<void> {
    if (!isRecord(event)) {
      return;
    }

    let jsonText = "";
    const rawData = event.data;
    if (typeof rawData === "string") {
      jsonText = rawData;
    } else if (typeof Blob !== "undefined" && rawData instanceof Blob) {
      jsonText = await rawData.text();
    } else if (rawData instanceof ArrayBuffer) {
      jsonText = new TextDecoder().decode(rawData);
    } else {
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      return;
    }

    if (!isRecord(parsed)) {
      return;
    }

    if ("setupComplete" in parsed) {
      this.setupComplete = true;
      this.reconnectAttempts = 0;
      this.updateState("connected");

      if (this.pendingContextSummaries.length > 0) {
        const queued = [...this.pendingContextSummaries];
        this.pendingContextSummaries = [];
        for (const summary of queued) {
          this.injectNonInterruptingContext(summary);
        }
      }

      if (
        this.lastConnectParams?.greetOnConnect &&
        !this.hasSentGreetingForCurrentRun
      ) {
        this.hasSentGreetingForCurrentRun = true;
        const greetingPrompt = this.lastConnectParams.greetingText ??
          "प्राकृतिक र आत्मीय नेपालीमा छोटो अभिवादन गर्नुहोस्, आफूलाई खेती लेन्स भनेर चिनाउनुहोस्, र पहिले किसानलाई कुन बाली लगाउनुभएको छ भनेर सोध्नुहोस्। गोलभेडा वा अरू कुनै बाली हो भनेर अनुमान नगर्नुहोस्। किसानले अंग्रेजीमा बोल्नुभएमा त्यसपछि अंग्रेजीमै जवाफ दिनुहोस्।";
        this.sendJson({
          realtimeInput: {
            text: greetingPrompt,
          },
        });
      }
    }

    // Retain server session-resumption handle for seamless reconnects.
    if (isRecord(parsed.sessionResumptionUpdate)) {
      const update = parsed.sessionResumptionUpdate;
      if (
        update.resumable === true &&
        typeof update.newHandle === "string" &&
        update.newHandle.trim().length > 0
      ) {
        this.resumptionHandle = update.newHandle.trim();
      }
    }

    // Handle impending server disconnect (GoAway) by proactively resuming when a handle exists.
    if ("goAway" in parsed && this.resumptionHandle && !this.intentionalClose) {
      if (this.reconnectAttempts < MAX_AUTO_RECONNECT_ATTEMPTS) {
        this.reconnectAttempts += 1;
        void this.establishSession(true);
        return;
      }
    }

    if (isRecord(parsed.serverContent)) {
      this.processServerContent(parsed.serverContent);
    }

    if (isRecord(parsed.toolCall)) {
      void this.processToolCall(parsed.toolCall);
    }
  }

  private async processToolCall(toolCall: Record<string, unknown>): Promise<void> {
    if (!Array.isArray(toolCall.functionCalls)) return;

    const functionResponses: Array<{
      id?: string;
      name: string;
      response: Record<string, unknown>;
    }> = [];

    for (const call of toolCall.functionCalls) {
      if (!isRecord(call) || typeof call.name !== "string") continue;
      const callId = typeof call.id === "string" ? call.id : undefined;
      const args = isRecord(call.args) ? call.args : {};
      let response: Record<string, unknown>;

      try {
        response = this.callbacks.onToolCall
          ? await this.callbacks.onToolCall(call.name as LiveToolName, args)
          : { ok: false, error: "Camera scan controls are unavailable." };
      } catch (error) {
        response = {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : "Camera tool action failed.",
        };
      }

      functionResponses.push({
        ...(callId ? { id: callId } : {}),
        name: call.name,
        response,
      });
    }

    if (functionResponses.length > 0) {
      this.sendJson({ toolResponse: { functionResponses } });
    }
  }

  private processServerContent(serverContent: Record<string, unknown>): void {
    // 1. Immediate barge-in interruption: clear all queued/playing 24 kHz model audio at once.
    if (serverContent.interrupted === true) {
      this.audioAdapter?.stopPlaybackQueue();
      this.callbacks.onInterrupted?.();
      this.callbacks.onTurnBoundary?.();
    }

    // 2. Process ALL parts in modelTurn so audio and transcripts in the same event are never dropped.
    if (
      isRecord(serverContent.modelTurn) &&
      Array.isArray(serverContent.modelTurn.parts)
    ) {
      for (const part of serverContent.modelTurn.parts) {
        if (!isRecord(part) || !isRecord(part.inlineData)) {
          continue;
        }
        const mimeType =
          typeof part.inlineData.mimeType === "string"
            ? part.inlineData.mimeType
            : "audio/pcm";
        const data =
          typeof part.inlineData.data === "string" ? part.inlineData.data : "";

        if (data && mimeType.startsWith("audio/pcm")) {
          this.audioAdapter?.enqueueModelPcm24k(data);
        }
      }
    }

    // 3. Input and output audio transcriptions.
    if (
      isRecord(serverContent.inputTranscription) &&
      typeof serverContent.inputTranscription.text === "string" &&
      serverContent.inputTranscription.text.length > 0
    ) {
      this.callbacks.onTranscriptChunk?.(
        "farmer",
        serverContent.inputTranscription.text
      );
    }

    if (
      isRecord(serverContent.outputTranscription) &&
      typeof serverContent.outputTranscription.text === "string" &&
      serverContent.outputTranscription.text.length > 0
    ) {
      this.callbacks.onTranscriptChunk?.(
        "assistant",
        serverContent.outputTranscription.text
      );
    }

    if (serverContent.turnComplete === true) {
      this.callbacks.onTurnBoundary?.();
    }
  }
}
