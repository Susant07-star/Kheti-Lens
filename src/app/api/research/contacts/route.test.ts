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
    expect(parseNepalPhoneCandidate("977061451250")?.display).toBe(
      "+977 61 451250"
    );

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

  it("shows active district partners in demo mode even when they are non-demo and have no map pin", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      expect(url.pathname).toBe("/rest/v1/partner_organizations");
      expect(url.searchParams.get("is_active")).toBe("eq.true");
      expect(url.searchParams.get("district")).toBe("ilike.%Chitwan%");
      expect(url.searchParams.has("is_demo")).toBe(false);
      return new Response(
        JSON.stringify([
          {
            display_name: "Test Chitwan Agriculture Office",
            organization_type: "krishi_gyan_kendra",
            is_demo: false,
            district: "Chitwan",
            municipality: "Bharatpur",
            service_area: null,
            phone_display: "9800000000",
            website_url: null,
            verified_source_url: null,
            latitude: null,
            longitude: null,
          },
        ]),
        { status: 200 }
      );
    });

    const envelope = await fetchAgricultureContactsContext(
      {
        mode: "manual_locality",
        district: "Chitwan",
        municipality: "Ratnanagar",
        confirmed_at: "2026-12-17T14:25:00.000Z",
      },
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: {
          NEXT_PUBLIC_AGRICULTURE_CONTACTS_MODE: "demo",
          NEXT_PUBLIC_SUPABASE_URL: "https://supabase.test",
          NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
          SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
        },
      }
    );

    expect(envelope.data?.contacts).toHaveLength(1);
    expect(envelope.data?.contacts[0]).toMatchObject({
      organization_name: "Test Chitwan Agriculture Office",
      phone_display: "9800000000",
      phone_e164: null,
      verification_status: "unverified",
    });
    expect(envelope.data?.contacts[0].office_location).toBeUndefined();
    expect(envelope.data?.listing_mode).toBe("official_search");
    expect(envelope.status).toBe("no_verified_contact");
  });

  it("rotates through comma-separated keys after rate limits and upstream failures", async () => {
    let tavilyRequestCount = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      if (String(input) === "https://api.tavily.com/search") {
        tavilyRequestCount += 1;
        const authorization = new Headers(init?.headers).get("Authorization");
        if (tavilyRequestCount === 1) {
          expect(authorization).toBe("Bearer primary-tavily-key");
          return new Response("rate limited", {
            status: 429,
            headers: { "Retry-After": "12" },
          });
        }
        if (tavilyRequestCount === 2) {
          expect(authorization).toBe("Bearer first-backup-key");
          return new Response("upstream unavailable", { status: 503 });
        }
        expect(authorization).toBe("Bearer second-backup-key");
        return new Response(
          JSON.stringify({
            results: [
              {
                title: "Agriculture Knowledge Center Kavrepalanchok",
                url: "https://akc.kavrepalanchok.gov.np/contact",
                content: "Official agriculture office for Kavrepalanchok District.",
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (String(input) === "https://akc.kavrepalanchok.gov.np/contact") {
        return new Response(
          "<html><body>Agriculture Knowledge Center Kavrepalanchok</body></html>",
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const envelope = await fetchAgricultureContactsContext(
      {
        mode: "manual_locality",
        district: "Kavrepalanchok",
        municipality: "Panchkhal Municipality",
        confirmed_at: "2026-12-17T14:25:00.000Z",
      },
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: {
          TAVILY_API_KEY: "primary-tavily-key, first-backup-key ",
          TAVILY_API_KEYS: " first-backup-key, second-backup-key ",
        },
      }
    );

    expect(tavilyRequestCount).toBe(3);
    expect(envelope.status).toBe("no_verified_contact");
    expect(envelope.data?.contacts).toHaveLength(1);
  });

  it("runs an advanced municipality fallback and accepts office terms in result content", async () => {
    let tavilyRequestCount = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      if (url === "https://api.tavily.com/search") {
        tavilyRequestCount += 1;
        const body = JSON.parse(String(init?.body ?? "{}"));
        if (tavilyRequestCount === 1) {
          expect(body.search_depth).toBe("basic");
          return new Response(JSON.stringify({ results: [] }), { status: 200 });
        }

        expect(body.search_depth).toBe("advanced");
        expect(body.max_results).toBe(12);
        expect(body.query).toContain("Panchkhal Municipality");
        expect(body.query).toContain("कृषि शाखा");
        return new Response(
          JSON.stringify({
            results: [
              {
                title: "Panchkhal Municipality Contact Directory",
                url: "https://panchkhalmun.gov.np/contact",
                content:
                  "Agriculture Section (Krishi Shakha) serving Panchkhal Municipality, Kavrepalanchok.",
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "https://panchkhalmun.gov.np/contact") {
        return new Response(
          "<html><body>Agriculture Section serving Panchkhal Municipality</body></html>",
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const envelope = await fetchAgricultureContactsContext(
      {
        mode: "manual_locality",
        district: "Kavrepalanchok",
        municipality: "Panchkhal Municipality",
        confirmed_at: "2026-12-17T14:25:00.000Z",
      },
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: { TAVILY_API_KEY: "test-tavily-key" },
      }
    );

    expect(tavilyRequestCount).toBe(2);
    expect(envelope.data?.contacts).toHaveLength(1);
    expect(envelope.data?.contacts[0].source_url).toBe(
      "https://panchkhalmun.gov.np/contact"
    );
    expect(envelope.data?.contacts[0].phone_e164).toBeNull();
  });

  it("keeps a relevant official listing when its source temporarily returns HTTP 503", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "https://api.tavily.com/search") {
        return new Response(
          JSON.stringify({
            results: [
              {
                title: "Agriculture Knowledge Center Kavrepalanchok",
                url: "https://akc.kavrepalanchok.gov.np/contact",
                content: "Official agriculture office for Kavrepalanchok District.",
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "https://akc.kavrepalanchok.gov.np/contact") {
        return new Response("Temporarily unavailable", { status: 503 });
      }
      return new Response("Not Found", { status: 404 });
    });

    const envelope = await fetchAgricultureContactsContext(
      {
        mode: "manual_locality",
        district: "Kavrepalanchok",
        municipality: "Panchkhal Municipality",
        confirmed_at: "2026-12-17T14:25:00.000Z",
      },
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: { TAVILY_API_KEY: "test-tavily-key" },
      }
    );

    expect(envelope.data?.contacts).toHaveLength(1);
    expect(envelope.data?.contacts[0].verification_status).toBe("unverified");
    expect(envelope.data?.contacts[0].phone_e164).toBeNull();
  });

  it("verifies phone numbers against cited source HTML, attaches sourced Nominatim office coordinates, and withholds phone_e164 for unverified numbers", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);

      if (url === "https://api.tavily.com/search") {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const headers = new Headers(init?.headers);
        expect(headers.get("Authorization")).toBe("Bearer test-tavily-key");
        expect(body.query).toContain("Bharatpur, Chitwan District, Nepal");
        expect(JSON.stringify(body)).not.toContain("27.6833");
        expect(JSON.stringify(body)).not.toContain("84.4333");
        expect(body.search_depth).toBe("basic");
        expect(body.include_raw_content).toBe("text");

        return new Response(
          JSON.stringify({
            results: [
              {
                title: "Welcome | Bharatpur Metropolitan City Agriculture Section",
                url: "https://bharatpurmun.gov.np/en/contact",
                content: "Official agriculture services for Bharatpur, Chitwan.",
                raw_content: "Agriculture Section phone 056-520054",
              },
              {
                title: "Agriculture Knowledge Center Chitwan",
                url: "https://akcchitwan.bagamati.gov.np/contact",
                content: "Agriculture services for Chitwan District.",
                raw_content:
                  "Agriculture Knowledge Center Chitwan. Phone: 056-599999",
              },
              {
                title:
                  "Livestock Research, Development and Training Center | Pokhara",
                url: "https://lrdtc.gandaki.gov.np/contact",
                content:
                  "Livestock research and agriculture services in Kaski.",
                raw_content: "Agriculture office, Pokhara",
              },
              {
                title: "Fake Agriculture Office",
                url: "https://bharatpur.gov.np.example.com/contact",
                content: "Agriculture services for Bharatpur, Chitwan.",
              },
            ],
          }),
          { status: 200 }
        );
      }

      if (url === "https://bharatpurmun.gov.np/en/contact") {
        return new Response(
          '<html><body>Agriculture Section <a href="tel:+97756520054">Call</a></body></html>',
          { status: 200 }
        );
      }

      if (url === "https://akcchitwan.bagamati.gov.np/contact") {
        return new Response(
          "<html><body>Agriculture Knowledge Center Chitwan</body></html>",
          { status: 200 }
        );
      }

      if (url.startsWith("https://nominatim.openstreetmap.org/search")) {
        const geocodeQuery = new URL(url).searchParams.get("q") ?? "";
        expect(geocodeQuery).toContain("Bharatpur");
        expect(geocodeQuery).toContain("Chitwan");
        if (geocodeQuery.includes("Bharatpur Metropolitan City Agriculture Section")) {
          return new Response(
            JSON.stringify([
              {
                lat: "27.673224",
                lon: "84.438268",
                display_name:
                  "Bharatpur Metropolitan City Agriculture Section, Chitwan, Nepal",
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
        TAVILY_API_KEY: "test-tavily-key",
      },
    });

    expect(envelope.source).toBe(AGRICULTURE_CONTACTS_SOURCE);
    expect(envelope.status).toBe("available");
    expect(envelope.geographic_resolution).toBe("ward");
    expect(envelope.data?.research_provider).toBe("Tavily Search");
    expect(envelope.data?.contacts).toHaveLength(2);
    expect(
      fetchMock.mock.calls.some(
        ([input]) => String(input) === "https://example.com/contact"
      )
    ).toBe(false);

    const verifiedContact = envelope.data!.contacts[0];
    expect(verifiedContact.organization_name).toBe(
      "Bharatpur Metropolitan City Agriculture Section"
    );
    expect(verifiedContact.verification_status).toBe("verified");
    expect(verifiedContact.phone_e164).toBe("+97756520054");
    expect(verifiedContact.office_location).toEqual({
      latitude: 27.673224,
      longitude: 84.438268,
      location_source: "OpenStreetMap Nominatim (Nepal office lookup)",
      address_label:
        "Bharatpur Metropolitan City Agriculture Section, Chitwan, Nepal",
      maps_url:
        "https://www.google.com/maps/search/?api=1&query=27.673224%2C84.438268",
    });

    const unverifiedContact = envelope.data!.contacts[1];
    expect(unverifiedContact.verification_status).toBe("unverified");
    expect(unverifiedContact.phone_display).toBe("056-599999");
    expect(unverifiedContact.phone_e164).toBeNull();
    expect(unverifiedContact.service_area).toBe("Chitwan District");
    expect(unverifiedContact.office_location).toBeUndefined();
  });

  it("returns status no_verified_contact when a local official listing has no source-verified phone", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "https://api.tavily.com/search") {
        return new Response(
          JSON.stringify({
            results: [
              {
                title: "Agriculture Knowledge Center Kavrepalanchok",
                url: "https://akc.kavrepalanchok.gov.np/contact",
                content: "Official agriculture office for Kavrepalanchok District.",
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url === "https://akc.kavrepalanchok.gov.np/contact") {
        return new Response(
          "<html><body>Agriculture Knowledge Center Kavrepalanchok</body></html>",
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
      env: { TAVILY_API_KEY: "test-tavily-key" },
    });

    expect(envelope.status).toBe("no_verified_contact");
    expect(envelope.data?.contacts).toHaveLength(1);
    expect(envelope.data?.contacts[0].phone_e164).toBeNull();
    expect(envelope.data?.contacts[0].verification_status).toBe("unverified");
    expect(envelope.data?.generic_referral_note).toContain(
      "Panchkhal Municipality"
    );
    expect(envelope.data?.generic_referral_note).toContain(
      "Kavrepalanchok Agriculture Knowledge Center"
    );
  });

  it("returns an explicit unavailable state when the server-only Tavily key is missing", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const envelope = await fetchAgricultureContactsContext(
      {
        mode: "manual_locality",
        district: "Kavrepalanchok",
        municipality: "Panchkhal Municipality",
        confirmed_at: "2026-12-17T14:25:00.000Z",
      },
      { fetchImpl: fetchMock, now: fixedNow, env: {} }
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(envelope.status).toBe("unavailable");
    expect(envelope.error_message).toContain("TAVILY_API_KEY");
  });

  it("surfaces Tavily rate limits and retry timing without retrying", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("rate limited", {
        status: 429,
        headers: { "Retry-After": "12" },
      })
    );
    const envelope = await fetchAgricultureContactsContext(
      {
        mode: "manual_locality",
        district: "Kavrepalanchok",
        municipality: "Panchkhal Municipality",
        confirmed_at: "2026-12-17T14:25:00.000Z",
      },
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: { TAVILY_API_KEY: "test-tavily-key" },
      }
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(envelope.status).toBe("unavailable");
    expect(envelope.error_message).toContain("HTTP 429");
    expect(envelope.error_message).toContain("Retry-After: 12");
  });

  it("explains how to recover when Tavily rejects the configured key without exposing it", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("unauthorized", { status: 401 })
    );
    const envelope = await fetchAgricultureContactsContext(
      {
        mode: "manual_locality",
        district: "Kavrepalanchok",
        municipality: "Panchkhal Municipality",
        confirmed_at: "2026-12-17T14:25:00.000Z",
      },
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: { TAVILY_API_KEY: "test-tavily-key" },
      }
    );

    expect(envelope.status).toBe("unavailable");
    expect(envelope.error_message).toContain("TAVILY_API_KEY");
    expect(envelope.error_message).toContain("restart Next.js");
    expect(envelope.error_message).not.toContain("test-tavily-key");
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
    vi.stubEnv("TAVILY_API_KEY", "test-tavily-key");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(
        JSON.stringify({ results: [] }),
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
    const requestHeaders = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(requestHeaders.get("Authorization")).toBe("Bearer test-tavily-key");
  });
});
