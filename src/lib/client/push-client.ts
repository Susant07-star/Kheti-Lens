"use client";

import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";

export async function ensureAuthenticatedSession(): Promise<string | null> {
  try {
    const { data } = await getSupabaseBrowserClient().auth.getSession();
    if (!data.session || data.session.user.is_anonymous) return null;
    return data.session.access_token;
  } catch {
    return null;
  }
}

export async function getPushSupport(): Promise<
  "unsupported" | "denied" | "prompt" | "subscribed"
> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return "unsupported";
  }
  if (Notification.permission === "denied") return "denied";
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  return subscription ? "subscribed" : "prompt";
}
