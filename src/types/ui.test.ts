import { describe, expect, it } from "vitest";
import { parseWeatherRequestPayload } from "@/lib/server/open-meteo";
import { toBackendConfirmedArea, type UiConfirmedArea } from "@/types/ui";

describe("toBackendConfirmedArea", () => {
  it("maps manual area to a valid manual_locality weather payload", () => {
    const uiArea: UiConfirmedArea = {
      mode: "MANUAL_AREA",
      district: "Kavrepalanchok",
      municipality: "Panchkhal Municipality",
      ward: "Ward 1",
      displayLabelEn: "Panchkhal Municipality (Ward 1), Kavrepalanchok",
      displayLabelNe: "पाँचखाल नगरपालिका (Ward 1), काभ्रेपलाञ्चोक",
      latitude: 27.6486,
      longitude: 85.6203,
      elevationMeters: 865,
      elevationSource: "SRTM 30m area-level reference (Panchkhal Valley)",
      preciseGpsConsentedForQuery: false,
      confirmedAt: "2026-12-17T10:00:00.000Z",
    };

    const parsed = parseWeatherRequestPayload({
      area: toBackendConfirmedArea(uiArea),
    });
    expect(parsed.mode).toBe("manual_locality");
    if (parsed.mode === "manual_locality") {
      expect(parsed.district).toBe("Kavrepalanchok");
      expect(parsed.representative_point?.is_approximate).toBe(true);
    }
  });

  it("maps GPS area to a valid precise_gps weather payload", () => {
    const uiArea: UiConfirmedArea = {
      mode: "GPS_CONFIRMED",
      district: "Chitwan",
      municipality: "Bharatpur Metropolitan City",
      ward: null,
      displayLabelEn: "Bharatpur Metropolitan City, Chitwan",
      displayLabelNe: "भरतपुर महानगरपालिका, चितवन",
      latitude: 27.6833,
      longitude: 84.4333,
      elevationMeters: 208,
      elevationSource: "SRTM 30m area-level reference (Bharatpur)",
      preciseGpsConsentedForQuery: true,
      confirmedAt: "2026-12-17T10:00:00.000Z",
    };

    const parsed = parseWeatherRequestPayload({
      area: toBackendConfirmedArea(uiArea),
    });
    expect(parsed.mode).toBe("precise_gps");
    if (parsed.mode === "precise_gps") {
      expect(parsed.consent_for_nearby_5km_query).toBe(true);
    }
  });

  it("maps visual-only mode to a valid none weather payload", () => {
    const uiArea: UiConfirmedArea = {
      mode: "VISUAL_ONLY",
      district: null,
      municipality: null,
      ward: null,
      displayLabelEn: "Visual-Only Mode",
      displayLabelNe: "स्थान बिनाको जाँच",
      latitude: null,
      longitude: null,
      elevationMeters: null,
      elevationSource: null,
      preciseGpsConsentedForQuery: false,
      confirmedAt: "2026-12-17T10:00:00.000Z",
    };

    const parsed = parseWeatherRequestPayload({
      area: toBackendConfirmedArea(uiArea),
    });
    expect(parsed).toEqual({ mode: "none" });
  });
});
