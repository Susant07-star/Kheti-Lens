"use client";

import { useRef, useState } from "react";
import {
  CloudOff,
  ImagePlus,
  Mic,
  Save,
  Send,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { t } from "@/data/i18n";
import { evaluateImageFile } from "@/lib/image-quality";
import { MAX_OFFLINE_CASE_PHOTOS } from "@/lib/offline-store";
import type {
  Language,
  OfflinePendingCase,
  UiConfirmedArea,
} from "@/types/ui";

interface OfflineQueueModalProps {
  open: boolean;
  language: Language;
  isOnline: boolean;
  area: UiConfirmedArea | null;
  pendingCases: OfflinePendingCase[];
  onClose: () => void;
  onSaveOfflineCase: (item: OfflinePendingCase) => Promise<void>;
  onDeleteOfflineCase: (caseId: string) => Promise<void>;
  onSubmitPendingCase: (item: OfflinePendingCase) => Promise<void>;
}

export function OfflineQueueModal({
  open,
  language,
  isOnline,
  area,
  pendingCases,
  onClose,
  onSaveOfflineCase,
  onDeleteOfflineCase,
  onSubmitPendingCase,
}: OfflineQueueModalProps) {
  const copy = t(language);
  const [photos, setPhotos] = useState<OfflinePendingCase["photos"]>([]);
  const [textNote, setTextNote] = useState("");
  const [voiceDataUrl, setVoiceDataUrl] = useState<string | null>(null);
  const [voiceDuration, setVoiceDuration] = useState<number | null>(null);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const startMsRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handlePhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    const remaining = Math.max(0, MAX_OFFLINE_CASE_PHOTOS - photos.length);
    for (const file of files.slice(0, remaining)) {
      try {
        const { dataUrl } = await evaluateImageFile(file);
        setPhotos((prev) =>
          prev.length >= MAX_OFFLINE_CASE_PHOTOS
            ? prev
            : [
                ...prev,
                {
                  id: `off-${Date.now().toString(36)}-${Math.random()
                    .toString(36)
                    .slice(2, 4)}`,
                  dataUrl,
                  name: file.name,
                  addedAt: new Date().toISOString(),
                },
              ]
        );
      } catch {
        // skip unreadable file
      }
    }
  };

  const startShortVoiceMemo = async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    )
      return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      startMsRef.current = Date.now();
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(chunks, {
          type: recorder.mimeType || "audio/webm",
        });
        const reader = new FileReader();
        reader.onload = () => {
          setVoiceDataUrl(String(reader.result));
          setVoiceDuration(
            Math.max(1, Math.round((Date.now() - startMsRef.current) / 1000))
          );
        };
        reader.readAsDataURL(blob);
        setIsRecordingVoice(false);
      };
      recorder.start();
      recorderRef.current = recorder;
      setIsRecordingVoice(true);
    } catch {
      setIsRecordingVoice(false);
    }
  };

  const stopShortVoiceMemo = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const handleSaveLocally = async () => {
    if (photos.length === 0 && !textNote.trim() && !voiceDataUrl) return;
    await onSaveOfflineCase({
      id: `OFF-${Date.now().toString(36).toUpperCase().slice(-5)}`,
      createdAt: new Date().toISOString(),
      cropName: "Not specified",
      areaLabel: area?.displayLabelEn || "Visual-only",
      district: area?.district || null,
      municipality: area?.municipality || null,
      ward: area?.ward || null,
      textNote: textNote.trim(),
      voiceNoteDataUrl: voiceDataUrl,
      voiceNoteDurationSec: voiceDuration,
      photos: photos.slice(0, MAX_OFFLINE_CASE_PHOTOS),
      status: "PENDING_REVIEW",
    });
    setPhotos([]);
    setTextNote("");
    setVoiceDataUrl(null);
    setVoiceDuration(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={copy.offlineTitle}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between pb-3">
          <div className="flex items-center gap-2">
            <CloudOff className="h-5 w-5 text-[#C85A2B]" />
            <h2 className="text-base font-black text-stone-900">
              {copy.offlineTitle}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded-xl p-1.5 text-stone-400 hover:bg-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Clean Save Box */}
        <div className="space-y-3 rounded-2xl bg-stone-50 p-3.5 ring-1 ring-stone-200/70">
          <div className="grid grid-cols-2 gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handlePhotoPick}
              className="hidden"
            />
            <button
              type="button"
              disabled={photos.length >= MAX_OFFLINE_CASE_PHOTOS}
              onClick={() => fileInputRef.current?.click()}
              className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-white text-xs font-bold text-[#0F3D2E] ring-1 ring-stone-200 disabled:opacity-40"
            >
              <ImagePlus className="h-4 w-4" />
              {language === "ne"
                ? `फोटो (${photos.length}/${MAX_OFFLINE_CASE_PHOTOS})`
                : `Photos (${photos.length}/${MAX_OFFLINE_CASE_PHOTOS})`}
            </button>

            {!isRecordingVoice ? (
              <button
                type="button"
                onClick={() => void startShortVoiceMemo()}
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-white text-xs font-bold text-[#C85A2B] ring-1 ring-stone-200"
              >
                <Mic className="h-4 w-4" />
                {language === "ne" ? "आवाज नोट" : "Voice Note"}
              </button>
            ) : (
              <button
                type="button"
                onClick={stopShortVoiceMemo}
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-rose-600 text-xs font-bold text-white animate-pulse"
              >
                <Square className="h-3.5 w-3.5" /> Stop
              </button>
            )}
          </div>

          {photos.length > 0 && (
            <div className="flex gap-2">
              {photos.map((p) => (
                <div
                  key={p.id}
                  className="relative h-16 w-16 overflow-hidden rounded-xl"
                >
                  <img
                    src={p.dataUrl}
                    alt={p.name}
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${p.name}`}
                    onClick={() =>
                      setPhotos((prev) => prev.filter((i) => i.id !== p.id))
                    }
                    className="absolute top-0.5 right-0.5 rounded-full bg-black/70 p-0.5 text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {voiceDataUrl && (
            <div className="flex items-center gap-2 rounded-xl bg-white p-1.5 ring-1 ring-stone-200">
              <audio src={voiceDataUrl} controls className="h-8 flex-1" />
              <button
                type="button"
                aria-label="Delete voice note"
                onClick={() => setVoiceDataUrl(null)}
                className="p-1 text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <input
            type="text"
            value={textNote}
            onChange={(e) => setTextNote(e.target.value)}
            placeholder={language === "ne" ? "छोटो टिपोट..." : "Short note..."}
            className="h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-xs focus:border-[#0F3D2E] focus:outline-none"
          />

          <button
            type="button"
            disabled={photos.length === 0 && !textNote.trim() && !voiceDataUrl}
            onClick={() => void handleSaveLocally()}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F3D2E] text-xs font-extrabold text-white disabled:opacity-40"
          >
            <Save className="h-4 w-4" />
            {copy.saveOffline}
          </button>
        </div>

        {/* Pending List */}
        {pendingCases.length > 0 && (
          <div className="mt-4 space-y-2">
            {pendingCases.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-2xl bg-stone-50 p-3 text-xs ring-1 ring-stone-200/70"
              >
                <div className="min-w-0">
                  <div className="truncate font-bold text-stone-900">
                    {item.id} · {item.photos.length} photo(s)
                  </div>
                  {item.textNote && (
                    <div className="truncate text-[11px] text-stone-500">
                      {item.textNote}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {isOnline && item.status === "PENDING_REVIEW" && (
                    <button
                      type="button"
                      onClick={async () => {
                        await onSubmitPendingCase(item);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#0F3D2E] px-2.5 py-1.5 text-[11px] font-bold text-white"
                    >
                      <Send className="h-3 w-3" /> Review
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Delete ${item.id}`}
                    onClick={() => void onDeleteOfflineCase(item.id)}
                    className="rounded-lg p-1.5 text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
