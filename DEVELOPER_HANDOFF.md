# Developer handoff: current implementation and next work

This document is the operational map for a developer or coding agent joining the current Kheti Lens work. Read it with the product/safety proposal and team ownership document before changing behavior. The proposal defines intended safety behavior; this handoff distinguishes implemented code from work that still needs acceptance.

## Repository and change state

### Adviser case desk and voice scribe

- `src/components/PartnerCasePortal.tsx` now shows the assigned partner name and Kheti Lens logo, searchable case cards ordered by recent activity, a separate solved/closed history, per-case updates, and an inline private PDF preview with open/download actions.
- `src/components/CaseVoiceScribe.tsx` streams a selected case conversation to Gemini Live. The case-bound token route requires an active adviser/organization profile and an active membership in the case's organization. The transcript is sent to the server draft route; the draft is editable and is not delivered until the adviser explicitly approves it.
- `src/app/api/cases/[caseId]/live-token/route.ts` and `scribe-draft/route.ts` enforce signed-in adviser access and verify the case's assigned organization. Live context is limited to the selected farmer report and coarse area. The scribe cannot call tools or approve/send reports; its prompt prohibits it from making diagnoses or medication decisions.
- `src/lib/server/sql/005_adviser_draft_editing.sql` allows an adviser to edit only their own report drafts and approve only their own drafts. Apply after `003_partner_case_loop.sql`; apply `004_demo_partner_directory.sql` between 003 and 005 when using demo partners.
- `src/components/CaseVoiceFollowUp.tsx` lets the farmer reopen Live voice from the same ticket. `/api/cases/[caseId]/assistant/live-token` loads the farmer-owned report, latest approved adviser report, recent case messages, and recent farmer voice turns server-side. It does not accept browser-supplied case context.
- `src/app/api/cases/[caseId]/voice-sessions/` creates and checkpoints per-ticket transcripts with model, provider, prompt version, server-built context snapshot, timing, and reconnect metadata. Migration `006_case_voice_sessions.sql` keeps farmer follow-up sessions readable only by that farmer and adviser scribe sessions readable only by active members of the assigned organization. It stores text and bounded metadata; it does not store audio or ephemeral tokens. Apply 006 after 005.
- Live follow-up context is intentionally bounded to recent saved messages/voice turns plus the case report and latest approved adviser response. Unknown questions return to the farmer's ticket chat; voice follow-up cannot create a new adviser message or publish a draft.
- Acceptance: apply migrations 003–006, verify an assigned adviser can read the case's scribe transcript while the farmer cannot, verify the farmer can read only their own voice-session transcript, reopen a ticket and confirm its prior saved context is supplied to Live, and test separate tickets for cross-case isolation. Live credentials, adviser review, and actual Supabase RLS checks are required before demo use.
- Acceptance: sign in as an assigned adviser, find/search a farmer card, open its PDF, dictate and inspect the voice transcript, prepare and edit a draft, save it, verify the farmer cannot see it, then approve/send and confirm only that farmer sees the report and receives an in-app notification. Also verify farmer and unassigned adviser sessions cannot mint scribe tokens or create drafts.

### Demo agriculture partner directory

- `src/lib/server/sql/004_demo_partner_directory.sql` adds a separate demo flag, display-only phone, optional HTTPS website, and Nepal-bounded map coordinates to partner organizations. Apply it in Supabase SQL Editor **after** `003_partner_case_loop.sql`.
- For the demo, set `NEXT_PUBLIC_AGRICULTURE_CONTACTS_MODE=demo` in `.env.local` and restart Next.js. In this mode, `/api/research/contacts` reads active demo records from Supabase and does not call Tavily for JTA/KGK listings. Live mode remains the default (`live`). Never create or imply an official/public office from demo data.
- In Admin review, add the KGK demo listing with its chosen demo name, Chitwan district, the municipality where its demo map pin is placed, display-only demo phone, optional HTTPS website, and authorized map coordinates. The UI marks it as a demo. No contact values or coordinates are prefilled.
- Register a separate adviser account using the sign-up flow. In Admin review, approve it and assign it to the demo organization. A farmer must consent to create a ticket and upload the PDF; the PDF is available to the assigned adviser in the in-app partner portal, not sent to a real public office or by email.
- The farmer's confirmed GPS is used client-side to rank configured demo pins by straight-line distance. GPS is not sent to Tavily in this mode. With GPS unavailable, matching-area records are ranked by municipality/district rules; this is not road distance.
- Verification/acceptance: apply migration 004 after 003; run the app with Supabase URL, anon key, and server-only service-role key; confirm the public contact card says DEMO and shows the correct map pin; confirm the directory is empty when no demo rows are configured; create/approve/assign a demo adviser; then share a test PDF with explicit consent and confirm it appears only in that adviser's portal.

- The current feature branch is `feature/jta-case-desk`, based on fetched `origin/main` at `ec158d0`, with the prior mobile admin review improvement and demo partner directory included. Review the complete branch diff before accepting or merging.
- Google sign-in, partner account review, and the case loop require Supabase configuration and remain subject to live role-based acceptance. Preserve user environment files and never commit `.env.local`.
- Nothing in this handoff means the local feature slices have passed Supabase role-based acceptance. Preserve user environment files and never commit `.env.local`.
- The project is a Next.js App Router/TypeScript application. Server handlers are under `src/app/api`, client flow is mainly in `src/app/page.tsx` and `src/components`, server adapters are under `src/lib/server`, and shared contracts are in `src/types`.

## Implemented behavior map

### Area and local research

| Capability | Code boundary | Current behavior and limits |
|---|---|---|
| Weather | `POST /api/research/weather`, `src/lib/server/open-meteo.ts` | Open-Meteo context for a confirmed area. Model weather is not a farm sensor reading. |
| Nearby reports | `POST /api/research/nearby-reports`, `src/lib/server/nearby-reports.ts` | Uses the PostGIS aggregate RPC. A 5 km/14-day radius requires separately consented precise GPS; manual locations remain administrative-area queries. |
| Seasonal alerts | `POST /api/research/alerts`, `src/lib/server/seasonal-alerts.ts` | Search-grounded server endpoint exists. The farmer-facing context panel still reports that seasonal alerts are not connected. |
| Agriculture contacts | `POST /api/research/contacts`, `src/lib/server/agriculture-contacts.ts` | Search/verification for public agriculture offices. A phone action requires a number matched to its cited official source; never invent a contact. |
| Soil lookup (current) | `POST /api/research/soil`, `src/lib/server/soil-research.ts` | Called after a non-visual-only area is confirmed. The browser sends only district/municipality/ward fields; exact GPS is excluded from the soil request. The Tavily query is locality text, not a spatial dataset. Returns an answer and up to five HTTPS sources. HTTPS alone does not verify source quality. The client records answer/excerpts and URLs in the evidence ledger as unverified research; the ledger is included in the bounded final triage request as labeled context. This is not a field soil test, a reviewed soil card, or a fertilizer recommendation. |

### Geographic data quality assessment (Nepal)

| Data | What we can credibly use | Accuracy boundary / product decision |
|---|---|---|
| NARC/NSSRC Digital Soil Map | Nepal-specific coordinate API; 100 m gridded soil properties. NARC documents 23,273 samples across 56 districts/seven provinces and fields including pH, organic matter, nutrients, and texture. [Map metadata/use terms](https://soil.narc.gov.np/data) · [coordinate API](https://soil.narc.gov.np/soil/soilapidoc/) | Best next source for static soil context, subject to permission. The published portal does not provide clear per-property validation/accuracy values (the [pH page's accuracy field](https://soil.narc.gov.np/data/ph/) is blank). NARC warns farm values are predictions and says consult experts/test soil for decisions. NARC's portal says update every five years; FAO's listing says every two years. Metadata lists a December 2024 release, so confirm the current version/update date with NARC. The portal's listed terms say non-commercial and non-derivative; obtain written clarification before a commercial or transformed product integration. A 100 m pixel is not a 100 m soil sample and cannot establish the composition of one farmer's plot. Show “mapped estimate,” not a lab result. |
| SoilGrids | Independent global cross-check at 250 m, with pixel-level uncertainty intervals and several depth bands. [ISRIC](https://isric.org/explore/soilgrids) | Useful as a secondary comparison, not a more local authority than NARC. Surface/depth definitions and model uncertainty must be shown; do not silently average disagreements between maps. |
| Open-Meteo weather | Current code retrieves gridded model estimates, including precipitation and humidity/temperature where available. The provider also offers model soil-moisture at several depths and reference ET, which the app does not request today. [Model docs](https://open-meteo.com/en/docs) | The selected model and resolution vary by region. Any added soil-moisture/ET is modeled crop-water context, not farm station telemetry, irrigation supply, or water quality. Preserve model/source, retrieval/valid time, and location resolution; validate crop-water interpretations locally before advising. |
| DHM hydrology/water quality | DHM lists hydrological stations, real-time flow/level pages, and a process to request station data. [DHM station/data portal](https://dhm.gov.np/pages/data) | Use only if a station is relevant to the confirmed area/catchment and its timestamp/status are visible. DHM says Nepal lacks a strong ambient-water-quality database, so do not claim broad local water-quality coverage. River level does not tell us the farmer's irrigation access or water safety. [DHM water-quality status](https://dhm.gov.np/hydrology/water-quality) |

The current Tavily soil endpoint is **not** a high-quality geographic soil feed: it searches locality text and returns unverified web excerpts. Before coding a production NARC integration, clear its published non-commercial/non-derivative terms and resolve the conflicting update cadence (NARC says five years; FAO says two). The data page currently lists a December 2024 release. Then run a read-only API/coverage spike, use an approximate representative point by default, and request separate explicit consent before sending exact farm coordinates (existing precise-location consent is scoped to nearby reports). Expose dataset date, resolution, property units, and uncertainty/limitations. SoilGrids can serve as an explicitly separate cross-check. Open-Meteo model soil moisture/ET can be a later crop-water signal after local validation. Water-quality/irrigation access should remain out of scope until a farmer-relevant authoritative observation source and station coverage are established.

The 2021 paper evaluating a disaggregated legacy 1:1,000,000 Nepal soil-class map reported 40.4% overall accuracy (51.2% when allowing a 3×3 neighborhood). That is a different soil map/product and classification task; do **not** apply those figures to NARC's newer nutrient rasters. It reinforces why resolution alone is not accuracy. [Study](https://www.sciencedirect.com/science/article/abs/pii/S0016706121001154).

The Phase 7 final crop-triage API and result screen are connected. The production Gemini request still needs a live-credential smoke test and adviser review. The English Summary PDF is connected. The consented partner case loop is present in this diff; the app must not imply a confirmed diagnosis or treatment plan.

### Email identity and partner case loop (new; setup and acceptance pending)

- `src/components/AccountAccessGate.tsx` provides Supabase email/password sign-in and registration, Google OAuth sign-in, named farmer/adviser/organization profiles, farmer access, pending partner access, and sign-out. OAuth returns through `/auth/callback`; configure the Google provider and exact Supabase redirect URLs. Email confirmation proves access to the email account, not legal identity.
- `src/components/OrganizationAdminReview.tsx` allows only a manually provisioned `platform_admins` user to review partner requests, add verified partner organizations, and assign approved users. Membership is created before account approval; the RLS membership helper also requires an active partner profile.
- `src/lib/server/sql/003_partner_case_loop.sql` creates account profiles, curated partner organizations, memberships, unique farmer cases, per-case messages, versioned adviser reports, generic in-app notifications, RLS policies, and a private `case-pdfs` bucket. The platform admin is added out of band using the query at the bottom of the migration.
- `src/components/ShareCropCase.tsx` adds the farmer's explicit partner selection and consent step from the triage result. It persists the farmer's name and verified email, coarse area, validated triage summary, and generated PDF only after consent. Exact GPS is excluded from the case area and PDF.
- `src/components/PartnerCasePortal.tsx` gives farmers a ticket list and isolated message history; assigned partner members get the inbox, farmer contact details, and a time-limited PDF link. Adviser reports are written as drafts and must pass an explicit approval update before the farmer can read them. The farmer view shows only approved advice and the JTA's explicit medication decision; no AI-generated medication instruction is added.
- Ticket-scoped farmer Q&A is implemented at `POST /api/cases/{caseId}/assistant`. See the contract below. Case notifications are generic in-app database records; the existing alert web-push path is not connected to case events. Sharing withdrawal, retention/deletion controls, and external case-event delivery are not implemented.
- Supabase configuration is required before use: set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, keep email confirmation and custom SMTP configured, allow the exact app origin plus `/auth/callback`, run migrations in order with `003_partner_case_loop.sql` last, configure the server-only `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEYS`, sign in once with the owner email, and insert its confirmed Auth user in `platform_admins`. Add only verified partner organizations through the admin screen.
- Do not expose `SUPABASE_SERVICE_ROLE_KEY` in browser code. The UI relies on RLS for every partner and case operation; do not demo with a real farmer until farmer, unrelated-farmer, unassigned-adviser, assigned-adviser, pending-account, and admin roles have been checked against the live Supabase project.

**Current verification on this Windows environment:** `npm run lint` passes. A source-only `tsc --noEmit` check passes when excluding stale `.next` generated route types. Full `npm run typecheck` and `npm test` are blocked because Windows Application Control blocks Next SWC and Rollup native binaries; the production build therefore has not been verified here. `npm ci` completed from the existing lockfile; it reported 3 dependency audit findings (1 moderate, 2 critical), which were not auto-fixed.

#### Ticket assistant contract and ownership

- `POST /api/cases/{caseId}/assistant` requires `Authorization: Bearer <Supabase access token>` and JSON `{ "message": "..." }` (1–2,000 characters). It accepts no client-supplied report, history, farmer identity, or ticket context.
- Success is `{ "caseId": "<uuid>", "reply": "...", "replyKind": "waiting_for_adviser" | "approved_report_excerpt" | "adviser_follow_up", "reportVersion": number | null }`. Errors have `{ "code": "...", "error": "..." }` and are not cached.
- The route verifies the Supabase user, requires that user to own the case, reads only that case's latest approved adviser report and up to 12 recent messages, and stores both farmer and assistant messages. A farmer message triggers the existing in-app adviser notification.
- Medication questions are answered from the approved report's explicit medication decision and details. Other Gemini replies must be an exact excerpt from the approved case report or approved adviser report; unsupported questions are sent back to the assigned adviser. This is a bounded prototype, not a substitute for agriculture-adviser review. The server needs `GEMINI_API_KEYS` and `SUPABASE_SERVICE_ROLE_KEY` to persist assistant messages.
- **Rachit (frontend owner):** wire the farmer's existing ticket detail/chat view to this endpoint using the signed-in Supabase access token; keep message history filtered by the selected case; render the three `replyKind` states and `reportVersion`; show medication details as returned and link the existing case PDF for download. Handle 401/404/503 with retry/sign-in/ticket-unavailable UI. Do not send client-built report/history as evidence or display an unapproved report.
- **Susant (backend owner):** maintain route authorization, same-case data bounds, safe reply validation, and Supabase integration; confirm migration `003_partner_case_loop.sql` is applied in the target project and exercise real RLS roles.
- **Prakash (acceptance owner):** check farmer A cannot read or message farmer B's ticket, pending/unassigned partners cannot gain access, report drafts remain hidden, medication answers match the latest approved report, and unsupported questions notify the assigned partner without generated treatment guidance.

`TAVILY_API_KEY` is server-only. Soil and product calls use Tavily's bearer authorization header; the key must not appear in a request body, logs, browser code, or a `NEXT_PUBLIC_` variable. The environment template already contains the server-side placeholder.

### Live camera and voice flow

- The app defaults to Nepali. Live's system instruction asks for clear conversational Nepali, a respectful and patient Nepal farmer-facing manner, plain explanations of technical terms, and language switching only when the farmer clearly asks; English remains available from the language toggle.
- Crop is no longer defaulted to Tomato. The app starts Live without a crop value and asks the farmer which crop they are growing. The Live prompt avoids crop-specific advice/research until the farmer names it. Guided camera views are generic plant views. Offline notes use “Not specified” rather than inventing a crop.
- `src/lib/server/live-token.ts` and `POST /api/live/token` issue short-lived constrained Live credentials; long-lived Gemini keys remain server-side.
- `src/lib/client/live-voice-client.ts` owns the Live WebSocket, audio, transcripts, resumption, video frame transport, tool calls, and client-content synchronization.
- `src/components/GuidedScanStep.tsx` owns camera preview, guided evidence/label capture, local blur and brightness gates, and scan controls. Crop frames are sent at no more than 1 FPS. Evidence capture keeps passing candidates only and is bounded at six frames per crop session.
- End Scan stops the video track and releases the camera while keeping the microphone and the same Live session active. A farmer-triggered end sends a non-interrupting client-content sync so Live changes to voice-only Q&A.
- `src/components/VoiceQaLedgerStep.tsx` and the page flow show the transcript/ledger for correction and review. Live visual observations are tentative; the blur/brightness gate is an image-quality filter, not disease recognition.
- Phase 6 soil search sends only district/municipality/ward, adds source URLs and retrieval time to the evidence ledger, and labels the excerpts unverified. The corrected transcript, ledger, and only passing crop frames are sent to final review; product label stills are kept separate.

### Phase 7 final structured triage

- `POST /api/triage`, `src/lib/server/final-triage.ts`, and `src/types/triage.ts` implement the bounded multimodal request and four-state result contract. The request accepts up to six JPEG frames that passed the local quality gate, corrected transcript, notes, source-labeled ledger, and coarse area summary; exact GPS is excluded.
- The server uses the configured triage model, requests JSON output, and validates the complete response and state/severity combinations before returning it. There is no automatic model or key retry: 429, provider failure, malformed JSON, or unsafe/inconsistent output returns an explicit error so the farmer can retry. A no-image request returns `NEED_CLEARER_IMAGE` without making a model claim.
- Treatment amounts, chemical instructions, PHI, and monitoring schedules are not generated by Phase 7. The UI derives a conservative next-step message from the canonical state. Adviser-reviewed action playbooks/referral actions remain later work.
- Verification completed locally: 65 tests, lint, typecheck, and production build passed. The external Gemini call has not been smoke-tested with a live credential.

### Product-label help

- `src/lib/server/product-research.ts` and `POST /api/research/product` accept product/crop identifiers and optional active ingredient, formulation, and pest context. **Current implementation gap:** Tavily requests and accepted URLs are restricted to a short configured allowlist of Nepal government, CABI, and BioProtection Portal domains. Product research should be broadened beyond government sites; credible universities/extension services, peer-reviewed research, manufacturer documents, and other well-sourced references may be useful when their relevance and provenance are checked. Returned snippets are explicitly unverified; `web_dosage_and_phi` is always `null`.
- Live tools in `src/app/page.tsx` enter product help, request label capture, request supporting research, calculate label mix, or resume crop triage. `src/components/GuidedScanStep.tsx` captures a high-resolution label still after local quality checks; product label images are not added to crop-evidence frames.
- `src/lib/label-mix.ts` allows only a positive printed `ml` or `g` rate per liters and a positive farmer-stated water volume. It scales proportionally while preserving the same unit; it does not convert units or calculate area rates.
- The product branch skips disease-triage submission and Summary PDF generation. It can return to crop inspection only by explicit workflow action and can reopen the camera without replacing the Live session.
- **Important product-research gap:** The current prompt and route treat Tavily excerpts as unverified references; the route does not open cited pages or validate a dose, and it does not send the farmer-reported JTA/doctor rate into the search contract. The current calculator only scales a clear photographed per-water rate. This does not complete the requested research-assisted cross-check. Next, broaden search beyond the current allowlist, capture the farmer-reported adviser direction, review credible source pages for product/use/rate applicability, and reconcile the label, research, and reported advice. Government sources are not required for every research question, but source identity, date, evidence quality, geography, crop/use, formulation, and product match must be checked. Do not require a perfect web-title match merely to read/explain a visible label. Do not present an amount as confirmed when source evidence is a near-match, incomplete, or contradictory; explain the discrepancy and ask the farmer to confirm before mixing.

## Current flow at a glance

```mermaid
flowchart TD
    A[Confirm area] --> B[Start weather, reports, contacts, current Tavily soil search]
    B --> C[Live voice and guided crop scan]
    C --> D{Farmer asks about product/medicine?}
    D -->|No| E[Hold-steady capture; quality gate; crop evidence ledger]
    E --> F[End Scan: release camera, keep same Live voice session]
    F --> G[Voice-only Q&A and farmer correction]
    G --> H[POST bounded evidence packet for validated final triage]
    D -->|Yes| J[Capture and read product label]
    J --> K[Optional server Tavily references; unverified]
    K --> K2[Review credible source pages against label and reported JTA/doctor advice]
    K2 --> L{Credible sources reconcile product/use/rate and reported adviser guidance?}
    L -->|Yes| M[Optional same-unit rate scaling from printed rate + water volume]
    L -->|No| N[Explain uncertainty; ask JTA/doctor to confirm before mixing]
    M --> O[Product Q&A; no crop triage or PDF]
    N --> O
    O -->|Farmer chooses crop help| C
    O -->|Done| P[End product help]
```

## Remaining work and acceptance gates

1. **Field-check the crop-confirmation and Phase 7 flow.** On a target phone, confirm the Live greeting asks which crop, verifies the farmer's answer, and does not inject a tomato default. Run farmer scenarios for healthy, unclear/non-plant, possible issue, urgent, no crop answer, invalid model output, and provider unavailability with the configured model.
2. **Review Phase 7 model behavior with an agriculture adviser.** The mocked contract tests pass, but the production Gemini call has not been smoke-tested with a live credential. Check crop extraction, image interpretation, language consistency, cautious state selection, and that no treatment amount or unsupported instruction is returned.
3. **Validate soil integration.** Exercise visual-only skip, manual area (assert coordinates are not in the Tavily request), timeout/provider errors, empty answer/results, out-of-order area changes, and source links in the evidence ledger. Do not present search text as measured field soil.
3. **Gate the NARC data spike.** First resolve the portal's non-commercial/non-derivative terms and conflicting update guidance with NARC. Then confirm current API behavior, response units, version/release date, coverage and per-property accuracy metadata. Query with a representative point by default (separate purpose consent for precise GPS), label point precision, and keep predictions separate from lab results. Compare a few local examples with SoilGrids only as a cross-check; agreement does not prove field accuracy.
4. **Connect or explicitly defer seasonal alerts.** The server route exists but `LocalContextPanel` is not wired to it. Do not claim this feature is live in the UI until a source/status display path is implemented and accepted.
5. **Complete and validate research-assisted product help with an agriculture adviser and target phone.** Add the farmer-reported JTA/doctor advice to the research/review contract; inspect credible source pages rather than treating Tavily snippets as proof; test approximate product-name recognition, crop/use/formulation applicability, conflicting rates, Nepali/English label reading, glare/blur retries, missing water volume, supported `ml`/`g` calculations, and unavailable Tavily. Confirm no unverified amount or PHI leaks from search snippets and that the branch never submits crop triage or a PDF.
6. **Review Live integration on both configured models.** Check tool-call argument validation, cancellation/stop acknowledgements, voice/video permissions, no-more-than-1-FPS frame cadence, same-session camera release/reopen, interruption behavior, resumption, and non-interrupting manual End Scan synchronization.
7. **Complete Phase 8 reviewed guidance and human referral.** Add only adviser-reviewed immediate actions, verified referral details, and farmer-triggered contact intents; do not add chemical advice from model output.
8. **Review the Summary PDF and partner handoff.** Confirm the PDF excludes exact GPS; check that a farmer's name, verified email, coarse area, report, and PDF reach only the selected partner after explicit consent; verify ticket separation and adviser report approval in Supabase.
9. **Run the agreed project checks before a commit.** The required checks are `npm test`, `npm run lint`, and `npm run typecheck`. Record actual results; do not infer success from prior branches or skip failures.

## Safety and data boundaries

- No fake contacts, local conditions, soil facts, pesticide rates, PHIs, citations, or model success responses.
- Soil and product web research are references. Product-search excerpts are unverified, and soil search results are not soil measurements.
- Do not send exact GPS to Tavily. Nearby-report radius semantics remain separate and consent-controlled.
- Keep `GEMINI_API_KEYS` and `SUPABASE_SERVICE_ROLE_KEY` out of client bundles. Keep `TAVILY_API_KEY` server-only.
- Crop evidence is temporary by default. Label stills support product reading and are not silently reclassified as crop-disease evidence.
- Product help should be accessible to a farmer who cannot read the packet: invite a camera view and speak the visible directions. Ask a clarifying spoken question only when needed to interpret the label; never require the farmer to transcribe it.
