import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AGRICULTURE_CONTACTS_SOURCE,
  doesSourceTextContainPhone,
  fetchAgricultureContactsContext,
  parseNepalPhoneCandidate,
} from "@/lib/server/agriculture-contacts";
import type { ConfirmedArea } from "@/types/context";
import { POST } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("parseNepalPhoneCandidate & doesSourceTextContainPhone", () => {
  it("normalizes Nepal landline/mobile numbers and matches Devanagari digits on official .gov.np HTML", () => {
    const parsed = parseNepalPhoneCandidate("056-520054");
    expect(parsed).toEqual({
      display: "056-520054",
      comparableSubscriberDigits: "6520054",
      e164: "+97756520054",
    });

    const govHtml = `
      <html>
        <head><script>const timestamp = 179756520054999;</script></head>
        <body>
          <h1>कृषि ज्ञान केन्द्र, चितवन</h1>
          <p>सम्पर्क फोन: ०५६-५२००५४</p>
        </body>
      </html>
    `;
    expect(doesSourceTextContainPhone(govHtml, parsed!.comparableSubscriberDigits)).toBe(
      true
    );

    // Ensure script-only timestamps never trigger a false positive when visible text lacks the phone number.
    const scriptOnlyHtml = `<html><head><script>const ts = 179756520054;</script></head><body>No phone listed</body></html>`;
    expect(
      doesSourceTextContainPhone(scriptOnlyHtml, parsed!.comparableSubscriberDigits)
    ).toBe(false);
  });
});

describe("fetchAgricultureContactsContext", () => {
  const fixedNow = () => new Date("2026-12-17T14:30:00.000Z");

  it("verifies phone numbers against cited source HTML, attaches sourced Nominatim office coordinates, and withholds phone_e164 for unverified numbers", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);

      if (url.includes("generativelanguage.googleapis.com")) {
        // Confirm exact farmer GPS coordinates are never leaked into contact search prompt.
        const body = JSON.parse(String(init?.body ?? "{}"));
        const promptText = String(body?.contents?.[0]?.parts?.[0]?.text ?? "");
        expect(promptText).not.toContain("27.6833");
        expect(promptText).not.toContain("84.4333");
        expect(promptText).toContain("Bharatpur, Chitwan District, Nepal");

        return new Response(
          JSON.stringify({
            modelVersion: "gemini-2.5-flash",
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        contacts: [
                          {
                            organization_name:
                              "Bharatpur Metropolitan City Agriculture Section (Krishi Shakha)",
                            person_or_office_name: "Municipal Agriculture Helpdesk",
                            role: "Municipal Krishi Shakha",
                            service_area: "Bharatpur, Chitwan",
                            phone_display: "056-520054",
                            source_url: "https://bharatpurmun.gov.np/en/contact",
                            source_title: "Bharatpur Metropolitan City Contact",
                          },
                          {
                            organization_name: "Agriculture Knowledge Center Chitwan",
                            person_or_office_name: "Information Officer",
                            service_area: "Chitwan District",
                            phone_display: "056-599999",
                            source_url: "https://akcchitwan.bagamati.gov.np/contact",
                            source_title: "AKC Chitwan",
                          },
                          {
                            organization_name: "Unverified External Listing",
                            phone_display: "9800000000",
                            source_url: "https://example.com/contact",
                            source_title: "External Listing",
                          },
                        ],
                      }),
                    },
                  ],
                },
                groundingMetadata: { groundingChunks: [] },
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url === "https://bharatpurmun.gov.np/en/contact") {
        return new Response(
          "<html><body>Agriculture Section Tel: ०५६-५२००५४</body></html>",
          { status: 200 }
        );
      }

      if (url === "https://akcchitwan.bagamati.gov.np/contact") {
        // Page does NOT contain 056-599999 -> must stay unverified with phone_e164: null!
        return new Response(
          "<html><body>General Office Page without that number</body></html>",
          { status: 200 }
        );
      }

      if (url.startsWith("https://nominatim.openstreetmap.org/search")) {
        if (url.includes("Bharatpur")) {
          return new Response(
            JSON.stringify([
              {
                lat: "27.673224",
                lon: "84.438268",
                display_name: "Bharatpur Metropolitan City Office, Chitwan, Nepal",
              },
            ]),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify([]), { status: 200 });
      }

      return new Response("Not Found", { status: 404 });
    });

    const gpsArea: ConfirmedArea = {
      mode: "precise_gps",
      coordinates: { latitude: 27.6833, longitude: 84.4333 },
      district: "Chitwan",
      municipality: "Bharatpur",
      ward: "10",
      confirmed_at: "2026-12-17T14:25:00.000Z",
      consent_for_nearby_5km_query: true,
    };

    const envelope = await fetchAgricultureContactsContext(gpsArea, {
      fetchImpl: fetchMock,
      now: fixedNow,
      env: {
        GEMINI_API_KEYS: "key-1",
        GEMINI_TRIAGE_PRIMARY_MODEL: "gemini-4-hydrogen",
      },
    });

    expect(envelope.source).toBe(AGRICULTURE_CONTACTS_SOURCE);
    expect(envelope.status).toBe("available");
    expect(envelope.geographic_resolution).toBe("ward");
    expect(envelope.data?.model_used).toBe("gemini-2.5-flash");
    expect(envelope.data?.contacts).toHaveLength(2);
    expect(
      fetchMock.mock.calls.some(
        ([input]) => String(input) === "https://example.com/contact"
      )
    ).toBe(false);

    const verifiedContact = envelope.data!.contacts[0];
    expect(verifiedContact.verification_status).toBe("verified");
    expect(verifiedContact.phone_e164).toBe("+97756520054");
    expect(verifiedContact.office_location).toEqual({
      latitude: 27.673224,
      longitude: 84.438268,
      location_source: "OpenStreetMap Nominatim (Nepal office lookup)",
      address_label: "Bharatpur Metropolitan City Office, Chitwan, Nepal",
      maps_url:
        "https://www.openstreetmap.org/?mlat=27.673224&mlon=84.438268#map=15/27.673224/84.438268",
    });

    const unverifiedContact = envelope.data!.contacts[1];
    expect(unverifiedContact.verification_status).toBe("unverified");
    expect(unverifiedContact.phone_e164).toBeNull();
    expect(unverifiedContact.office_location).toBeUndefined();
  });

  it("returns status no_verified_contact with generic referral when no phone can be verified against its source", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(
          JSON.stringify({
            modelVersion: "gemini-3.8-flash",
            candidates: [
              {
                content: {
                  parts: [{ text: '{"contacts": []}' }],
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const manualArea: ConfirmedArea = {
      mode: "manual_locality",
      district: "Kavrepalanchok",
      municipality: "Panchkhal Municipality",
      confirmed_at: "2026-12-17T14:25:00.000Z",
    };

    const envelope = await fetchAgricultureContactsContext(manualArea, {
      fetchImpl: fetchMock,
      now: fixedNow,
      env: { GEMINI_API_KEYS: "key-1" },
    });

    expect(envelope.status).toBe("no_verified_contact");
    expect(envelope.data?.contacts).toEqual([]);
    expect(envelope.data?.generic_referral_note).toContain(
      "Panchkhal Municipality"
    );
    expect(envelope.data?.generic_referral_note).toContain(
      "Kavrepalanchok Agriculture Knowledge Center"
    );
  });

  it("returns unavailable for visual-only mode or GPS without administrative locality", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const visualOnly = await fetchAgricultureContactsContext(
      { mode: "none" },
      { fetchImpl: fetchMock, now: fixedNow, env: { GEMINI_API_KEYS: "key-1" } }
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(visualOnly.status).toBe("unavailable");
    expect(visualOnly.geographic_resolution).toBe("none");

    const gpsNoLocality = await fetchAgricultureContactsContext(
      {
        mode: "precise_gps",
        coordinates: { latitude: 27.7, longitude: 85.3 },
        confirmed_at: "2026-12-17T14:25:00.000Z",
        consent_for_nearby_5km_query: false,
      },
      { fetchImpl: fetchMock, now: fixedNow, env: { GEMINI_API_KEYS: "key-1" } }
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(gpsNoLocality.status).toBe("unavailable");
  });
});

describe("POST /api/research/contacts", () => {
  it("rejects invalid JSON or invalid area payload with HTTP 400", async () => {
    const badJson = await POST(
      new Request("http://localhost/api/research/contacts", {
        method: "POST",
        body: "{bad",
      })
    );
    expect(badJson.status).toBe(400);
    expect(badJson.headers.get("Cache-Control")).toBe("no-store");

    const badArea = await POST(
      new Request("http://localhost/api/research/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ area: { mode: "invalid" } }),
      })
    );
    expect(badArea.status).toBe(400);
  });

  it("returns 200 with normalized agriculture contacts envelope and no-store header", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "test-key-1");

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          modelVersion: "gemini-2.5-flash",
          candidates: [
            {
              content: { parts: [{ text: '{"contacts": []}' }] },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const response = await POST(
      new Request("http://localhost/api/research/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: {
            mode: "manual_locality",
            district: "Bardiya",
            municipality: "Rajapur Municipality",
            confirmed_at: "2026-12-17T14:25:00.000Z",
          },
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const payload = await response.json();
    expect(payload.status).toBe("no_verified_contact");
    expect(payload.data.generic_referral_note).toContain("Rajapur Municipality");
  });
});
