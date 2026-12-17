import { describe, expect, it } from "vitest";
import {
  getGeminiServerConfig,
  getOpenMeteoBaseUrl,
  getOrderedSearchGroundingModelChain,
  getOrderedTriageModelChain,
  getSupabaseServerConfig,
  parseGeminiApiKeys,
  ServerEnvError,
} from "./env";

describe("parseGeminiApiKeys", () => {
  it("trims, filters empty segments, and deduplicates comma-separated keys", () => {
    const keys = parseGeminiApiKeys(" key-alpha , , key-beta , key-alpha ");
    expect(keys).toEqual(["key-alpha", "key-beta"]);
  });

  it("throws ServerEnvError without exposing values when GEMINI_API_KEYS is missing or blank", () => {
    expect(() => parseGeminiApiKeys(undefined)).toThrowError(ServerEnvError);
    expect(() => parseGeminiApiKeys("   ,  ")).toThrowError(
      /did not contain any usable/
    );
  });
});

describe("getGeminiServerConfig", () => {
  it("applies approved default Live and triage models when optional model vars are omitted", () => {
    const config = getGeminiServerConfig({
      GEMINI_API_KEYS: "test-key-1",
    });

    expect(config.apiKeys).toEqual(["test-key-1"]);
    expect(config.livePrimaryModel).toBe("gemini-4-live");
    expect(config.liveFallbackModel).toBe("gemini-3.8-live");
    expect(config.triagePrimaryModel).toBe("gemini-4-hydrogen");
    expect(getOrderedTriageModelChain(config.triagePrimaryModel)).toEqual([
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-3.6-flash",
      "gemini-3.5-flash-lite",
    ]);
    expect(
      getOrderedSearchGroundingModelChain(config.triagePrimaryModel)
    ).toEqual([
      "gemini-2.5-flash",
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-3.6-flash",
      "gemini-3.5-flash-lite",
    ]);
  });

  it("rejects deprecated gemini-2.5-flash and unverified gemini-3.7 models explicitly", () => {
    expect(() =>
      getGeminiServerConfig({
        GEMINI_API_KEYS: "secret-key-do-not-leak",
        GEMINI_TRIAGE_PRIMARY_MODEL: "gemini-2.5-flash",
      })
    ).toThrowError(/deprecated "gemini-2.5-flash"/);

    try {
      getGeminiServerConfig({
        GEMINI_API_KEYS: "secret-key-do-not-leak",
        GEMINI_TRIAGE_PRIMARY_MODEL: "gemini-3.7-flash",
      });
      expect.fail("Expected getGeminiServerConfig to reject gemini-3.7-flash");
    } catch (error) {
      expect(error).toBeInstanceOf(ServerEnvError);
      expect((error as Error).message).not.toContain("secret-key-do-not-leak");
    }
  });

  it("rejects using a Flash model in a Live audio/video model slot", () => {
    expect(() =>
      getGeminiServerConfig({
        GEMINI_API_KEYS: "test-key-1",
        GEMINI_LIVE_PRIMARY_MODEL: "gemini-3.8-flash",
      })
    ).toThrowError(/unapproved Live model/);
  });
});

describe("getOpenMeteoBaseUrl & getSupabaseServerConfig", () => {
  it("returns default Open-Meteo HTTPS endpoint and rejects non-HTTPS URLs", () => {
    expect(getOpenMeteoBaseUrl({})).toBe(
      "https://api.open-meteo.com/v1/forecast"
    );
    expect(() =>
      getOpenMeteoBaseUrl({
        OPEN_METEO_BASE_URL: "http://api.open-meteo.com/v1/forecast",
      })
    ).toThrowError(/must use https/);
  });

  it("returns null when Supabase env vars are not yet configured", () => {
    expect(getSupabaseServerConfig({})).toBeNull();
    expect(
      getSupabaseServerConfig({
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-public",
      })
    ).toEqual({
      url: "https://example.supabase.co",
      anonKey: "anon-public",
      serviceRoleKey: null,
    });
  });
});
