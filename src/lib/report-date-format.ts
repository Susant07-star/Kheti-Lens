const ENGLISH_DATE_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Kathmandu",
});

const NEPALI_DATE_FORMATTER = new Intl.DateTimeFormat("ne-NP", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Kathmandu",
});

export function formatReportDateTime(
  value: string | null | undefined,
  nepali = false
): string {
  if (!value) {
    return nepali ? "उपलब्ध छैन" : "Not recorded";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return nepali ? "उपलब्ध छैन" : "Not recorded";
  }

  const formatter = nepali
    ? NEPALI_DATE_FORMATTER
    : ENGLISH_DATE_FORMATTER;
  const formatted = formatter.format(date);
  return nepali
    ? `${formatted} (नेपाल समय)`
    : `${formatted} (Nepal Time)`;
}
