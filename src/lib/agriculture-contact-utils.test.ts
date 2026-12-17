import { describe, expect, it } from "vitest";
import type { AgricultureContactItem } from "@/types/context";
import type { UiConfirmedArea } from "@/types/ui";
import {
  rankAgricultureContacts,
  toContactSearchArea,
} from "./agriculture-contact-utils";

function makeContact(
  organizationName: string,
  serviceArea: string,
  office: { latitude: number; longitude: number } | null = null
): AgricultureContactItem {
  return {
    organization_name: organizationName,
    person_or_office_name: organizationName,
    service_area: serviceArea,
    phone_display: null,
    phone_e164: null,
    source_url: "https://agriculture.gov.np/contact",
    source_title: "Official agriculture office",
    retrieved_at: "2026-12-17T14:30:00.000Z",
    verification_status: "unverified",
    office_location: office
      ? {
          ...office,
          location_source: "OpenStreetMap Nominatim (Nepal office lookup)",
          maps_url: "https://www.openstreetmap.org/",
        }
      : undefined,
  };
}

describe("agriculture contact display helpers", () => {
  it("uses only the selected administrative area for contact search, not GPS or a representative point", () => {
    const gpsArea: UiConfirmedArea = {
      mode: "GPS_CONFIRMED",
      district: "Chitwan",
      municipality: "Bharatpur",
      ward: null,
      displayLabelEn: "Bharatpur, Chitwan",
      displayLabelNe: "भरतपुर, चितवन",
      latitude: 27.6833,
      longitude: 84.4333,
      elevationMeters: null,
      elevationSource: null,
      preciseGpsConsentedForQuery: false,
      confirmedAt: "2026-12-17T14:25:00.000Z",
    };

    expect(toContactSearchArea(gpsArea)).toEqual({
      mode: "manual_locality",
      district: "Chitwan",
      municipality: "Bharatpur",
      locality_label: "Bharatpur, Chitwan",
      confirmed_at: "2026-12-17T14:25:00.000Z",
    });

    const manualArea: UiConfirmedArea = {
      ...gpsArea,
      mode: "MANUAL_AREA",
      ward: "10",
      elevationSource: "Municipality representative point",
    };
    expect(toContactSearchArea(manualArea)).toEqual({
      mode: "manual_locality",
      district: "Chitwan",
      municipality: "Bharatpur",
      ward: "10",
      locality_label: "Bharatpur, Chitwan",
      confirmed_at: "2026-12-17T14:25:00.000Z",
    });
  });

  it("sorts sourced offices by confirmed GPS distance and marks the closest listed office", () => {
    const area: UiConfirmedArea = {
      mode: "GPS_CONFIRMED",
      district: "Chitwan",
      municipality: "Bharatpur",
      ward: null,
      displayLabelEn: "Bharatpur, Chitwan",
      displayLabelNe: "भरतपुर, चितवन",
      latitude: 27.6833,
      longitude: 84.4333,
      elevationMeters: null,
      elevationSource: null,
      preciseGpsConsentedForQuery: false,
      confirmedAt: "2026-12-17T14:25:00.000Z",
    };
    const fartherOffice = makeContact("District Agriculture Center", "Chitwan", {
      latitude: 27.7,
      longitude: 84.45,
    });
    const closerOffice = makeContact("Bharatpur Agriculture Section", "Bharatpur", {
      latitude: 27.684,
      longitude: 84.434,
    });

    const ranked = rankAgricultureContacts(area, [fartherOffice, closerOffice]);

    expect(ranked[0].contact).toBe(closerOffice);
    expect(ranked[0].isClosestListed).toBe(true);
    expect(ranked[0].distanceKm).toBeGreaterThan(0);
    expect(ranked[0].distanceKm).toBeLessThan(ranked[1].distanceKm!);
    expect(ranked[1].isClosestListed).toBe(false);
  });

  it("sorts manual-area contacts by municipality before district without claiming a distance", () => {
    const area: UiConfirmedArea = {
      mode: "MANUAL_AREA",
      district: "Kavrepalanchok",
      municipality: "Panchkhal Municipality",
      ward: "1",
      displayLabelEn: "Panchkhal Municipality (Ward 1), Kavrepalanchok",
      displayLabelNe: "पाँचखाल नगरपालिका (वडा १), काभ्रेपलाञ्चोक",
      latitude: 27.65,
      longitude: 85.62,
      elevationMeters: null,
      elevationSource: "Area representative point",
      preciseGpsConsentedForQuery: false,
      confirmedAt: "2026-12-17T14:25:00.000Z",
    };
    const districtOffice = makeContact(
      "Kavrepalanchok Agriculture Knowledge Center",
      "Kavrepalanchok District"
    );
    const municipalOffice = makeContact(
      "Panchkhal Agriculture Section",
      "Panchkhal Municipality"
    );

    const ranked = rankAgricultureContacts(area, [
      districtOffice,
      municipalOffice,
    ]);

    expect(ranked[0].contact).toBe(municipalOffice);
    expect(ranked.map((entry) => entry.distanceKm)).toEqual([null, null]);
    expect(ranked.every((entry) => !entry.isClosestListed)).toBe(true);
  });
});
