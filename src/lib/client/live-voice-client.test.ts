import { describe, expect, it, vi } from "vitest";
import {
  arrayBufferToBase64,
  decodeBase64Pcm16ToFloat32,
  LiveVoiceSessionClient,
  resampleFloat32Linear,
  type LiveVoiceAudioAdapter,
  type WebSocketLike,
} from "./live-voice-client";
import type { LiveConnectionState, LiveTokenResponsePayload } from "@/types/live";

class FakeWebSocket implements WebSocketLike {
  public readyState = 0;
  public readonly sentPayloads: Array<Record<string, unknown>> = [];
  private readonly listeners: Record<
    "open" | "message" | "error" | "close",
    Array<(ev: unknown) => void>
  > = {
    open: [],
    message: [],
    error: [],
    close: [],
  };

  public addEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: unknown) => void
  ): void {
    this.listeners[type].push(listener);
  }

  public send(data: string): void {
    this.sentPayloads.push(JSON.parse(data));
  }

  public close(code = 1000, reason = ""): void {
    this.readyState = 3;
    this.emit("close", { code, reason });
  }

  public simulateOpen(): void {
    this.readyState = 1;
    this.emit("open", {});
  }

  public simulateServerJson(payload: Record<string, unknown>): void {
    this.emit("message", { data: JSON.stringify(payload) });
  }

  private emit(
    type: "open" | "message" | "error" | "close",
    event: unknown
  ): void {
    for (const fn of this.listeners[type]) {
      fn(event);
    }
  }
}

function buildSampleTokenResponse(
  handle?: string
): LiveTokenResponsePayload {
  return {
    token: "auth_tokens/ephemeral-voice-token",
    websocket_url:
      "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=auth_tokens%2Fephemeral-voice-token",
    model_used: "gemini-4-live",
    expires_at: "2026-12-17T17:15:00.000Z",
    new_session_expires_at: "2026-12-17T16:47:00.000Z",
    setup: {
      model: "models/gemini-4-live",
      generationConfig: { responseModalities: ["AUDIO"] },
      systemInstruction: { parts: [{ text: "Test voice instruction" }] },
      tools: [
        {
          functionDeclarations: [
            {
              name: "capture_evidence_frame",
              description: "Capture a quality-checked frame.",
              behavior: "NON_BLOCKING",
              parameters: {
                type: "OBJECT",
                properties: {
                  plant_part_id: {
                    type: "STRING",
                    description: "Plant part.",
                  },
                },
                required: ["plant_part_id"],
              },
            },
          ],
        },
      ],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} },
      sessionResumption: handle ? { handle } : {},
    },
  };
}

describe("PCM audio helpers", () => {
  it("encodes and decodes 16-bit signed little-endian PCM accurately and resamples linearly", () => {
    const int16 = new Int16Array([-32768, 0, 16384]);
    const b64 = arrayBufferToBase64(int16.buffer);
    const decoded = decodeBase64Pcm16ToFloat32(b64);

    expect(decoded[0]).toBeCloseTo(-1, 4);
    expect(decoded[1]).toBeCloseTo(0, 4);
    expect(decoded[2]).toBeCloseTo(0.5, 4);

    const upsampled = resampleFloat32Linear(
      new Float32Array([0, 1]),
      24_000,
      48_000
    );
    expect(upsampled.length).toBe(4);
  });
});

describe("LiveVoiceSessionClient", () => {
  it("streams 16 kHz mic audio, plays 24 kHz model audio, emits transcripts, sends audioStreamEnd on mute, and clears playback immediately on barge-in", async () => {
    const micState: { emit?: (b64: string) => void } = {};
    const enqueuedAudio: string[] = [];
    let stopPlaybackCalls = 0;

    const fakeAudio: LiveVoiceAudioAdapter = {
      startMicrophone: vi.fn(async (cb) => {
        micState.emit = cb;
      }),
      stopMicrophone: vi.fn(),
      enqueueModelPcm24k: vi.fn((b64) => {
        enqueuedAudio.push(b64);
      }),
      stopPlaybackQueue: vi.fn(() => {
        stopPlaybackCalls += 1;
      }),
      dispose: vi.fn(),
    };

    const sockets: FakeWebSocket[] = [];
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(buildSampleTokenResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const states: LiveConnectionState[] = [];
    const transcripts: Array<{ speaker: string; text: string }> = [];
    let interruptedCount = 0;

    const client = new LiveVoiceSessionClient(
      {
        onStateChange: (s) => states.push(s),
        onTranscriptChunk: (speaker, text) =>
          transcripts.push({ speaker, text }),
        onInterrupted: () => {
          interruptedCount += 1;
        },
      },
      {
        fetchImpl: fetchMock,
        createWebSocket: () => {
          const ws = new FakeWebSocket();
          sockets.push(ws);
          return ws;
        },
        createAudioAdapter: () => fakeAudio,
      }
    );

    client.injectNonInterruptingContext("22°C, 68% RH (Open-Meteo)");

    await client.connect({
      language: "ne",
      crop: "Tomato",
      areaLabel: "Panchkhal, Kavrepalanchok",
    });

    expect(sockets).toHaveLength(1);
    const ws = sockets[0];
    ws.simulateOpen();
    expect(ws.sentPayloads[0]).toHaveProperty("setup");

    ws.simulateServerJson({ setupComplete: {} });
    await Promise.resolve();
    expect(client.getState()).toBe("connected");

    // Queued non-interrupting local context sent right after setupComplete with turnComplete: false.
    expect(ws.sentPayloads[1]).toEqual({
      clientContent: {
        turns: [
          {
            role: "user",
            parts: [{ text: "[LOCAL CONTEXT] 22°C, 68% RH (Open-Meteo)" }],
          },
        ],
        turnComplete: false,
      },
    });

    // Mic PCM transmission uses realtimeInput.audio (never video/media).
    micState.emit?.("pcm16kBase64Chunk==");
    expect(ws.sentPayloads[2]).toEqual({
      realtimeInput: {
        audio: {
          data: "pcm16kBase64Chunk==",
          mimeType: "audio/pcm;rate=16000",
        },
      },
    });

    expect(
      client.sendVideoFrame("data:image/jpeg;base64,ZmFrZS1qcGVn")
    ).toBe(true);
    expect(
      client.sendVideoFrame("data:image/jpeg;base64,ZmFrZS1qcGVn")
    ).toBe(false);
    expect(ws.sentPayloads[3]).toEqual({
      realtimeInput: {
        video: { data: "ZmFrZS1qcGVn", mimeType: "image/jpeg" },
      },
    });

    // Muting sends Hybrid VAD audioStreamEnd and suppresses subsequent mic chunks.
    client.setMuted(true);
    expect(ws.sentPayloads[4]).toEqual({
      realtimeInput: { audioStreamEnd: true },
    });
    micState.emit?.("ignoredWhileMuted==");
    expect(ws.sentPayloads).toHaveLength(5);

    // Multi-part server event containing audio + inputTranscription + outputTranscription.
    ws.simulateServerJson({
      serverContent: {
        modelTurn: {
          parts: [
            {
              inlineData: {
                mimeType: "audio/pcm;rate=24000",
                data: "model24kAudio==",
              },
            },
          ],
        },
        inputTranscription: { text: "मेरो गोलभेडाको पातमा कालो दाग छ" },
        outputTranscription: { text: "कहिलेदेखि दाग देखिन थाल्यो?" },
      },
    });
    await Promise.resolve();

    expect(enqueuedAudio).toEqual(["model24kAudio=="]);
    expect(transcripts).toEqual([
      { speaker: "farmer", text: "मेरो गोलभेडाको पातमा कालो दाग छ" },
      { speaker: "assistant", text: "कहिलेदेखि दाग देखिन थाल्यो?" },
    ]);

    // Barge-in interruption stops playback queue immediately.
    ws.simulateServerJson({
      serverContent: {
        interrupted: true,
      },
    });
    await Promise.resolve();

    expect(stopPlaybackCalls).toBe(1);
    expect(interruptedCount).toBe(1);
    expect(states).toContain("connected");
  });

  it("executes Live tool calls and returns a correlated tool response", async () => {
    const fakeAudio: LiveVoiceAudioAdapter = {
      startMicrophone: vi.fn(async () => undefined),
      stopMicrophone: vi.fn(),
      enqueueModelPcm24k: vi.fn(),
      stopPlaybackQueue: vi.fn(),
      dispose: vi.fn(),
    };
    const sockets: FakeWebSocket[] = [];
    const client = new LiveVoiceSessionClient(
      {
        onToolCall: vi.fn(async (name, args) => ({
          ok: true,
          name,
          plant_part_id: args.plant_part_id,
        })),
      },
      {
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
          new Response(JSON.stringify(buildSampleTokenResponse()), { status: 200 })
        ),
        createWebSocket: () => {
          const socket = new FakeWebSocket();
          sockets.push(socket);
          return socket;
        },
        createAudioAdapter: () => fakeAudio,
      }
    );

    await client.connect({ language: "en", crop: "Tomato" });
    sockets[0].simulateOpen();
    sockets[0].simulateServerJson({ setupComplete: {} });
    sockets[0].simulateServerJson({
      toolCall: {
        functionCalls: [
          {
            id: "tool-call-1",
            name: "capture_evidence_frame",
            args: { plant_part_id: "leaf_upper" },
          },
        ],
      },
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(sockets[0].sentPayloads.at(-1)).toEqual({
      toolResponse: {
        functionResponses: [
          {
            id: "tool-call-1",
            name: "capture_evidence_frame",
            response: {
              ok: true,
              name: "capture_evidence_frame",
              plant_part_id: "leaf_upper",
            },
          },
        ],
      },
    });
  });

  it("retains sessionResumptionUpdate handle and automatically reconnects when connection drops", async () => {
    const fakeAudio: LiveVoiceAudioAdapter = {
      startMicrophone: vi.fn(async () => undefined),
      stopMicrophone: vi.fn(),
      enqueueModelPcm24k: vi.fn(),
      stopPlaybackQueue: vi.fn(),
      dispose: vi.fn(),
    };

    const sockets: FakeWebSocket[] = [];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(buildSampleTokenResponse()), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify(buildSampleTokenResponse("resumable-handle-999")),
          { status: 200 }
        )
      );

    const client = new LiveVoiceSessionClient(
      {},
      {
        fetchImpl: fetchMock,
        createWebSocket: () => {
          const ws = new FakeWebSocket();
          sockets.push(ws);
          return ws;
        },
        createAudioAdapter: () => fakeAudio,
      }
    );

    await client.connect({
      language: "en",
      crop: "Tomato",
      greetOnConnect: true,
    });
    sockets[0].simulateOpen();
    sockets[0].simulateServerJson({ setupComplete: {} });
    await Promise.resolve();

    // Verify opening greeting prompt is sent once on fresh connect.
    expect(sockets[0].sentPayloads[1]).toEqual({
      realtimeInput: {
        text: "प्राकृतिक र आत्मीय नेपालीमा छोटो अभिवादन गर्नुहोस्, आफूलाई खेती लेन्स भनेर चिनाउनुहोस्, र पहिले किसानलाई कुन बाली लगाउनुभएको छ भनेर सोध्नुहोस्। गोलभेडा वा अरू कुनै बाली हो भनेर अनुमान नगर्नुहोस्। किसानले अंग्रेजीमा बोल्नुभएमा त्यसपछि अंग्रेजीमै जवाफ दिनुहोस्।",
      },
    });

    sockets[0].simulateServerJson({
      sessionResumptionUpdate: {
        resumable: true,
        newHandle: "resumable-handle-999",
      },
    });
    await Promise.resolve();

    expect(client.getResumptionHandle()).toBe("resumable-handle-999");

    // Simulate unexpected network drop -> auto-reconnects using saved resumption handle.
    sockets[0].close(1006, "Network lost");
    await new Promise((r) => setTimeout(r, 10));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondTokenReq = JSON.parse(
      String(fetchMock.mock.calls[1][1]?.body)
    );
    expect(secondTokenReq.resumption_handle).toBe("resumable-handle-999");
    expect(sockets).toHaveLength(2);
  });

  it("surfaces a visible error state when microphone permission is denied", async () => {
    const deniedAudio: LiveVoiceAudioAdapter = {
      startMicrophone: vi.fn(async () => {
        throw new Error("Microphone permission denied by user.");
      }),
      stopMicrophone: vi.fn(),
      enqueueModelPcm24k: vi.fn(),
      stopPlaybackQueue: vi.fn(),
      dispose: vi.fn(),
    };

    let lastError = "";
    const client = new LiveVoiceSessionClient(
      {
        onStateChange: (_state, detail) => {
          if (detail?.error) {
            lastError = detail.error;
          }
        },
      },
      {
        fetchImpl: vi.fn<typeof fetch>(),
        createAudioAdapter: () => deniedAudio,
      }
    );

    await client.connect({ language: "en", crop: "Tomato" });
    expect(client.getState()).toBe("error");
    expect(lastError).toContain("Microphone permission denied");
  });
});
