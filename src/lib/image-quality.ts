"use client";

import type { FrameQualityMetrics } from "@/types/ui";

const MIN_SHARPNESS_SCORE = 68;
const MIN_BRIGHTNESS = 42;
const MAX_BRIGHTNESS = 228;
const MAX_CLIPPED_RATIO = 0.28;

export function evaluateCanvasFrameQuality(
  canvas: HTMLCanvasElement
): FrameQualityMetrics {
  const analysisW = 240;
  const analysisH = Math.max(
    135,
    Math.round((canvas.height / Math.max(1, canvas.width)) * 240)
  );
  const off = document.createElement("canvas");
  off.width = analysisW;
  off.height = analysisH;
  const ctx = off.getContext("2d", { willReadFrequently: true });

  if (!ctx) {
    return {
      sharpnessScore: 0,
      meanBrightness: 0,
      clippedBrightRatio: 0,
      clippedDarkRatio: 0,
      passed: false,
      reasonEn: "Unable to read camera frame buffer.",
      reasonNe: "क्यामेरा फ्रेम पढ्न सकिएन।",
    };
  }

  ctx.drawImage(canvas, 0, 0, analysisW, analysisH);
  const roiX = Math.floor(analysisW * 0.15);
  const roiY = Math.floor(analysisH * 0.15);
  const roiW = Math.floor(analysisW * 0.7);
  const roiH = Math.floor(analysisH * 0.7);

  const imgData = ctx.getImageData(roiX, roiY, roiW, roiH).data;
  const totalPixels = roiW * roiH;
  const gray = new Float32Array(totalPixels);

  let sumLum = 0;
  let clippedBright = 0;
  let clippedDark = 0;

  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    const lum =
      0.299 * imgData[p] + 0.587 * imgData[p + 1] + 0.114 * imgData[p + 2];
    gray[i] = lum;
    sumLum += lum;
    if (lum >= 246) clippedBright++;
    if (lum <= 14) clippedDark++;
  }

  const meanBrightness = sumLum / Math.max(1, totalPixels);
  const clippedBrightRatio = clippedBright / Math.max(1, totalPixels);
  const clippedDarkRatio = clippedDark / Math.max(1, totalPixels);

  let lapSum = 0;
  let lapSqSum = 0;
  let lapCount = 0;

  for (let y = 1; y < roiH - 1; y++) {
    const row = y * roiW;
    for (let x = 1; x < roiW - 1; x++) {
      const idx = row + x;
      const lap =
        gray[idx - roiW] +
        gray[idx + roiW] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      lapCount++;
    }
  }

  const lapMean = lapSum / Math.max(1, lapCount);
  const sharpnessScore = Math.max(
    0,
    lapSqSum / Math.max(1, lapCount) - lapMean * lapMean
  );

  if (meanBrightness < MIN_BRIGHTNESS || clippedDarkRatio > MAX_CLIPPED_RATIO) {
    return {
      sharpnessScore,
      meanBrightness,
      clippedBrightRatio,
      clippedDarkRatio,
      passed: false,
      reasonEn: "Too dark — move into brighter daylight and hold steady.",
      reasonNe:
        "धेरै अँध्यारो भयो — अलि उज्यालो ठाउँमा गएर स्थिर राख्नुहोस्।",
    };
  }

  if (
    meanBrightness > MAX_BRIGHTNESS ||
    clippedBrightRatio > MAX_CLIPPED_RATIO
  ) {
    return {
      sharpnessScore,
      meanBrightness,
      clippedBrightRatio,
      clippedDarkRatio,
      passed: false,
      reasonEn: "Too much glare — angle away from direct sunlight.",
      reasonNe:
        "धेरै घामको चमक भयो — सीधा घाम छलेर अलिकति कोण फेर्नुहोस्।",
    };
  }

  if (sharpnessScore < MIN_SHARPNESS_SCORE) {
    return {
      sharpnessScore,
      meanBrightness,
      clippedBrightRatio,
      clippedDarkRatio,
      passed: false,
      reasonEn:
        "Image appears blurry — hold phone steady 15–25 cm from the leaf and retry.",
      reasonNe:
        "फोटो धमिलो देखियो — पातबाट १५–२५ से.मि. टाढा फोन नहल्लाईकन फेरि प्रयास गर्नुहोस्।",
    };
  }

  return {
    sharpnessScore,
    meanBrightness,
    clippedBrightRatio,
    clippedDarkRatio,
    passed: true,
    reasonEn: "Passed local sharpness & brightness check (basic capture filter).",
    reasonNe: "स्थानीय स्पष्टता र उज्यालो जाँच पास भयो।",
  };
}

const MAX_EVIDENCE_DIMENSION = 768;
const MAX_LABEL_DIMENSION = 960;
const MAX_FRAME_BASE64_BUDGET = 260_000;
const MAX_LABEL_BASE64_BUDGET = 450_000;

function encodeBoundedJpegDataUrl(
  canvas: HTMLCanvasElement,
  initialQuality = 0.78,
  base64Budget = MAX_FRAME_BASE64_BUDGET
): string {
  const qualities = [initialQuality, 0.7, 0.6, 0.5];
  let dataUrl = canvas.toDataURL("image/jpeg", qualities[0]);
  for (let i = 1; i < qualities.length; i++) {
    if (dataUrl.length <= base64Budget) {
      return dataUrl;
    }
    dataUrl = canvas.toDataURL("image/jpeg", qualities[i]);
  }
  return dataUrl;
}

export function grabVideoFrameCanvas(
  video: HTMLVideoElement,
  maxDimension = MAX_EVIDENCE_DIMENSION
): HTMLCanvasElement | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const longestEdge = Math.max(video.videoWidth, video.videoHeight);
  const scale = Math.min(1, maxDimension / Math.max(1, longestEdge));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function runGuidedCaptureWindow(
  video: HTMLVideoElement,
  options?: {
    durationMs?: number;
    sampleIntervalMs?: number;
    jpegQuality?: number;
    onProgress?: (pct: number, latestScore: number) => void;
  }
): Promise<{
  passed: boolean;
  dataUrl: string | null;
  quality: FrameQualityMetrics;
  samplesEvaluated: number;
}> {
  const durationMs = options?.durationMs ?? 1750;
  const intervalMs = options?.sampleIntervalMs ?? 250;
  const jpegQuality = options?.jpegQuality ?? 0.78;
  const isHighDetailLabel = jpegQuality >= 0.88;
  const targetDimension = isHighDetailLabel
    ? MAX_LABEL_DIMENSION
    : MAX_EVIDENCE_DIMENSION;
  const targetBudget = isHighDetailLabel
    ? MAX_LABEL_BASE64_BUDGET
    : MAX_FRAME_BASE64_BUDGET;

  const totalSamples = Math.max(4, Math.floor(durationMs / intervalMs));
  let bestPassing: { dataUrl: string; quality: FrameQualityMetrics } | null =
    null;
  let bestFailed: FrameQualityMetrics = {
    sharpnessScore: 0,
    meanBrightness: 0,
    clippedBrightRatio: 0,
    clippedDarkRatio: 0,
    passed: false,
    reasonEn: "Camera preview not ready yet.",
    reasonNe: "क्यामेरा दृश्य तयार भएको छैन।",
  };

  for (let i = 0; i < totalSamples; i++) {
    const canvas = grabVideoFrameCanvas(video, targetDimension);
    if (canvas) {
      const quality = evaluateCanvasFrameQuality(canvas);
      options?.onProgress?.(
        Math.round(((i + 1) / totalSamples) * 100),
        quality.sharpnessScore
      );

      if (quality.passed) {
        if (
          !bestPassing ||
          quality.sharpnessScore > bestPassing.quality.sharpnessScore
        ) {
          bestPassing = {
            dataUrl: encodeBoundedJpegDataUrl(
              canvas,
              jpegQuality,
              targetBudget
            ),
            quality,
          };
        }
      } else if (quality.sharpnessScore >= bestFailed.sharpnessScore) {
        bestFailed = quality;
      }
    }

    if (i < totalSamples - 1) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  if (bestPassing) {
    return {
      passed: true,
      dataUrl: bestPassing.dataUrl,
      quality: bestPassing.quality,
      samplesEvaluated: totalSamples,
    };
  }

  return {
    passed: false,
    dataUrl: null,
    quality: bestFailed,
    samplesEvaluated: totalSamples,
  };
}

export async function evaluateImageFile(file: File): Promise<{
  dataUrl: string;
  quality: FrameQualityMetrics;
}> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read image file."));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Invalid image format."));
    image.src = dataUrl;
  });

  const longestEdge = Math.max(img.width, img.height);
  const scale = Math.min(
    1,
    MAX_EVIDENCE_DIMENSION / Math.max(1, longestEdge)
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const quality = evaluateCanvasFrameQuality(canvas);
  const compressedDataUrl = encodeBoundedJpegDataUrl(canvas, 0.78);
  return { dataUrl: compressedDataUrl, quality };
}
