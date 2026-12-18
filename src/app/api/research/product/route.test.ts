import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchProductResearch,
  parseProductResearchRequest,
  ProductResearchValidationError,
} from "@/lib/server/product-research";
import { POST } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const request = {
  product_name: "Example Fungicide 50% WP",
  active_ingredient: "example ingredient",
  formulation: "50% WP",
  crop: "tomato",
  target_pest: "early blight",
};

describe("product research request parsing", () => {
  it("requires product and crop context but allows pest details to be unknown", () => {
    expect(parseProductResearchRequest(request)).toEqual({
      productName: request.product_name,
      activeIngredient: request.active_ingredient,
      formulation: request.formulation,
      crop: request.crop,
      targetPest: request.target_pest,
    });
    expect(() => parseProductResearchRequest({ ...request, crop: " " })).toThrow(
      ProductResearchValidationError
    );
    expect(() => parseProductResearchRequest({ ...request, product_name: "x".repeat(121) })).toThrow(
      ProductResearchValidationError
    );
    expect(parseProductResearchRequest({
      product_name: "Example Fungicide",
      crop: "tomato",
    }).targetPest).toBeUndefined();
  });
});

describe("fetchProductResearch", () => {
  it("uses server-side Tavily search and labels allowlisted excerpts as unverified, without web dosage", async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      expect(new Headers(init?.headers).get("Authorization")).toBe(
        "Bearer test-tavily-key"
      );
      expect(body.query).toContain('trade name "Example Fungicide 50% WP"');
      expect(body.query).toContain('crop "tomato"');
      expect(body.include_answer).toBe(false);
      expect(body.include_raw_content).toBe(false);
      expect(body.include_domains_mode).toBe("restrict");
      return new Response(
        JSON.stringify({
          results: [
            {
              title: "Official registered pesticide list",
              url: "https://npponepal.gov.np/resources/registered-list.pdf",
              published_date: "2026-01-01",
              content: "Official Nepal product registration reference. Sample dose excerpt.",
            },
            {
              title: "Manufacturer page with similar product",
              url: "https://manufacturer.example/product",
              content: "untrusted result",
            },
            {
              title: "Unsafe URL",
              url: "http://npponepal.gov.np/insecure",
            },
          ],
        }),
        { status: 200 }
      );
    });

    const envelope = await fetchProductResearch(
      parseProductResearchRequest(request),
      {
        env: { TAVILY_API_KEY: "test-tavily-key" },
        fetchImpl: fetchMock,
        now: () => new Date("2026-12-18T00:00:00.000Z"),
      }
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(envelope.status).toBe("available");
    expect(envelope.data?.sources).toEqual([
      {
        title: "Official registered pesticide list",
        url: "https://npponepal.gov.np/resources/registered-list.pdf",
        excerpt: "Official Nepal product registration reference. Sample dose excerpt.",
        excerpt_status: "unverified_search_excerpt",
        published_date: "2026-01-01",
        source_scope: "nepal_official",
      },
    ]);
    expect(envelope.data?.source_lookup_status).toBe("sources_found");
    expect(envelope.data?.web_dosage_and_phi).toBeNull();
    expect(envelope.data?.label_match_status).toBe("not_verified");
    expect(envelope.data?.sources[0]?.excerpt_status).toBe(
      "unverified_search_excerpt"
    );
    expect(envelope.data?.sources[0]?.excerpt).toContain("Sample dose excerpt");
  });

  it("makes the absence of a Tavily key explicit without fallback data", async () => {
    const envelope = await fetchProductResearch(
      parseProductResearchRequest(request),
      { env: {} }
    );
    expect(envelope.status).toBe("unavailable");
    expect(envelope.error_message).toContain("TAVILY_API_KEY");
    expect(envelope.data?.sources).toEqual([]);
    expect(envelope.data?.source_lookup_status).toBe("not_searched");
    expect(envelope.data?.web_dosage_and_phi).toBeNull();
  });
});

describe("POST /api/research/product", () => {
  it("rejects malformed input and disables caching", async () => {
    const invalid = await POST(
      new Request("http://localhost/api/research/product", {
        method: "POST",
        body: "{}",
      })
    );
    expect(invalid.status).toBe(400);

    vi.stubEnv("TAVILY_API_KEY", "test-tavily-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ results: [] }), { status: 200 })
      )
    );
    const valid = await POST(
      new Request("http://localhost/api/research/product", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      })
    );
    expect(valid.status).toBe(200);
    expect(valid.headers.get("Cache-Control")).toBe("no-store");
  });
});
