"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, X } from "lucide-react";
import {
  ensureAuthenticatedSession,
  getPushSupport,
} from "@/lib/client/push-client";
import type { Language, UiConfirmedArea } from "@/types/ui";

interface AlertCenterProps {
  open: boolean;
  language: Language;
  area: UiConfirmedArea | null;
  cropName: string;
  onClose: () => void;
  onUnreadCount: (count: number) => void;
}

function urlBase64ToUint8Array(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length * 3) % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return bytes.buffer;
}

export function AlertCenter({
  open,
  language,
  area,
  cropName,
  onClose,
  onUnreadCount,
}: AlertCenterProps) {
  const [pushState, setPushState] = useState<
    "unsupported" | "denied" | "prompt" | "subscribed" | "loading"
  >("loading");
  const [pushBusy, setPushBusy] = useState(false);
  const ne = language === "ne";

  useEffect(() => {
    if (!open) return;
    void getPushSupport().then(setPushState);
    onUnreadCount(0);
  }, [open]);

  async function subscribe() {
    if (!area || area.mode === "VISUAL_ONLY") return;
    setPushBusy(true);
    try {
      const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!publicKey) throw new Error("VAPID_PUBLIC_KEY_MISSING");
      const token = await ensureAuthenticatedSession();
      if (!token) throw new Error("AUTH_REQUIRED");
      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushState(permission === "denied" ? "denied" : "prompt");
        return;
      }

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }
      const json = subscription.toJSON();
      const response = await fetch("/api/push/subscription", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          endpoint: subscription.endpoint,
          keys: json.keys,
          expirationTime: subscription.expirationTime,
          area: {
            district: area.district,
            municipality: area.municipality,
            ward: area.ward,
            latitude: area.latitude,
            longitude: area.longitude,
            is_approximate: area.mode === "MANUAL_AREA",
          },
          cropName,
        }),
      });
      if (!response.ok) {
        await subscription.unsubscribe();
        throw new Error("SUBSCRIPTION_SAVE_FAILED");
      }
      setPushState("subscribed");
    } catch {
      setPushState(await getPushSupport());
    } finally {
      setPushBusy(false);
    }
  }

  async function unsubscribe() {
    setPushBusy(true);
    try {
      const token = await ensureAuthenticatedSession();
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await fetch("/api/push/subscription", {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        });
        await subscription.unsubscribe();
      }
      setPushState("prompt");
    } finally {
      setPushBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-[#102018]/35 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <section
        role="dialog"
        aria-modal="true"
        aria-label={ne ? "मौसम चेतावनी" : "Weather and seasonal alerts"}
        className="max-h-[82vh] w-full overflow-y-auto rounded-t-3xl bg-[#F5F4EE] p-4 shadow-2xl sm:max-w-lg sm:rounded-3xl"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="mt-0.5 text-xl font-extrabold text-[#19241E]">
              {ne ? "सूचना" : "Notifications"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={ne ? "बन्द गर्नुहोस्" : "Close"}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-stone-600 ring-1 ring-stone-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl bg-[#0F3D2E] p-4 text-white">
          <div className="flex items-start gap-3">
            {pushState === "subscribed" ? (
              <Bell className="mt-0.5 h-5 w-5 shrink-0" />
            ) : (
              <BellOff className="mt-0.5 h-5 w-5 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold">
                {pushState === "subscribed"
                  ? ne ? "सूचना चालु छ" : "Notifications on"
                  : ne ? "पृष्ठ बन्द भएपनि चेतावनी" : "Warnings even when closed"}
              </p>
              <p className="mt-1 text-xs text-emerald-50/80">
                {pushState === "denied"
                  ? ne
                    ? "ब्राउजरको सूचना अनुमति अस्वीकार गरिएको छ। अनुमति सेटिङमा खोल्नुहोस्।"
                    : "Browser notification permission is blocked. Enable it in browser settings."
                  : pushState === "unsupported"
                    ? ne
                      ? "यो ब्राउजरले पृष्ठपछाडिका सूचना समर्थन गर्दैन।"
                      : "This browser does not support background notifications."
                    : ne
                      ? "आफ्नो पुष्टि भएको क्षेत्रको मौसम चेतावनी प्राप्त गर्नुहोस्।"
                      : "Receive warnings for your confirmed area."}
              </p>
            </div>
          </div>
          {(pushState === "prompt" || pushState === "subscribed") &&
            area &&
            area.mode !== "VISUAL_ONLY" && (
              <button
                type="button"
                onClick={pushState === "subscribed" ? unsubscribe : subscribe}
                disabled={pushBusy}
                className="mt-3 w-full rounded-xl bg-white px-3 py-2.5 text-xs font-extrabold text-[#0F3D2E] disabled:opacity-50"
              >
                {pushBusy
                  ? ne ? "प्रक्रिया हुँदैछ..." : "Working..."
                  : pushState === "subscribed"
                    ? ne ? "सूचना बन्द गर्नुहोस्" : "Turn off notifications"
                    : ne ? "सूचना अनुमति दिनुहोस्" : "Enable notifications"}
              </button>
            )}
        </div>
      </section>
    </div>
  );
}
