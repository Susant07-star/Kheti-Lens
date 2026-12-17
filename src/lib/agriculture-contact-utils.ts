import type {
  AgricultureContactItem,
  ConfirmedArea,
} from "@/types/context";
import type { UiConfirmedArea } from "@/types/ui";

export interface RankedAgricultureContact {
  contact: AgricultureContactItem;
  distanceKm: number | null;
  isClosestListed: boolean;
}

function normalizeLocality(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b(sub-)?metropolitan city\b|\bmunicipality\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function getLocalityRank(
  contact: AgricultureContactItem,
  area: UiConfirmedArea
): number {
  const serviceArea = normalizeLocality(
    `${contact.service_area ?? ""} ${contact.organization_name}`
  );
  const municipality = area.municipality
    ? normalizeLocality(area.municipality)
    : "";
  const district = area.district ? normalizeLocality(area.district) : "";

  if (municipality && serviceArea.includes(municipality)) return 0;
  if (district && serviceArea.includes(district)) return 1;
  return 2;
}

function distanceFromConfirmedGps(
  area: UiConfirmedArea,
  contact: AgricultureContactItem
): number | null {
  const office = contact.office_location;
  if (
    area.mode !== "GPS_CONFIRMED" ||
    area.latitude === null ||
    area.longitude === null ||
    !office ||
    !Number.isFinite(office.latitude) ||
    !Number.isFinite(office.longitude)
  ) {
    return null;
  }

  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(office.latitude - area.latitude);
  const longitudeDelta = radians(office.longitude - area.longitude);
  const startLatitude = radians(area.latitude);
  const endLatitude = radians(office.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(startLatitude) *
      Math.cos(endLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;

  return (
    6371.0088 *
    2 *
    Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
  );
}

export function rankAgricultureContacts(
  area: UiConfirmedArea,
  contacts: readonly AgricultureContactItem[]
): RankedAgricultureContact[] {
  const hasConfirmedGps =
    area.mode === "GPS_CONFIRMED" &&
    area.latitude !== null &&
    area.longitude !== null;

  const ranked = contacts
    .map((contact, index) => ({
      contact,
      index,
      distanceKm: distanceFromConfirmedGps(area, contact),
      localityRank: getLocalityRank(contact, area),
    }))
    .sort((a, b) => {
      if (hasConfirmedGps) {
        if (a.distanceKm !== null && b.distanceKm !== null) {
          return a.distanceKm - b.distanceKm || a.localityRank - b.localityRank;
        }
        if (a.distanceKm !== null) return -1;
        if (b.distanceKm !== null) return 1;
      }

      return a.localityRank - b.localityRank || a.index - b.index;
    });

  const closestIndex = hasConfirmedGps
    ? ranked.findIndex((entry) => entry.distanceKm !== null)
    : -1;

  return ranked.map((entry, index) => ({
    contact: entry.contact,
    distanceKm: entry.distanceKm,
    isClosestListed: index === closestIndex,
  }));
}

export function toContactSearchArea(area: UiConfirmedArea): ConfirmedArea {
  if (
    area.mode === "VISUAL_ONLY" ||
    !area.district?.trim() ||
    !area.municipality?.trim()
  ) {
    return { mode: "none" };
  }

  return {
    mode: "manual_locality",
    district: area.district.trim(),
    municipality: area.municipality.trim(),
    ...(area.ward ? { ward: area.ward } : {}),
    locality_label: area.displayLabelEn,
    confirmed_at: area.confirmedAt,
  };
}
