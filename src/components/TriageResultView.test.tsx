import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TriageResultView } from "@/components/TriageResultView";
import type {
  AgricultureContactItem,
  ContextEnvelope,
  AgricultureContactsContextData,
} from "@/types/context";
import type { UiConfirmedArea } from "@/types/ui";

const area: UiConfirmedArea = {
  mode: "GPS_CONFIRMED",
  district: "Chitwan",
  municipality: "Bharatpur Metropolitan City",
  ward: "10",
  displayLabelEn: "Bharatpur Metropolitan City, Chitwan",
  displayLabelNe: "भरतपुर महानगरपालिका, चितवन",
  latitude: 27.6833,
  longitude: 84.4333,
  elevationMeters: null,
  elevationSource: null,
  preciseGpsConsentedForQuery: true,
  confirmedAt: "2026-12-18T00:00:00.000Z",
};

const contact: AgricultureContactItem = {
  organization_name: "Chitwan Agriculture Knowledge Center",
  person_or_office_name: "Chitwan Agriculture Knowledge Center",
  service_area: "Chitwan District",
  phone_display: null,
  phone_e164: null,
  source_url: "https://akcchitwan.bagamati.gov.np/contact",
  source_title: "Agriculture Knowledge Center Chitwan",
  retrieved_at: "2026-12-18T00:00:00.000Z",
  verification_status: "unverified",
};

function renderResult(office: AgricultureContactItem) {
  const agricultureContactsEnvelope: ContextEnvelope<AgricultureContactsContextData> = {
    source: "Tavily Search",
    retrieved_at: "2026-12-18T00:00:00.000Z",
    valid_time: "2026-12-18T00:00:00.000Z",
    geographic_resolution: "ward",
    status: "no_verified_contact",
    data: {
      research_provider: "Tavily Search",
      contacts: [office],
      generic_referral_note: "Ask your municipal agriculture section.",
    },
  };

  return renderToStaticMarkup(
    createElement(TriageResultView, {
      language: "en",
      area,
      evidenceFrames: [],
      farmerNotes: "",
      result: null,
      ledger: [],
      transcript: [],
      weatherEnvelope: null,
      nearbyReportsEnvelope: null,
      agricultureContactsEnvelope,
      agricultureContactsLoading: false,
      onRetryAgricultureContacts: () => {},
      onRetakeScan: () => {},
      onStartNewCase: () => {},
      onRegisterVoiceHandoff: () => {},
    })
  );
}

describe("TriageResultView office map", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does not use the farmer's GPS coordinates when the office has no mapped location", () => {
    const html = renderResult(contact);

    expect(html).toContain("Chitwan Agriculture Knowledge Center");
    expect(html).toContain("Search this office on Google Maps");
    expect(html).toContain("google.com/maps/search");
    expect(html).not.toContain("google.com/maps/embed/v1");
    expect(html).not.toContain("27.6833");
    expect(html).not.toContain("84.4333");
  });

  it("uses the office coordinates in an embedded Google Map when its key is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_MAPS_EMBED_API_KEY", "test-google-maps-key");
    const html = renderResult({
      ...contact,
      office_location: {
        latitude: 27.673224,
        longitude: 84.438268,
        location_source: "Official office map listing",
        maps_url:
          "https://www.google.com/maps/search/?api=1&query=27.673224%2C84.438268",
      },
    });

    expect(html).toContain("google.com/maps/embed/v1/place");
    expect(html).toContain("test-google-maps-key");
    expect(html).toContain("27.673224");
    expect(html).toContain("84.438268");
    expect(html).not.toContain("27.6833");
    expect(html).not.toContain("84.4333");
  });
});
