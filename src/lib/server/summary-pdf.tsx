import {
  Document,
  Font,
  Image,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import type { EvidencePacketPdfInput } from "@/lib/summary-pdf";
import { formatReportDateTime } from "@/lib/report-date-format";

const styles = StyleSheet.create({
  page: {
    paddingTop: 48,
    paddingBottom: 46,
    paddingHorizontal: 40,
    fontFamily: "NotoSansDevanagari",
    fontSize: 9.5,
    lineHeight: 1.5,
    color: "#203128",
    backgroundColor: "#FFFFFF",
  },
  header: {
    position: "absolute",
    top: 18,
    left: 40,
    right: 40,
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 0.8,
    borderBottomColor: "#DCE6DC",
    paddingBottom: 5,
    fontSize: 7,
    color: "#52675A",
  },
  headerBrand: { fontWeight: "bold", color: "#0F3D2E" },
  footer: {
    position: "absolute",
    top: 806,
    left: 40,
    right: 40,
    textAlign: "center",
    borderTopWidth: 0.8,
    borderTopColor: "#DCE6DC",
    paddingTop: 5,
    fontSize: 7,
    color: "#657064",
  },
  cover: {
    backgroundColor: "#F1F6F0",
    borderLeftWidth: 4,
    borderLeftColor: "#2E7651",
    paddingVertical: 13,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  eyebrow: {
    fontSize: 7,
    fontWeight: "bold",
    color: "#416650",
    marginBottom: 5,
  },
  title: { fontSize: 19, fontWeight: "bold", color: "#103D2E" },
  subtitle: { marginTop: 4, fontSize: 9, color: "#52675A" },
  metaGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    borderTopWidth: 0.7,
    borderLeftWidth: 0.7,
    borderColor: "#D7E1D8",
    marginBottom: 10,
  },
  metaCell: {
    width: "50%",
    minHeight: 42,
    padding: 7,
    borderRightWidth: 0.7,
    borderBottomWidth: 0.7,
    borderColor: "#D7E1D8",
  },
  metaLabel: { fontSize: 7, color: "#617366", marginBottom: 3 },
  metaValue: { fontSize: 9, fontWeight: "bold", color: "#203128" },
  statusCell: { backgroundColor: "#E8F2E8" },
  statusValue: { color: "#175943" },
  disclaimer: {
    backgroundColor: "#FFF7E8",
    borderLeftWidth: 3,
    borderLeftColor: "#C98617",
    color: "#713B1E",
    fontWeight: "bold",
    paddingVertical: 8,
    paddingHorizontal: 9,
    marginBottom: 11,
  },
  section: {
    marginTop: 7,
    marginBottom: 5,
    paddingLeft: 9,
    borderLeftWidth: 1.8,
    borderLeftColor: "#D4E1D5",
  },
  sectionHeading: {
    marginBottom: 3,
    fontSize: 10.5,
    fontWeight: "bold",
    color: "#175943",
  },
  sectionBody: { color: "#27382D" },
  bullet: { marginLeft: 8, marginBottom: 2 },
  evidenceGrid: { flexDirection: "row", flexWrap: "wrap" },
  evidenceItem: {
    width: "48%",
    marginRight: "2%",
    marginBottom: 8,
    padding: 5,
    borderWidth: 0.7,
    borderColor: "#D7E1D8",
    backgroundColor: "#FBFCFA",
  },
  evidenceImage: { width: "100%", height: 118, objectFit: "contain" },
  evidenceCaption: { marginTop: 4, fontSize: 7, color: "#52675A" },
});

function locationText(input: EvidencePacketPdfInput, nepali: boolean) {
  const area = input.area;
  if (area.mode === "VISUAL_ONLY") {
    return nepali ? "दृश्य-मात्र - कुनै स्थान पुष्टि गरिएको छैन" : "Visual only - no confirmed area";
  }
  if (area.mode === "GPS_CONFIRMED") {
    return `${area.displayLabelEn || (nepali ? "पुष्टि गरिएको GPS क्षेत्र" : "Confirmed GPS area")} (${nepali ? "किसानले पुष्टि गरेको GPS क्षेत्र; सटीक निर्देशांक समावेश छैन" : "GPS location confirmed by farmer; exact coordinates excluded"})`;
  }
  return `${area.displayLabelEn || (nepali ? "प्रशासनिक क्षेत्र" : "Administrative area")} (${nepali ? "म्यानुअल क्षेत्र; प्रतिनिधि बिन्दु अनुमानित हो" : "manual area; representative point is approximate"})`;
}

function MetaCell({
  label,
  value,
  status,
}: {
  label: string;
  value: string;
  status?: boolean;
}) {
  return (
    <View style={[styles.metaCell, ...(status ? [styles.statusCell] : [])]}>
      <Text style={styles.metaLabel}>{label}</Text>
      <Text
        style={[styles.metaValue, ...(status ? [styles.statusValue] : [])]}
      >
        {value}
      </Text>
    </View>
  );
}

function Section({
  title,
  children,
  keepTogether = true,
}: {
  title: string;
  children: React.ReactNode;
  keepTogether?: boolean;
}) {
  return (
    <View style={styles.section} wrap={!keepTogether}>
      <Text style={styles.sectionHeading}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function ReportLanguage({
  input,
  nepali,
  generatedAt,
  reportId,
}: {
  input: EvidencePacketPdfInput;
  nepali: boolean;
  generatedAt: Date;
  reportId: string;
}) {
  const isNepali = nepali;
  const farmerFacts = input.ledger
    .filter((entry) => entry.type === "FARMER_FACT")
    .map((entry) => ({
      content: entry.content,
      timestamp: entry.timestamp,
    }));
  const aiSigns = input.ledger
    .filter((entry) => entry.type === "LIVE_OBSERVATION")
    .map((entry) => ({
      content: entry.content,
      timestamp: entry.timestamp,
    }));
  const symptoms = [
    ...farmerFacts,
    ...(input.farmerNotes.trim()
      ? [{ content: input.farmerNotes.trim(), timestamp: null }]
      : []),
  ];

  const weatherText =
    input.weatherEnvelope?.status === "available" && input.weatherEnvelope.data
      ? isNepali
        ? `Open-Meteo क्षेत्रीय मोडेल: तापक्रम ${input.weatherEnvelope.data.current.temperature_c ?? "उपलब्ध छैन"}°C, आर्द्रता ${input.weatherEnvelope.data.current.relative_humidity_pct ?? "उपलब्ध छैन"}%, वर्षा ${input.weatherEnvelope.data.current.precipitation_mm ?? "उपलब्ध छैन"} mm। प्राप्त समय: ${formatReportDateTime(input.weatherEnvelope.retrieved_at, true)}। भौगोलिक तह: ${input.weatherEnvelope.geographic_resolution}।`
        : `Open-Meteo area model: ${input.weatherEnvelope.data.current.temperature_c ?? "Not available"} °C, humidity ${input.weatherEnvelope.data.current.relative_humidity_pct ?? "Not available"}%, precipitation ${input.weatherEnvelope.data.current.precipitation_mm ?? "Not available"} mm. Retrieved ${formatReportDateTime(input.weatherEnvelope.retrieved_at)}. Geographic level: ${input.weatherEnvelope.geographic_resolution}.`
      : input.weatherEnvelope
        ? isNepali
          ? `मौसम अवस्था: ${input.weatherEnvelope.status}। भौगोलिक तह: ${input.weatherEnvelope.geographic_resolution}। प्राप्त समय: ${formatReportDateTime(input.weatherEnvelope.retrieved_at, true)}। ${input.weatherEnvelope.error_message ?? "मौसम विवरण उपलब्ध छैन"}`
          : `Weather status: ${input.weatherEnvelope.status}. Geographic level: ${input.weatherEnvelope.geographic_resolution}. Retrieved ${formatReportDateTime(input.weatherEnvelope.retrieved_at)}. ${input.weatherEnvelope.error_message ?? "Weather details unavailable"}`
        : isNepali
          ? "मौसम विवरण उपलब्ध छैन।"
          : "Weather context unavailable.";
  const reportsText =
    input.nearbyReportsEnvelope?.status === "available" && input.nearbyReportsEnvelope.data
      ? isNepali
        ? `नजिकका रिपोर्ट: ${input.nearbyReportsEnvelope.data.report_count} वटा; क्षेत्र: ${input.nearbyReportsEnvelope.data.scope_label}; समयावधि: ${input.nearbyReportsEnvelope.data.window_days} दिन। प्राप्त समय: ${formatReportDateTime(input.nearbyReportsEnvelope.retrieved_at, true)}। भौगोलिक तह: ${input.nearbyReportsEnvelope.geographic_resolution}।`
        : `Nearby reports: ${input.nearbyReportsEnvelope.data.report_count}; area: ${input.nearbyReportsEnvelope.data.scope_label}; period: ${input.nearbyReportsEnvelope.data.window_days} days. Retrieved ${formatReportDateTime(input.nearbyReportsEnvelope.retrieved_at)}. Geographic level: ${input.nearbyReportsEnvelope.geographic_resolution}.`
      : input.nearbyReportsEnvelope
        ? isNepali
          ? `रिपोर्ट अवस्था: ${input.nearbyReportsEnvelope.status}। भौगोलिक तह: ${input.nearbyReportsEnvelope.geographic_resolution}। प्राप्त समय: ${formatReportDateTime(input.nearbyReportsEnvelope.retrieved_at, true)}। ${input.nearbyReportsEnvelope.error_message ?? "प्रमाणित रिपोर्ट उपलब्ध छैन"}`
          : `Nearby report status: ${input.nearbyReportsEnvelope.status}. Geographic level: ${input.nearbyReportsEnvelope.geographic_resolution}. Retrieved ${formatReportDateTime(input.nearbyReportsEnvelope.retrieved_at)}. ${input.nearbyReportsEnvelope.error_message ?? "No verified report summary"}`
        : isNepali
          ? "नजिकका रिपोर्ट उपलब्ध छैनन्।"
          : "Nearby reports unavailable.";

  const verifiedContacts =
    input.agricultureContactsEnvelope?.status === "available" && input.agricultureContactsEnvelope.data
      ? input.agricultureContactsEnvelope.data.contacts.filter((contact) => contact.verification_status === "verified")
      : [];
  const referralText =
    verifiedContacts.length > 0
      ? verifiedContacts
          .map(
            (contact) =>
              isNepali
                ? `${contact.organization_name}: ${contact.phone_display ?? "फोन नम्बर देखाइएको छैन"} | स्रोत: ${contact.source_url} | प्राप्त: ${formatReportDateTime(contact.retrieved_at, true)}`
                : `${contact.organization_name}: ${contact.phone_display ?? "Phone not displayed"} | Source: ${contact.source_url} | Retrieved: ${formatReportDateTime(contact.retrieved_at)}`
          )
          .join("\n")
      : isNepali
        ? "कुनै प्रमाणित फोन नम्बर उपलब्ध छैन। नजिकको पालिका कृषि शाखा वा जिल्ला कृषि ज्ञान केन्द्रसँग कुरा गर्नुहोस्।"
        : "No verified phone number is available. Consult the local Municipal Agriculture Section or District Agriculture Knowledge Center.";

  const c = isNepali
    ? {
        title: "खेती लेन्स - बाली मूल्याङ्कन प्रमाण रिपोर्ट",
        subtitle: "संरचित प्रमाण प्याकेट",
        verification: "AI द्वारा तयार",
        disclaimer: "AI निष्कर्ष प्रारम्भिक हुन् र पेशेवर कृषि सल्लाहको विकल्प होइनन्। उपचार अघि योग्य स्थानीय कृषि सलाहकारसँग कुरा गर्नुहोस्।",
        overview: "रिपोर्ट विवरण",
        crop: "बाली जानकारी",
        symptoms: "किसानले उल्लेख गरेका लक्षणहरू",
        symptomTime: "रेकर्ड गरिएको",
        ai: "AI ले देखेका संकेतहरू",
        causes: "सम्भावित कारणहरू",
        severity: "गम्भीरता",
        uncertainty: "अनिश्चितता",
        evidence: "खिचिएका प्रमाणहरू",
        context: "मौसम तथा स्थानीय संदर्भ",
        actions: "सिफारिस गरिएका कार्यहरू",
        monitoring: "अनुगमन तालिका",
        referral: "विशेषज्ञ सन्दर्भ",
        sources: "डेटा स्रोत तथा समय",
        none: "उपलब्ध छैन",
        generated: "तयार गरिएको",
        location: "स्थान",
        cropStage: "बालीको अवस्था",
        verificationLabel: "समीक्षा स्थिति",
        reportId: "रिपोर्ट ID",
        noPassingFrames: "कुनै गुणस्तर पास भएको प्रमाण फोटो सुरक्षित गरिएको छैन।",
      }
    : {
        title: "Kheti Lens - Crop Assessment Evidence Report",
        subtitle: "Structured evidence packet",
        verification: "AI-generated",
        disclaimer: "AI findings are preliminary and do not replace professional agricultural advice. Consult a qualified local agriculture adviser before treatment.",
        overview: "Report overview",
        crop: "Crop information",
        symptoms: "Farmer-reported symptoms",
        symptomTime: "Recorded",
        ai: "AI-observed signs",
        causes: "Possible causes",
        severity: "Severity",
        uncertainty: "Uncertainty",
        evidence: "Captured evidence",
        context: "Weather and local context",
        actions: "Recommended actions",
        monitoring: "Monitoring schedule",
        referral: "Expert referral",
        sources: "Data sources and timestamps",
        none: "Not provided",
        generated: "Generated",
        location: "Location",
        cropStage: "Crop stage",
        verificationLabel: "Review status",
        reportId: "Report ID",
        noPassingFrames: "No passing evidence frame was retained.",
      };
  const cropDisplayName = isNepali ? "पुष्टि भएको छैन" : "Not confirmed";

  return (
    <Page size="A4" style={styles.page}>
      <View style={styles.header} fixed>
        <Text style={styles.headerBrand}>Kheti Lens</Text>
        <Text>
          {isNepali
            ? "बाली मूल्याङ्कन रिपोर्ट"
            : "Crop assessment report"}
        </Text>
      </View>
      <Text
        style={styles.footer}
        fixed
        render={({ pageNumber, totalPages }) =>
          `${isNepali ? "पृष्ठ" : "Page"} ${pageNumber} / ${totalPages}  |  ${isNepali ? "तयार गरिएको" : "Generated"}: ${formatReportDateTime(generatedAt.toISOString(), isNepali)}`
        }
      />
      <View style={styles.cover}>
        <Text style={styles.eyebrow}>
          {isNepali
            ? "किसानका लागि कृषि मूल्याङ्कन"
            : "AGRICULTURAL FIELD ASSESSMENT"}
        </Text>
        <Text style={styles.title}>{c.title}</Text>
        <Text style={styles.subtitle}>{c.subtitle}</Text>
      </View>
      <View style={styles.metaGrid}>
        <MetaCell label={c.reportId} value={reportId} />
        <MetaCell
          label={c.generated}
          value={formatReportDateTime(generatedAt.toISOString(), isNepali)}
        />
        <MetaCell
          label={c.location}
          value={locationText(input, isNepali)}
        />
        <MetaCell label={c.cropStage} value={c.none} />
        <MetaCell
          label={c.verificationLabel}
          value={c.verification}
          status
        />
        <MetaCell
          label={isNepali ? "बाली" : "Crop"}
          value={cropDisplayName}
        />
      </View>
      <Text style={styles.disclaimer}>{c.disclaimer}</Text>
      <Section title={c.overview}>
        <Text>
          {isNepali
            ? "यो प्रमाण प्याकेटमा खिचिएका प्रमाण तथा स्रोतसहितको स्थानीय संदर्भ छन्। प्रमाणित अन्तिम मूल्याङ्कन यसमा समावेश छैन।"
            : "This evidence packet contains captured evidence and source-labeled context. A validated final triage report is not included in this PDF."}
        </Text>
      </Section>
      <Section title={c.crop}>
        <Text>
          {isNepali
            ? `बाली: ${cropDisplayName}। वैज्ञानिक नाम: उपलब्ध छैन। बालीको अवस्था: उपलब्ध छैन।`
            : `Crop: ${cropDisplayName}. Scientific name: not provided. Crop stage: not provided.`}
        </Text>
      </Section>
      <Section title={c.symptoms}>
        {symptoms.length ? (
          symptoms.map((item, index) => (
            <Text key={`sym-${index}`} style={styles.bullet}>
              {"• "}
              {item.content}
              {item.timestamp
                ? ` — ${c.symptomTime}: ${formatReportDateTime(item.timestamp, isNepali)}`
                : ""}
            </Text>
          ))
        ) : (
          <Text>{c.none}</Text>
        )}
      </Section>
      <Section title={c.ai}>
        {aiSigns.length ? (
          aiSigns.map((item, index) => (
            <Text key={`ai-${index}`} style={styles.bullet}>
              {"• "}
              {item.content} —{" "}
              {formatReportDateTime(item.timestamp, isNepali)}
            </Text>
          ))
        ) : (
          <Text>{c.none}</Text>
        )}
      </Section>
      <Section title={c.causes}>
        <Text>
          {isNepali
            ? "सम्भावित कारणहरू यस प्रमाण प्याकेटमा समावेश छैनन्।"
            : "Possible causes are not included in this evidence packet."}
        </Text>
      </Section>
      <Section title={c.severity}>
        <Text>
          {isNepali
            ? "गम्भीरता यस प्रमाण प्याकेटमा समावेश छैन।"
            : "Severity is not included in this evidence packet."}
        </Text>
      </Section>
      <Section title={c.uncertainty}>
        <Text>
          {isNepali
            ? "यस प्रमाण प्याकेटले अनिश्चितताको स्तर निर्धारण गर्दैन। फोटो गुणस्तर निदानको प्रमाण होइन।"
            : "This evidence packet does not assess uncertainty. Image quality is not proof of diagnosis."}
        </Text>
      </Section>
      <Section title={c.evidence} keepTogether={false}>
        {input.evidenceFrames.length ? (
          <View style={styles.evidenceGrid}>
            {input.evidenceFrames.slice(0, 6).map((frame) => (
              <View key={frame.id} style={styles.evidenceItem}>
                <Image src={frame.dataUrl} style={styles.evidenceImage} />
                <Text style={styles.evidenceCaption}>
                  {isNepali
                    ? `खिचिएको: ${formatReportDateTime(frame.capturedAt, true)}\nदृश्य: ${frame.requestedPart || "उल्लेख गरिएको छैन"} | गुणस्तर: पास`
                    : `Captured: ${formatReportDateTime(frame.capturedAt)}\nView: ${frame.requestedPart || "Not specified"} | Quality: Passed`}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text>{c.noPassingFrames}</Text>
        )}
      </Section>
      <Section title={c.context}>
        <Text style={styles.bullet}>{"• "}{weatherText}</Text>
        <Text style={styles.bullet}>{"• "}{reportsText}</Text>
      </Section>
      <Section title={c.actions}>
        <Text>
          {isNepali
            ? "प्रमाण सुरक्षित राख्नुहोस्, अप्रमाणित वा विशेषज्ञ-समीक्षा नगरेको विषादी प्रयोग नगर्नुहोस्, प्रभावित बोटहरू हेर्नुहोस्, र योग्य स्थानीय कृषि सलाहकारसँग कुरा गर्नुहोस्।"
            : "Preserve the evidence, avoid unverified pesticide use, monitor affected plants, and consult a qualified local agriculture adviser."}
        </Text>
      </Section>
      <Section title={c.monitoring}>
        <Text>
          {isNepali
            ? "विशेषज्ञ-समीक्षा गरिएको अनुगमन तालिका उपलब्ध छैन। सलाहकार समीक्षा नहुँदासम्म अवधि वा गम्भीरता सीमा थपिएको छैन।"
            : "No expert-reviewed monitoring schedule is available. No duration or escalation threshold has been added before adviser review."}
        </Text>
      </Section>
      <Section title={c.referral}>
        <Text>{referralText}</Text>
      </Section>
      <Section title={c.sources}>
        <Text style={styles.bullet}>
          {"• "}
          {isNepali
            ? "खेती लेन्स निर्देशित प्रमाण खिचाइ; स्थानीय गुणस्तर जाँच।"
            : "Kheti Lens guided evidence capture; locally quality-filtered."}
        </Text>
        <Text style={styles.bullet}>
          {"• "}
          {isNepali
            ? "उपलब्ध भए Open-Meteo मौसमी मोडेल संदर्भ।"
            : "Open-Meteo current model context when available."}
        </Text>
        <Text style={styles.bullet}>
          {"• "}
          {isNepali
            ? "एप्लिकेसन ब्याकएन्डको सहमतिलाई आधार बनाइएको नजिकका रिपोर्ट।"
            : "Consented nearby reports from the application backend."}
        </Text>
        <Text style={styles.bullet}>
          {"• "}
          {isNepali
            ? "प्रमाणित कृषि कार्यालय सूची मात्र; अप्रमाणित नम्बर समावेश छैन।"
            : "Verified agriculture-office listings only; unverified contact numbers are not included."}
        </Text>
      </Section>
    </Page>
  );
}

let registeredFontSrc: string | null = null;

export async function renderSummaryPdf(
  input: EvidencePacketPdfInput,
  fontUrl: string
) {
  if (registeredFontSrc !== fontUrl) {
    Font.register({
      family: "NotoSansDevanagari",
      src: fontUrl,
    });
    registeredFontSrc = fontUrl;
  }
  const generatedAt = new Date();
  const reportId = `KL-${generatedAt.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}`;
  const document = (
    <Document title="Kheti Lens Crop Assessment Evidence Report" subject="Bilingual English and Nepali evidence report">
      <ReportLanguage input={input} nepali={false} generatedAt={generatedAt} reportId={reportId} />
      <ReportLanguage input={input} nepali generatedAt={generatedAt} reportId={reportId} />
    </Document>
  );
  return renderToBuffer(document);
}
