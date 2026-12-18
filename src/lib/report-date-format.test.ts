import { describe, expect, it } from "vitest";
import { formatReportDateTime } from "./report-date-format";

describe("formatReportDateTime", () => {
  it("formats timestamps in Nepal time without exposing ISO syntax", () => {
    const formatted = formatReportDateTime("2026-12-18T06:26:00.000Z");

    expect(formatted).toContain("18 Dec 2026");
    expect(formatted).toContain("Nepal Time");
    expect(formatted).not.toContain("T06:26");
  });

  it("uses the Nepali report form when requested", () => {
    const formatted = formatReportDateTime(
      "2026-12-18T06:26:00.000Z",
      true
    );

    expect(formatted).toContain("नेपाल समय");
    expect(formatted).not.toContain("Nepal Time");
  });

  it("labels missing and invalid timestamps rather than printing invalid dates", () => {
    expect(formatReportDateTime(null)).toBe("Not recorded");
    expect(formatReportDateTime("not-a-date")).toBe("Not recorded");
    expect(formatReportDateTime(undefined, true)).toBe("उपलब्ध छैन");
  });
});
