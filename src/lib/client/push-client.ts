"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let browserClient: SupabaseClient | null = null;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  browserClient ??= createClient(url, anonKey);
  return browserClient;
}

export async function ensureAnonymousSession(): Promise<string | null> {
  const client = getSupabaseBrowserClient();
  if (!client) return null;

  const { data: existing } = await client.auth.getSession();
  if (existing.session?.access_token) return existing.session.access_token;

  const { data, error } = await client.auth.signInAnonymously();
  if (error) return null;
  return data.session?.access_token ?? null;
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
