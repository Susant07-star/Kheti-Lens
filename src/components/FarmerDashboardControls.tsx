"use client";

import { createContext, useContext } from "react";
import type { Language } from "@/types/ui";

type FarmerDashboardControls = {
  language: Language;
  onLanguageChange: (language: Language) => void;
  onOpenCases: () => void;
  onOpenProfile: () => void;
};

const FarmerDashboardControlsContext = createContext<FarmerDashboardControls | null>(null);

export const FarmerDashboardControlsProvider = FarmerDashboardControlsContext.Provider;

export function useFarmerDashboardControls() {
  return useContext(FarmerDashboardControlsContext);
}
