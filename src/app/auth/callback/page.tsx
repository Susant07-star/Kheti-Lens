"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";

export default function AuthCallbackPage() {
  const [message, setMessage] = useState("Checking your email link…");

  useEffect(() => {
    let active = true;
    const code = new URLSearchParams(window.location.search).get("code");
    if (!code) {
      setMessage("This sign-in link is incomplete or expired. Return to Kheti Lens and request a new one.");
      return;
    }

    void getSupabaseBrowserClient().auth.exchangeCodeForSession(code).then(({ error }) => {
      if (!active) return;
      if (error) {
        setMessage("This sign-in link has expired or was already used. Return to Kheti Lens and request a new one.");
      } else {
        window.location.replace("/");
      }
    }).catch(() => {
      if (active) setMessage("Sign-in could not be completed. Return to Kheti Lens and request a new link.");
    });

    return () => { active = false; };
  }, []);

  return <main className="flex min-h-screen items-center justify-center bg-[#F6F4ED] px-4"><p role="status" className="max-w-md rounded-2xl bg-white p-6 text-center text-stone-700 shadow-sm">{message}</p></main>;
}
