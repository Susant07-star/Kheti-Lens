"use client";

import { Bell, CloudOff, Menu, Sprout, UserRound } from "lucide-react";
import { t } from "@/data/i18n";
import type { Language } from "@/types/ui";
import { useFarmerDashboardControls } from "@/components/FarmerDashboardControls";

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
  const farmerControls = useFarmerDashboardControls();
  const activeLanguage = farmerControls?.language ?? language;
  const copy = t(activeLanguage);
  const changeLanguage = (nextLanguage: Language) => {
    onLanguageChange(nextLanguage);
    farmerControls?.onLanguageChange(nextLanguage);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-lg items-center justify-between px-4 sm:max-w-2xl lg:max-w-full lg:px-6">
        {/* Minimal Brand */}
        <div className="flex min-w-0 items-center gap-2.5">
          {farmerControls && <button type="button" onClick={farmerControls.onOpenCases} aria-label={copy.dashboard.openCases} className="grid size-8 shrink-0 place-items-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-900 lg:hidden sm:size-9"><Menu className="h-4 w-4" /></button>}
          <div className={`${farmerControls ? "hidden sm:flex" : "flex"} h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0F3D2E] text-white shadow-xs`} aria-label={copy.appName}>
            <Sprout className="h-5 w-5" />
          </div>
          <div className={`${farmerControls ? "hidden sm:flex" : "flex"} min-w-0 items-center gap-2`}>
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
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={onOpenAlerts}
            aria-label={copy.dashboard.notifications}
            className="relative flex h-8 w-8 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 transition active:scale-95 hover:bg-stone-100 sm:h-9 sm:w-9"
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
            className="relative flex h-8 w-8 items-center justify-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 transition active:scale-95 hover:bg-stone-100 sm:h-9 sm:w-9"
          >
            <CloudOff className="h-4 w-4" />
            {pendingOfflineCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C85A2B] px-1 text-[10px] font-bold text-white">
                {pendingOfflineCount}
              </span>
            )}
          </button>

          <div
            className="inline-flex shrink-0 rounded-xl bg-stone-100 p-0.5"
            role="group"
            aria-label={copy.dashboard.chooseLanguage}
          >
            <button
              type="button"
              aria-pressed={activeLanguage === "ne"}
              onClick={() => changeLanguage("ne")}
              className={`rounded-lg px-1.5 py-1 text-xs font-bold transition sm:px-2.5 ${
                activeLanguage === "ne"
                  ? "bg-[#0F3D2E] text-white shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              नेपाली
            </button>
            <button
              type="button"
              aria-pressed={activeLanguage === "en"}
              onClick={() => changeLanguage("en")}
              className={`rounded-lg px-1.5 py-1 text-xs font-bold transition sm:px-2.5 ${
                activeLanguage === "en"
                  ? "bg-[#0F3D2E] text-white shadow-xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              EN
            </button>
          </div>
          {farmerControls && <button type="button" onClick={farmerControls.onOpenProfile} aria-label={copy.dashboard.openProfile} className="grid size-8 shrink-0 place-items-center rounded-xl border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-900 sm:size-9"><UserRound className="h-4 w-4" /></button>}
        </div>
      </div>
    </header>
  );
}
