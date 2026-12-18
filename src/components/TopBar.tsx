"use client";

import { Bell, CloudOff, Sprout } from "lucide-react";
import { t } from "@/data/i18n";
import type { Language } from "@/types/ui";

interface TopBarProps {
  language: Language;
  onLanguageChange: (lang: Language) => void;
  isOnline: boolean;
  pendingOfflineCount: number;
  onOpenOfflineQueue: () => void;
  unreadAlertCount: number;
  onOpenAlerts: () => void;
}

export function TopBar({
  language,
  onLanguageChange,
  isOnline,
  pendingOfflineCount,
  onOpenOfflineQueue,
  unreadAlertCount,
  onOpenAlerts,
}: TopBarProps) {
  const copy = t(language);

  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-4 sm:max-w-2xl">
        {/* Minimal Brand */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0F3D2E] text-white shadow-xs">
            <Sprout className="h-5 w-5" />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-base font-extrabold tracking-tight text-[#0F3D2E]">
              {copy.appName}
            </span>
            <span
              title={isOnline ? "Online" : "Offline"}
              aria-label={isOnline ? "Online" : "Offline"}
              className={`h-2 w-2 rounded-full ${
                isOnline ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
              }`}
            />
          </div>
        </div>

        {/* Minimal Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenAlerts}
            aria-label={language === "ne" ? "सूचना" : "Notifications"}
            className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 transition active:scale-95 hover:bg-stone-100"
          >
            <Bell className="h-4 w-4" />
            {unreadAlertCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C85A2B] px-1 text-[10px] font-bold text-white">
                {unreadAlertCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenOfflineQueue}
            aria-label={copy.offlineTitle}
            className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 transition active:scale-95 hover:bg-stone-100"
          >
            <CloudOff className="h-4 w-4" />
            {pendingOfflineCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C85A2B] px-1 text-[10px] font-bold text-white">
                {pendingOfflineCount}
              </span>
            )}
          </button>

          <div
            className="inline-flex rounded-xl bg-stone-100 p-0.5"
            role="group"
            aria-label={language === "ne" ? "भाषा छान्नुहोस्" : "Choose language"}
          >
            <button
              type="button"
              aria-pressed={language === "ne"}
              onClick={() => onLanguageChange("ne")}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                language === "ne"
                  ? "bg-[#0F3D2E] text-white shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              नेपाली
            </button>
            <button
              type="button"
              aria-pressed={language === "en"}
              onClick={() => onLanguageChange("en")}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                language === "en"
                  ? "bg-[#0F3D2E] text-white shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}