"use client";

import { useState } from "react";
import { AlertTriangle, ArrowUpRight, Camera, Download, Loader2, MapPin, Phone, RefreshCcw, ShieldCheck } from "lucide-react";
import { t } from "@/data/i18n";
import { rankAgricultureContacts } from "@/lib/agriculture-contact-utils";
import { downloadEvidencePacketPdf } from "@/lib/summary-pdf";
import { ShareCropCase } from "@/components/ShareCropCase";
import type {
  AgricultureContactsContextData,
  ContextEnvelope,
  NearbyReportsContextData,
  WeatherContextData,
} from "@/types/context";
import type {
  CapturedEvidenceFrame,
  EvidenceLedgerEntry,
  Language,
  TranscriptTurn,
  UiConfirmedArea,
} from "@/types/ui";
import type { FinalTriageReport } from "@/types/triage";
import type { VoiceHandoffHandler } from "@/lib/client/crop-case-handoff";

function buildGoogleMapsUrls(query: string, apiKey: string, coordinates?: string) {
  const mapQuery = coordinates ?? query;
  const searchUrl = new URL("https://www.google.com/maps/search/");
  searchUrl.searchParams.set("api", "1");
  searchUrl.searchParams.set("query", mapQuery);

  const directionsUrl = new URL("https://www.google.com/maps/dir/");
  directionsUrl.searchParams.set("api", "1");
  directionsUrl.searchParams.set("destination", mapQuery);

  const embedUrl = apiKey
    ? new URL(
        `https://www.google.com/maps/embed/v1/${coordinates ? "place" : "search"}`
      )
    : null;
  if (embedUrl) {
    embedUrl.searchParams.set("key", apiKey);
    embedUrl.searchParams.set("q", mapQuery);
  }

  return {
    embed: embedUrl?.toString() ?? null,
    open: searchUrl.toString(),
    directions: directionsUrl.toString(),
  };
}

function getOfficeMapUrls(
  latitude: number,
  longitude: number,
  query: string,
  apiKey: string
) {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < 26 ||
    latitude > 30.6 ||
    longitude < 80 ||
    longitude > 88.3
  ) {
    return null;
  }

  return buildGoogleMapsUrls(query, apiKey, `${latitude},${longitude}`);
}

function AgricultureOfficeMapCard({
  language,
  area,
  envelope,
  loading,
  onRetry,
}: {
  language: Language;
  area: UiConfirmedArea;
  envelope: ContextEnvelope<AgricultureContactsContextData> | null;
  loading: boolean;
  onRetry: () => void;
}) {
  const isNepali = language === "ne";
  const isDemoPartnerDirectory =
    envelope?.data?.listing_mode === "demo_partner_directory";
  const googleMapsApiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_API_KEY ?? "";
  const rankedContacts = rankAgricultureContacts(
    area,
    envelope?.data?.contacts ?? []
  );
  const mappedOffice = rankedContacts.find((entry) => {
    const location = entry.contact.office_location;
    return Boolean(
      location &&
        Number.isFinite(location.latitude) &&
        Number.isFinite(location.longitude) &&
        location.latitude >= 26 &&
        location.latitude <= 30.6 &&
        location.longitude >= 80 &&
        location.longitude <= 88.3
    );
  });
  const listedOffice = mappedOffice ?? rankedContacts[0] ?? null;
  const contact = listedOffice?.contact ?? null;
  const officeLocation = mappedOffice?.contact.office_location;
  const areaName = isNepali ? area.displayLabelNe : area.displayLabelEn;
  const mapSearchQuery = [
    contact?.organization_name,
    contact?.service_area,
    area.municipality,
    area.district,
    "Nepal",
  ]
    .filter(Boolean)
    .join(", ");
  const officeMapUrls = officeLocation
    ? getOfficeMapUrls(
        officeLocation.latitude,
        officeLocation.longitude,
        mapSearchQuery,
        googleMapsApiKey
      )
    : null;
  const mapUrls =
    officeMapUrls ?? buildGoogleMapsUrls(mapSearchQuery, googleMapsApiKey);
  const hasGpsDistance =
    Boolean(
      officeMapUrls &&
        area.mode === "GPS_CONFIRMED" &&
        listedOffice &&
        listedOffice.distanceKm !== null
    );

  return (
    <section className="overflow-hidden rounded-2xl bg-white ring-1 ring-emerald-900/10">
      <div className="grid sm:grid-cols-[minmax(0,0.9fr)_minmax(16rem,1.1fr)]">
        <div className="min-w-0 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#EAF6EF] text-[#0F3D2E]">
              <MapPin aria-hidden="true" className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold leading-snug text-[#123D2F]">
                {isDemoPartnerDirectory
                  ? "Kheti Lens demo partner near this area"
                  : hasGpsDistance
                  ? isNepali
                    ? "नजिकको सूचीबद्ध कृषि कार्यालय"
                    : "Closest listed office with a mapped location"
                  : isNepali
                    ? "यस क्षेत्रको कृषि कार्यालय"
                    : contact
                      ? "Agriculture contact for this area"
                      : "Agriculture office for this area"}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-stone-600">
                {isNepali ? areaName : `Serving ${areaName}`}
              </p>
            </div>
          </div>

          {contact ? (
            <div className="mt-4 border-l-2 border-emerald-200 pl-3">
              <h3 className="break-words text-sm font-bold text-stone-900">
                {contact.organization_name}
              </h3>
              {contact.is_demo_listing && (
                <p className="mt-1 rounded-md bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-900">
                  DEMO LISTING · not an official public office
                </p>
              )}
              {contact.service_area && (
                <p className="mt-1 break-words text-xs text-stone-600">
                  {contact.service_area}
                </p>
              )}
              <div className="mt-2 flex items-start gap-2 text-xs">
                <Phone aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-800" />
                {contact.phone_e164 ? (
                  <a
                    href={`tel:${contact.phone_e164}`}
                    className="font-semibold text-emerald-900 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
                  >
                    {contact.phone_display ?? contact.phone_e164}
                  </a>
                ) : contact.phone_display ? (
                  <span className="break-words text-stone-700">
                    {contact.phone_display} · {contact.is_demo_listing ? "demo number · display only" : (isNepali ? "unverified number" : "unverified number")}
                  </span>
                ) : (
                  <span className="text-stone-600">
                    {isNepali ? "सार्वजनिक फोन नम्बर छैन" : "No public phone listed"}
                  </span>
                )}
              </div>
              {(contact.is_demo_listing ? contact.website_url : contact.source_url) && <a
                href={(contact.is_demo_listing ? contact.website_url : contact.source_url)!}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-emerald-900 underline underline-offset-2 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
              >
                {isNepali ? "आधिकारिक सम्पर्क विवरण" : contact.is_demo_listing ? "Website" : "Official contact listing"}
                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
              </a>}
            </div>
          ) : (
            <div className="mt-4 rounded-xl bg-stone-50 p-3 text-xs leading-relaxed text-stone-700">
              <p>
                {loading
                  ? isNepali
                    ? "स्थानीय कृषि कार्यालय खोज्दैछ..."
                    : "Searching for local agriculture offices..."
                  : envelope?.status === "unavailable"
                    ? isNepali
                      ? "कृषि कार्यालय खोज अहिले उपलब्ध छैन।"
                      : "Office search is temporarily unavailable."
                    : isNepali
                      ? "यस क्षेत्रका लागि आधिकारिक कृषि कार्यालय भेटिएन। नजिकको पालिका कृषि शाखामा सोध्नुहोस्।"
                      : "No matching official agriculture office listing was found for this area. Ask your municipal Agriculture Section."}
              </p>
              {!loading && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-2 min-h-9 rounded-lg px-2 font-bold text-emerald-900 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
                >
                  {isNepali ? "फेरि खोज्नुहोस्" : "Try again"}
                </button>
              )}
            </div>
          )}

          {mapUrls && hasGpsDistance && listedOffice?.distanceKm != null && (
            <p className="mt-3 text-xs font-semibold tabular-nums text-stone-700">
              ~{listedOffice.distanceKm.toFixed(1)} km {isNepali ? "सीधा दूरी" : "straight-line"}
            </p>
          )}
        </div>

        <div className="min-w-0 border-t border-stone-100 bg-[#F5F7F2] p-2.5 sm:border-t-0 sm:border-l sm:p-3">
          {mapUrls.embed ? (
            <>
              <iframe
                title={
                  isNepali
                    ? `${contact?.organization_name ?? areaName} को नक्सा`
                    : `Map showing ${contact?.organization_name ?? areaName}`
                }
                src={mapUrls.embed}
                loading="lazy"
                allowFullScreen
                referrerPolicy="strict-origin-when-cross-origin"
                className="h-48 w-full rounded-xl border-0 sm:h-56"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-2">
                <span className="text-[10px] text-stone-500">Google Maps</span>
                <a
                  href={mapUrls.open}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-[#0F3D2E] hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
                >
                  {isNepali ? "Google नक्सा खोल्नुहोस्" : "Open in Google Maps"}
                  <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                </a>
                {contact && (
                  <a
                    href={mapUrls.directions}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-[#0F3D2E] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
                  >
                    {isNepali ? "दिशानिर्देश" : "Directions"}
                    <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <p className="px-1 pb-1 text-[10px] leading-relaxed text-stone-500">
                {isNepali
                  ? "नक्साको पिन सार्वजनिक स्रोतमा आधारित छ; जानुअघि कार्यालयसँग स्थान पुष्टि गर्नुहोस्।"
                  : "The office pin is based on public map data; confirm the address before traveling."}
              </p>
            </>
          ) : (
            <div className="flex min-h-48 flex-col justify-center rounded-xl border border-dashed border-stone-300 bg-white/70 p-4 text-center sm:min-h-56">
              <MapPin aria-hidden="true" className="mx-auto h-5 w-5 text-stone-400" />
              <p className="mt-2 text-xs font-bold text-stone-700">
                {isNepali ? "Google नक्सामा कार्यालय हेर्नुहोस्" : "Open the office in Google Maps"}
              </p>
              <p className="mx-auto mt-1 max-w-xs text-[11px] leading-relaxed text-stone-500">
                {contact
                  ? isNepali
                    ? "Google नक्सामा यो कार्यालयको खोज नतिजा खोल्नुहोस्।"
                    : "The office search will open in Google Maps."
                  : isNepali
                    ? "यो पालिका र जिल्लामा JTA वा कृषि ज्ञान केन्द्र खोज्नुहोस्।"
                    : "Search for a JTA or Agriculture Knowledge Center in this municipality and district."}
              </p>
              {(contact || area.municipality || area.district) && (
                <a
                  href={mapUrls.open}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mx-auto mt-2 inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-[#0F3D2E] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
                >
                  {isNepali
                    ? contact
                      ? "नक्सामा कार्यालय खोज्नुहोस्"
                      : "यो क्षेत्र नक्सामा खोज्नुहोस्"
                    : contact
                      ? "Search this office on Google Maps"
                      : "Search JTA offices on Google Maps"}
                  <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

interface TriageResultViewProps {
  language: Language;
  area: UiConfirmedArea;
  evidenceFrames: CapturedEvidenceFrame[];
  farmerNotes: string;
  result: FinalTriageReport | null;
  ledger: EvidenceLedgerEntry[];
  transcript: TranscriptTurn[];
  weatherEnvelope: ContextEnvelope<WeatherContextData> | null;
  nearbyReportsEnvelope: ContextEnvelope<NearbyReportsContextData> | null;
  agricultureContactsEnvelope:
    | ContextEnvelope<AgricultureContactsContextData>
    | null;
  agricultureContactsLoading: boolean;
  pregeneratedPdfPromise?: Promise<Blob> | null;
  onRetryAgricultureContacts: () => void;
  onRetakeScan: () => void;
  onStartNewCase: () => void;
  onRegisterVoiceHandoff: (handler: VoiceHandoffHandler | null) => void;
}

export function TriageResultView({
  language,
  area,
  evidenceFrames,
  farmerNotes,
  result,
  ledger,
  transcript,
  weatherEnvelope,
  nearbyReportsEnvelope,
  agricultureContactsEnvelope,
  agricultureContactsLoading,
  pregeneratedPdfPromise,
  onRetryAgricultureContacts,
  onRetakeScan,
  onStartNewCase,
  onRegisterVoiceHandoff,
}: TriageResultViewProps) {
  const copy = t(language);
  const isNepali = language === "ne";
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const stateTitle = result
    ? {
        HEALTHY_OR_NO_ISSUE_VISIBLE: isNepali
          ? "स्पष्ट समस्या देखिएन"
          : "No clear issue visible",
        NEED_CLEARER_IMAGE: isNepali
          ? "थप स्पष्ट जानकारी चाहिन्छ"
          : "More evidence needed",
        POSSIBLE_ISSUE: isNepali ? "सम्भावित समस्या" : "Possible issue",
        URGENT_EXPERT_REVIEW: isNepali
          ? "कृषि प्राविधिकसँग छिटो सल्लाह लिनुहोस्"
          : "Prompt expert review recommended",
      }[result.triage_state]
    : isNepali
      ? "प्रमाणित नतिजा उपलब्ध छैन"
      : "No validated result available";
  const nextStep = result
    ? {
        CONFIRM_CROP: isNepali
          ? "पहिले किसानसँग बालीको नाम पुष्टि गर्नुहोस्।"
          : "First confirm the crop with the farmer.",
        OBSERVE: isNepali
          ? "लक्षण देखिएमा हेर्दै जानुहोस् र स्पष्ट फोटो राख्नुहोस्।"
          : "Keep observing and save a clear photo if symptoms appear.",
        CAPTURE_CLEARER_IMAGE: isNepali
          ? "प्रभावित भागको स्पष्ट फोटो खिच्नुहोस् वा स्थानीय कृषि प्राविधिकलाई देखाउनुहोस्।"
          : "Capture a clearer view of the affected part or ask a local agriculture adviser to inspect it.",
        CONTACT_ADVISER_BEFORE_TREATMENT: isNepali
          ? "कुनै उपचार गर्नुअघि स्थानीय JTA वा कृषि प्राविधिकसँग पुष्टि गर्नुहोस्।"
          : "Confirm with a local JTA or agriculture adviser before treatment.",
        CONTACT_ADVISER_PROMPTLY: isNepali
          ? "कृपया छिट्टै स्थानीय JTA वा कृषि प्राविधिकसँग सम्पर्क गर्नुहोस्।"
          : "Please contact a local JTA or agriculture adviser promptly.",
      }[result.safe_next_step]
    : isNepali
      ? "प्रमाणित नतिजा नहुँदा कुनै रोग वा उपचार अनुमान गरिएको छैन।"
      : "No diagnosis or treatment has been inferred without a validated result.";
  const urgent = result?.triage_state === "URGENT_EXPERT_REVIEW";

  return (
    <div className="space-y-4">
      <section
        className={`rounded-3xl p-5 shadow-xs ring-1 ${
          urgent
            ? "bg-rose-50 text-rose-950 ring-rose-200"
            : "bg-emerald-50 text-emerald-950 ring-emerald-200"
        }`}
      >
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide">
          {urgent ? <AlertTriangle className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
          {result?.triage_state ?? (isNepali ? "नतिजा रोकिएको" : "Result unavailable")}
        </div>
        <h2 className="mt-2 text-lg font-black leading-snug">{stateTitle}</h2>
        <p className="mt-1.5 text-sm leading-relaxed">
          {result?.summary ?? nextStep}
        </p>
        <div className="mt-3 rounded-xl bg-white/70 p-3 text-xs font-semibold">
          <span className="font-extrabold">
            {isNepali ? "अर्को सुरक्षित कदम: " : "Safe next step: "}
          </span>
          {nextStep}
        </div>
        {result?.uncertainty && (
          <p className="mt-2 text-xs leading-relaxed opacity-90">
            <strong>{isNepali ? "अनिश्चितता: " : "Uncertainty: "}</strong>
            {result.uncertainty}
          </p>
        )}
      </section>

      <section className="rounded-3xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-stone-400">
          <ShieldCheck className="h-4 w-4 text-[#0F3D2E]" />
          {isNepali ? "अन्तिम जाँच विवरण" : "Final triage details"}
        </div>
        <dl className="mt-3 space-y-2 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-stone-500">{isNepali ? "बाली" : "Crop"}</dt>
            <dd className="font-bold text-stone-900">
              {result?.crop_name ?? (isNepali ? "पुष्टि भएन" : "Not confirmed")}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-stone-500">
              {isNepali ? "प्रमाणको गुणस्तर" : "Evidence quality"}
            </dt>
            <dd className="font-bold text-stone-900">
              {result?.evidence_quality ?? (isNepali ? "उपलब्ध छैन" : "Unavailable")}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-stone-500">{isNepali ? "क्षेत्र" : "Area"}</dt>
            <dd className="font-bold text-stone-900">
              {isNepali ? area.displayLabelNe : area.displayLabelEn}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-stone-500">
              {isNepali ? "पास भएका फोटो" : "Passing photos"}
            </dt>
            <dd className="font-bold text-stone-900">{evidenceFrames.length}/6</dd>
          </div>
          {farmerNotes && (
            <div className="flex justify-between gap-2">
              <dt className="text-stone-500">{isNepali ? "टिपोट" : "Notes"}</dt>
              <dd className="max-w-[65%] text-right font-medium text-stone-800">
                {farmerNotes}
              </dd>
            </div>
          )}
        </dl>

        {result && result.observed_signs.length > 0 && (
          <div className="mt-4">
            <h3 className="text-xs font-extrabold text-stone-700">
              {isNepali ? "देखिएका संकेत" : "Observed signs"}
            </h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-stone-700">
              {result.observed_signs.map((sign, index) => (
                <li key={`${index}-${sign}`}>{sign}</li>
              ))}
            </ul>
          </div>
        )}

        {result && result.possible_causes.length > 0 && (
          <div className="mt-4 rounded-xl bg-amber-50 p-3 text-amber-950">
            <h3 className="text-xs font-extrabold">
              {isNepali ? "सम्भावित कारण (पुष्टि होइन)" : "Possible causes (not confirmed)"}
            </h3>
            <ul className="mt-1 space-y-2 text-xs">
              {result.possible_causes.map((cause, index) => (
                <li key={`${index}-${cause.name}`}>
                  <strong>{cause.name}:</strong> {cause.rationale}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {pdfError && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 ring-1 ring-amber-200"
        >
          {pdfError}
        </div>
      )}

      <button
        type="button"
        disabled={isDownloadingPdf}
        onClick={async () => {
          setIsDownloadingPdf(true);
          setPdfError(null);
          try {
            await downloadEvidencePacketPdf(
              {
                area,
                evidenceFrames: evidenceFrames
                  .filter((frame) => frame.quality.passed)
                  .slice(0, 6),
                ledger,
                transcript,
                farmerNotes,
                weatherEnvelope,
                nearbyReportsEnvelope,
                agricultureContactsEnvelope,
              },
              pregeneratedPdfPromise
            );
          } catch {
            setPdfError(
              isNepali
                ? "PDF तयार गर्न सकिएन। कृपया फेरि प्रयास गर्नुहोस्।"
                : "Could not generate the Evidence Packet PDF. Please try again."
            );
          } finally {
            setIsDownloadingPdf(false);
          }
        }}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-50 text-xs font-extrabold text-[#0F3D2E] ring-1 ring-emerald-200 transition hover:bg-emerald-100 disabled:opacity-50"
      >
        {isDownloadingPdf ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Download className="h-4 w-4" />
        )}
        {language === "ne"
          ? "प्रमाण प्याकेट PDF डाउनलोड"
          : "Download Evidence Packet PDF"}
      </button>

      <ShareCropCase
        area={area}
        result={result}
        farmerNotes={farmerNotes}
        pregeneratedPdfPromise={pregeneratedPdfPromise}
        onRegisterVoiceHandoff={onRegisterVoiceHandoff}
        pdfInput={{
          area,
          evidenceFrames: evidenceFrames.filter((frame) => frame.quality.passed).slice(0, 6),
          ledger,
          transcript,
          farmerNotes,
          weatherEnvelope,
          nearbyReportsEnvelope,
          agricultureContactsEnvelope,
        }}
      />

      <AgricultureOfficeMapCard
        language={language}
        area={area}
        envelope={agricultureContactsEnvelope}
        loading={agricultureContactsLoading}
        onRetry={onRetryAgricultureContacts}
      />

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onRetakeScan}
          className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-stone-200 bg-white text-xs font-extrabold text-stone-800 transition hover:bg-stone-50"
        >
          <Camera className="h-4 w-4" />
          {copy.retakeBtn}
        </button>
        <button
          type="button"
          onClick={onStartNewCase}
          className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-[#0F3D2E] text-xs font-extrabold text-white transition hover:bg-[#175943]"
        >
          <RefreshCcw className="h-4 w-4" />
          {copy.newScan}
        </button>
      </div>
    </div>
  );
}
