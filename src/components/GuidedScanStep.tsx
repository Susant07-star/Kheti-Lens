"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Camera,
  Check,
  Gauge,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  X,
} from "lucide-react";
import { t } from "@/data/i18n";
import { PILOT_CROP } from "@/data/pilot-crop";
import {
  evaluateImageFile,
  grabVideoFrameCanvas,
  runGuidedCaptureWindow,
} from "@/lib/image-quality";
import {
  GUIDED_PLANT_PART_IDS,
  PRODUCT_LABEL_PANEL_IDS,
  type LiveConnectionState,
  type LiveToolCallHandler,
  type ProductLabelPanelId,
} from "@/types/live";
import type { CapturedEvidenceFrame, Language } from "@/types/ui";

interface GuidedScanStepProps {
  language: Language;
  productHelpMode: boolean;
  lowBandwidth: boolean;
  micMuted: boolean;
  liveState: LiveConnectionState;
  liveModelUsed: string | null;
  liveError: string | null;
  latestTranscriptText: string | null;
  evidenceFrames: CapturedEvidenceFrame[];
  onStartLiveVoice: () => void;
  onReconnectLiveVoice: () => void;
  onToggleLowBandwidth: () => void;
  onToggleMute: () => void;
  onFrameCaptured: (frame: CapturedEvidenceFrame) => void;
  onProductLabelPanelCaptured: (panel: ProductLabelPanelId) => void;
  onSendVideoFrame: (jpegDataUrl: string) => boolean;
  onRegisterLiveToolHandler: (handler: LiveToolCallHandler | null) => void;
  onDeleteFrame: (frameId: string) => void;
  onStopVisualScan: () => void;
}

export function GuidedScanStep({
  language,
  productHelpMode,
  lowBandwidth,
  micMuted,
  liveState,
  liveModelUsed,
  liveError,
  latestTranscriptText,
  evidenceFrames,
  onStartLiveVoice,
  onReconnectLiveVoice,
  onToggleLowBandwidth,
  onToggleMute,
  onFrameCaptured,
  onProductLabelPanelCaptured,
  onSendVideoFrame,
  onRegisterLiveToolHandler,
  onDeleteFrame,
  onStopVisualScan,
}: GuidedScanStepProps) {
  const copy = t(language);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [selectedGuideId, setSelectedGuideId] = useState<string>(
    PILOT_CROP.guidedViews[0].id
  );
  const [captureProgress, setCaptureProgress] = useState<number | null>(null);
  const [selectedLabelPanel, setSelectedLabelPanel] =
    useState<ProductLabelPanelId>("front");
  const [toast, setToast] = useState<{ passed: boolean; text: string } | null>(
    null
  );

  const activeGuide =
    PILOT_CROP.guidedViews.find((g) => g.id === selectedGuideId) ||
    PILOT_CROP.guidedViews[0];

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
  }, []);

  const sendLabelImageToLive = useCallback(
    async (dataUrl: string): Promise<boolean> => {
      const deadline = Date.now() + 3_000;
      while (Date.now() < deadline) {
        if (onSendVideoFrame(dataUrl)) return true;
        await new Promise((resolve) => setTimeout(resolve, 125));
      }
      return false;
    },
    [cameraActive, onSendVideoFrame]
  );

  const captureProductLabelPanel = useCallback(
    async (panel: ProductLabelPanelId): Promise<Record<string, unknown>> => {
      const video = videoRef.current;
      if (!cameraActive || !video || captureProgress !== null) {
        return { ok: false, error: "Camera scan is not active." };
      }

      setSelectedLabelPanel(panel);
      if (panel === "front") onProductLabelPanelCaptured(panel);
      setCaptureProgress(10);
      let result: Awaited<ReturnType<typeof runGuidedCaptureWindow>>;
      try {
        result = await runGuidedCaptureWindow(video, {
          durationMs: 1_500,
          sampleIntervalMs: 250,
          jpegQuality: lowBandwidth ? 0.78 : 0.9,
          onProgress: (progress) => setCaptureProgress(progress),
        });
      } finally {
        setCaptureProgress(null);
      }
      if (!result.passed || !result.dataUrl) {
        setToast({
          passed: false,
          text: language === "ne" ? result.quality.reasonNe : result.quality.reasonEn,
        });
        return {
          ok: false,
          error: result.quality.reasonEn,
          retry_with_better_lighting_or_focus: true,
        };
      }

      if (!(await sendLabelImageToLive(result.dataUrl))) {
        return {
          ok: false,
          error: "Could not send the clear label image to Live. Keep the camera open and retry.",
        };
      }
      setToast({
        passed: true,
        text: language === "ne" ? "लेबलको स्पष्ट फोटो AI मा पठाइयो ✓" : "Clear label photo sent to Live ✓",
      });
      onProductLabelPanelCaptured(panel);
      return {
        ok: true,
        panel,
        image_sent_to_live: true,
        quality_check: "blur_and_brightness_passed; text_legibility_still_requires_model_review",
        stored_as_crop_evidence: false,
      };
    },
    [cameraActive, captureProgress, language, lowBandwidth, onProductLabelPanelCaptured, sendLabelImageToLive]
  );

  const handleLiveToolCall = useCallback<LiveToolCallHandler>(
    async (name, args) => {
      if (name === "stop_camera_scan") {
        stopCamera();
        onStopVisualScan();
        return { ok: true, camera_active: false };
      }
      if (name === "capture_product_label") {
        const panel = args.panel;
        if (
          typeof panel !== "string" ||
          !PRODUCT_LABEL_PANEL_IDS.includes(
            panel as (typeof PRODUCT_LABEL_PANEL_IDS)[number]
          )
        ) {
          return { ok: false, error: "Requested label panel is invalid." };
        }
        return captureProductLabelPanel(
          panel as (typeof PRODUCT_LABEL_PANEL_IDS)[number]
        );
      }
      if (productHelpMode && name === "capture_evidence_frame") {
        return {
          ok: false,
          error: "Product-help mode is active. Capture product label panels only.",
        };
      }
      if (name !== "capture_evidence_frame") {
        return { ok: false, error: "Unsupported camera action." };
      }

      const requestedPart = args.plant_part_id;
      if (
        typeof requestedPart !== "string" ||
        !GUIDED_PLANT_PART_IDS.includes(
          requestedPart as (typeof GUIDED_PLANT_PART_IDS)[number]
        )
      ) {
        return { ok: false, error: "Requested plant view is invalid." };
      }
      const guide = PILOT_CROP.guidedViews.find(
        (view) => view.id === requestedPart
      );
      if (!cameraActive || !videoRef.current || !guide || captureProgress !== null) {
        return { ok: false, error: "Camera scan is not active." };
      }
      if (evidenceFrames.length >= 6) {
        return {
          ok: false,
          error: "Evidence frame limit reached.",
          frame_limit_reached: true,
          call_stop_camera_scan: true,
        };
      }

      setSelectedGuideId(guide.id);
      setCaptureProgress(10);
      let result: Awaited<ReturnType<typeof runGuidedCaptureWindow>>;
      try {
        result = await runGuidedCaptureWindow(videoRef.current, {
          jpegQuality: lowBandwidth ? 0.65 : 0.84,
          onProgress: setCaptureProgress,
        });
      } finally {
        setCaptureProgress(null);
      }
      if (!result.passed || !result.dataUrl) {
        setToast({
          passed: false,
          text: language === "ne" ? result.quality.reasonNe : result.quality.reasonEn,
        });
        return { ok: false, error: result.quality.reasonEn };
      }

      onFrameCaptured({
        id: `live-cap-${Date.now().toString(36)}`,
        dataUrl: result.dataUrl,
        capturedAt: new Date().toISOString(),
        requestedPart: guide.id,
        note: guide.labelEn,
        quality: result.quality,
        source: "GUIDED_AUTO_WINDOW",
      });
      const passingViewIds = new Set(
        evidenceFrames
          .filter(
            (frame) =>
              frame.source === "GUIDED_AUTO_WINDOW" && frame.quality.passed
          )
          .map((frame) => frame.requestedPart)
      );
      passingViewIds.add(guide.id);
      const acceptedFrameCount = evidenceFrames.length + 1;
      setToast({ passed: true, text: language === "ne" ? "स्पष्ट फोटो कैद भयो ✓" : "Clear view captured ✓" });
      return {
        ok: true,
        plant_part_id: guide.id,
        quality_check: "passed",
        accepted_frame_count: acceptedFrameCount,
        distinct_passing_view_count: passingViewIds.size,
        minimum_distinct_passing_views: 2,
        frame_limit_reached: acceptedFrameCount >= 6,
      };
    },
    [
      captureProgress,
      captureProductLabelPanel,
      evidenceFrames,
      language,
      lowBandwidth,
      onFrameCaptured,
      onSendVideoFrame,
      onStopVisualScan,
      productHelpMode,
      stopCamera,
    ]
  );

  useEffect(() => {
    onRegisterLiveToolHandler(handleLiveToolCall);
    return () => onRegisterLiveToolHandler(null);
  }, [handleLiveToolCall, onRegisterLiveToolHandler]);

  useEffect(() => {
    let cancelled = false;

    async function startCamera() {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        if (!cancelled) {
          setCameraError(
            language === "ne"
              ? "क्यामेरा उपलब्ध छैन — तल अपलोड थिच्नुहोस्"
              : "Camera unavailable — tap Upload below"
          );
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: lowBandwidth ? 640 : 1280 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraActive(true);
        setCameraError(null);
      } catch {
        if (!cancelled) {
          setCameraActive(false);
          setCameraError(
            language === "ne"
              ? "क्यामेरा अनुमति मिलेन — तल अपलोड थिच्नुहोस्"
              : "Camera permission declined — tap Upload below"
          );
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
      setCameraActive(false);
    };
  }, [language, lowBandwidth, stopCamera]);

  useEffect(() => {
    if (!cameraActive) return;
    const interval = window.setInterval(() => {
      const video = videoRef.current;
      if (!video) return;
      const canvas = grabVideoFrameCanvas(video, 640);
      if (canvas) onSendVideoFrame(canvas.toDataURL("image/jpeg", 0.55));
    }, 1_000);
    return () => window.clearInterval(interval);
  }, [cameraActive, onSendVideoFrame]);

  const handleEndScan = () => {
    stopCamera();
    onStopVisualScan();
  };

  const handleGuidedCapture = async () => {
    if (!videoRef.current || captureProgress !== null || evidenceFrames.length >= 6) {
      return;
    }
    setToast(null);
    setCaptureProgress(10);

    try {
      const result = await runGuidedCaptureWindow(videoRef.current, {
        jpegQuality: lowBandwidth ? 0.65 : 0.84,
        onProgress: (pct) => setCaptureProgress(pct),
      });

      if (!result.passed || !result.dataUrl) {
        setToast({
          passed: false,
          text:
            language === "ne"
              ? result.quality.reasonNe
              : result.quality.reasonEn,
        });
        return;
      }

      onFrameCaptured({
        id: `cap-${Date.now().toString(36)}`,
        dataUrl: result.dataUrl,
        capturedAt: new Date().toISOString(),
        requestedPart: activeGuide.id,
        note: activeGuide.labelEn,
        quality: result.quality,
        source: "GUIDED_AUTO_WINDOW",
      });
      setToast({
        passed: true,
        text:
          language === "ne" ? "स्पष्ट फोटो कैद भयो ✓" : "Clear view captured ✓",
      });
    } finally {
      setCaptureProgress(null);
    }
  };

  const handleManualPhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || (!productHelpMode && evidenceFrames.length >= 6)) return;

    try {
      const { dataUrl, quality } = await evaluateImageFile(file);
      if (!quality.passed) {
        setToast({
          passed: false,
          text: language === "ne" ? quality.reasonNe : quality.reasonEn,
        });
        return;
      }
      if (productHelpMode) {
        if (!(await sendLabelImageToLive(dataUrl))) {
          setToast({
            passed: false,
            text: language === "ne"
              ? "तस्बिर Live मा पठाउन सकिएन। जडान जाँचेर फेरि प्रयास गर्नुहोस्।"
              : "Could not send the label photo to Live. Check the connection and retry.",
          });
          return;
        }
        setToast({
          passed: true,
          text: language === "ne" ? "लेबलको फोटो Live मा पठाइयो ✓" : "Label photo sent to Live ✓",
        });
        onProductLabelPanelCaptured(selectedLabelPanel);
        return;
      }
      onFrameCaptured({
        id: `upl-${Date.now().toString(36)}`,
        dataUrl,
        capturedAt: new Date().toISOString(),
        requestedPart: activeGuide.id,
        note: activeGuide.labelEn,
        quality,
        source: "MANUAL_ASSISTED",
      });
      setToast({
        passed: true,
        text:
          language === "ne" ? "स्पष्ट फोटो थपियो ✓" : "Clear photo added ✓",
      });
    } catch {
      setToast({
        passed: false,
        text: language === "ne" ? "फोटो पढ्न सकिएन" : "Could not read image",
      });
    }
  };

  const isLiveConnecting =
    liveState === "provisioning_token" ||
    liveState === "connecting" ||
    liveState === "reconnecting";
  const isLiveConnected = liveState === "connected";

  return (
    <div className="space-y-3.5">
      {/* Live voice and guided camera scan status */}
      <div className="rounded-2xl bg-[#0F3D2E] px-3.5 py-2.5 text-white shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            {isLiveConnected ? (
              <span className="relative flex h-2.5 w-2.5 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
              </span>
            ) : isLiveConnecting ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-300" />
            ) : (
              <Radio className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
            )}
            <span className="truncate font-bold">
              {isLiveConnected
                ? language === "ne"
                  ? `Gemini Live आवाज सक्रिय (${liveModelUsed ?? "Live"})`
                  : `Gemini Live Voice Active (${liveModelUsed ?? "Live"})`
                : isLiveConnecting
                  ? language === "ne"
                    ? "Gemini Live आवाज जोडिँदै..."
                    : "Connecting Gemini Live Voice..."
                  : language === "ne"
                    ? "Gemini Live आवाज बन्द छ"
                    : "Gemini Live Voice Idle"}
            </span>
          </div>

          {!isLiveConnected && (
            <button
              type="button"
              disabled={isLiveConnecting}
              onClick={
                liveState === "error" ? onReconnectLiveVoice : onStartLiveVoice
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-400 px-2.5 py-1 text-[11px] font-extrabold text-[#0F3D2E] disabled:opacity-50"
            >
              {liveState === "error" && <RefreshCw className="h-3 w-3" />}
              {liveState === "error"
                ? language === "ne"
                  ? "पुनः जोड्नुहोस्"
                  : "Retry Voice"
                : language === "ne"
                  ? "आवाज सुरु"
                  : "Start Voice"}
            </button>
          )}
        </div>

        {latestTranscriptText && (
          <p className="mt-1.5 truncate border-t border-white/10 pt-1.5 text-[11px] text-emerald-100/90">
            {latestTranscriptText}
          </p>
        )}
      </div>

      {liveError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-950 ring-1 ring-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          <div className="min-w-0 flex-1 text-[11px] font-medium text-rose-900">
            {liveError}
          </div>
        </div>
      )}

      {/* Native Mobile Camera Card */}
      <section className="relative overflow-hidden rounded-3xl bg-stone-950 text-white shadow-lg">
        {/* Minimal Floating Top HUD */}
        <div className="absolute top-3 right-3 left-3 z-20 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-bold backdrop-blur-md">
            <span
              className={`h-2 w-2 rounded-full ${
                cameraActive ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              }`}
            />
            {productHelpMode
              ? language === "ne"
                ? "विषादीको लेबल क्यामेरा"
                : "Product label camera"
              : language === "ne"
                ? "निर्देशित क्यामेरा"
                : "Guided Camera"}
          </span>

          <button
            type="button"
            onClick={onToggleLowBandwidth}
            aria-pressed={lowBandwidth}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold backdrop-blur-md transition ${
              lowBandwidth
                ? "bg-amber-400 text-stone-950"
                : "bg-black/55 text-white"
            }`}
          >
            <Gauge className="h-3 w-3" />
            {copy.lowBw}
          </button>
        </div>

        {/* Camera Viewport */}
        <div className="relative aspect-[4/4.6] w-full sm:aspect-[16/10]">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`h-full w-full object-cover ${
              cameraActive ? "opacity-100" : "opacity-15"
            }`}
          />

          {!cameraActive && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
              <Camera className="h-10 w-10 text-white/40" />
              <p className="mt-2 text-xs font-semibold text-white/75">
                {cameraError ||
                  (language === "ne"
                    ? "क्यामेरा सुरु हुँदैछ — वा तल अपलोड थिच्नुहोस्"
                    : "Starting camera — or tap Upload below")}
              </p>
            </div>
          )}

          {/* Clean Center Guide Box */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
            <div
              className={`flex h-full w-full max-w-xs flex-col items-center justify-between rounded-3xl border-2 p-3 transition ${
                captureProgress !== null
                  ? "reticle-pulse border-emerald-400 bg-emerald-500/15"
                  : "border-dashed border-white/40"
              }`}
            >
              <span className="rounded-full bg-black/60 px-3 py-1 text-[11px] font-bold backdrop-blur-xs">
                {captureProgress !== null
                  ? `${copy.holdSteady} ${captureProgress}%`
                  : productHelpMode
                    ? language === "ne"
                      ? selectedLabelPanel === "front"
                        ? "प्याकेटको अगाडिको भाग देखाउनुहोस्"
                        : selectedLabelPanel === "directions"
                          ? "प्रयोग गर्ने तरिका देखाउनुहोस्"
                          : "सुरक्षा निर्देशन देखाउनुहोस्"
                      : selectedLabelPanel === "front"
                        ? "Show the front of the packet"
                        : selectedLabelPanel === "directions"
                          ? "Show the directions panel"
                          : "Show the safety panel"
                  : language === "ne"
                    ? activeGuide.labelNe
                    : activeGuide.labelEn}
              </span>

              {captureProgress !== null && (
                <div className="h-1.5 w-36 overflow-hidden rounded-full bg-white/25">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-150"
                    style={{ width: `${captureProgress}%` }}
                  />
                </div>
              )}
            </div>
          </div>

          {/* Slim Floating Feedback Pill */}
          {toast && (
            <div className="absolute right-4 bottom-3 left-4 z-20 flex justify-center">
              <div
                role="status"
                className={`rounded-full px-3.5 py-1.5 text-center text-xs font-bold shadow-md backdrop-blur-md ${
                  toast.passed
                    ? "bg-emerald-600/90 text-white"
                    : "bg-rose-600/90 text-white"
                }`}
              >
                {toast.text}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Camera Action Dock */}
        <div className="flex items-center justify-between gap-2.5 bg-stone-900 px-4 py-3">
          {/* Mic Button */}
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
            className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition active:scale-95 ${
              micMuted ? "bg-rose-600 text-white" : "bg-white/12 text-white"
            }`}
          >
            {micMuted ? (
              <MicOff className="h-5 w-5" />
            ) : (
              <Mic className="h-5 w-5 text-emerald-400" />
            )}
          </button>

          {/* Primary Capture Button */}
          <button
            type="button"
            disabled={
              !cameraActive ||
              captureProgress !== null ||
              (!productHelpMode && evidenceFrames.length >= 6)
            }
            onClick={() =>
              productHelpMode
                ? void captureProductLabelPanel(selectedLabelPanel)
                : void handleGuidedCapture()
            }
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-400 px-4 text-sm font-black text-stone-950 shadow-md transition active:scale-98 disabled:opacity-40"
          >
            <Camera className="h-4 w-4" />
            {captureProgress !== null
              ? `${captureProgress}%`
              : productHelpMode
                ? language === "ne"
                  ? "लेबल फोटो खिच्नुहोस्"
                  : "Capture label photo"
                : copy.captureBtn}
          </button>

          {/* Upload Fallback Button */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleManualPhotoUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={!productHelpMode && evidenceFrames.length >= 6}
            onClick={() => fileInputRef.current?.click()}
            className="flex h-12 shrink-0 items-center gap-1.5 rounded-2xl bg-white/12 px-3.5 text-xs font-bold text-white transition active:scale-95 disabled:opacity-40"
          >
            <ImagePlus className="h-4 w-4" />
            <span>
              {productHelpMode
                ? language === "ne"
                  ? "लेबल फोटो"
                  : "Label photo"
                : copy.uploadBtn}
            </span>
          </button>
        </div>
      </section>

      {/* Clean Horizontal Angle Chips */}
      {!productHelpMode && <div className="flex gap-2 overflow-x-auto pb-1">
        {PILOT_CROP.guidedViews.map((view) => {
          const captured = evidenceFrames.some(
            (f) => f.requestedPart === view.id
          );
          const selected = selectedGuideId === view.id;
          return (
            <button
              key={view.id}
              type="button"
              onClick={() => setSelectedGuideId(view.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition ${
                selected
                  ? "bg-[#0F3D2E] text-white shadow-xs"
                  : captured
                    ? "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200"
                    : "bg-white text-stone-700 ring-1 ring-stone-200"
              }`}
            >
              {captured && <Check className="h-3.5 w-3.5 text-emerald-500" />}
              {language === "ne" ? view.labelNe : view.labelEn}
            </button>
          );
        })}
      </div>}

      {productHelpMode && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {PRODUCT_LABEL_PANEL_IDS.map((panel) => (
            <button
              key={panel}
              type="button"
              aria-pressed={selectedLabelPanel === panel}
              onClick={() => setSelectedLabelPanel(panel)}
              className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold ${
                selectedLabelPanel === panel
                  ? "bg-[#0F3D2E] text-white"
                  : "bg-white text-stone-700 ring-1 ring-stone-200"
              }`}
            >
              {language === "ne"
                ? panel === "front"
                  ? "अगाडिको भाग"
                  : panel === "directions"
                    ? "प्रयोगको मात्रा"
                    : "सुरक्षा"
                : panel === "front"
                  ? "Front"
                  : panel === "directions"
                    ? "Directions"
                    : "Safety"}
            </button>
          ))}
        </div>
      )}

      {/* Captured Thumbnails Strip */}
      {evidenceFrames.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto rounded-2xl bg-white p-2.5 shadow-xs ring-1 ring-stone-200/80">
          {evidenceFrames.map((frame) => (
            <div
              key={frame.id}
              className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl"
            >
              <img
                src={frame.dataUrl}
                alt={frame.requestedPart}
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                aria-label={`Delete ${frame.requestedPart}`}
                onClick={() => onDeleteFrame(frame.id)}
                className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          <div className="px-2 text-[11px] font-bold text-stone-400">
            {evidenceFrames.length}/6
          </div>
        </div>
      )}

      {/* Next Step Button */}
      <button
        type="button"
        onClick={handleEndScan}
        className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#C85A2B] text-base font-extrabold text-white shadow-md transition active:scale-99 hover:bg-[#B24C21]"
      >
        {copy.doneToQa}
        <ArrowRight className="h-5 w-5" />
      </button>
    </div>
  );
}
