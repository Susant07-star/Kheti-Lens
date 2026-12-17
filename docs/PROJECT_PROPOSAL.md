# KrishiDrishti AI - Round 2 Project Proposal

> Internal product and implementation brief. Use [ROUND_2_SUBMISSION.md](./ROUND_2_SUBMISSION.md) for judge-facing copy; this file also contains team and coding constraints.

**Hackathon:** U-TEC Hackathon Gamma, Dec 17-19, 2026  
**Theme:** Agriculture & Rural Innovation - Crop Disease and Pest Management  
**Working tagline:** Talk, show, and get a safer next step.

## 1. The idea

### One-line concept

KrishiDrishti AI is a location-aware, voice-first Nepali-English crop triage assistant. Farmers confirm where they are growing the crop, see that confirmed area on a simple map, and talk with an AI while showing their plants. The guide directs a field inspection, and the app automatically captures a few usable evidence frames during those prompted views. A final assessment combines those frames with farmer answers and source-labeled local context, including verified nearby agriculture contacts when available. If the connection is weak, farmers can save selected photos and a short voice/text note for review after reconnecting.

### Short pitch

When crop symptoms appear, the farmer must decide whether to monitor, take a safe first step, or seek an agriculture expert. KrishiDrishti AI guides a Nepali-English voice-and-camera inspection, asks about the crop's history and observed symptoms, and combines the answers and visual evidence with available context for the confirmed growing area. A small map shows that area, and a source-backed lookup can surface nearby JTA/Krishi Gyan Kendra contacts. It returns a cautious triage and next step, not an asserted diagnosis. The hackathon pilot focuses on one adviser-selected crop. During a consented live consultation, sampled camera frames and microphone audio are transmitted for AI processing. The app can optionally save a local session video only with separate consent; it does not upload a full video. KrishiDrishti supports, but does not replace, a JTA or agronomist.

### Problem and target user

- **Primary users:** Smallholder farmers in Nepal, especially people who have limited access to timely crop advice or prefer speaking Nepali.
- **Supporting users:** Cooperatives, community agriculture workers, and Krishi Gyan Kendra/JTA staff who need a concise, farmer-shared symptom summary.
- **Accessibility and pesticide-safety signal, limited to one study area:** In a 2024 survey of 287 farmers in Ward 9, Rajapur, 54.7% were reported unable to read and write, 5.2% reported formal IPM training, and only 20.2% correctly stated that pesticide instructions should be read before use. The study also reported 34.5% had adequate pesticide-safety knowledge and 86.8% had adequate overall practices. These are findings from a local cross-sectional study, not national estimates or evidence that the project improves safety or diagnosis. They motivate testing voice-first access and source-reviewed pesticide guidance with local farmers.
- **Problem hypothesis to validate:** Between noticing a crop symptom and reaching a trusted adviser, farmers may need help capturing useful evidence, describing the issue, interpreting urgency, and choosing a safe next step that accounts for their crop and growing area. Validate access barriers, response times, and the JTA handoff with farmers and agricultural workers; do not claim a national JTA workload ratio or that the app prevents losses without evidence.
- **Global stakes, not local loss proof:** FAO estimates that plant pests and diseases cause up to 40% of food-crop losses globally. This is not a Nepal-specific estimate and does not establish that lack of guidance caused those losses. [FAO plant-health overview](https://www.fao.org/plant-health-2020/about/en/).

Evidence motivates the pilot but does not prove a nationwide causal claim: the Rajapur survey is a single-ward cross-sectional study ([Karki et al., 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12188041/)); the global pest/pathogen loss assessment is not Nepal-specific ([Savary et al., 2019](https://pubmed.ncbi.nlm.nih.gov/30718852/)). Neither shows that an advice gap caused crop losses. Validate the specific workflow with local farmers and an agriculture worker.

### Product differentiator

KrishiDrishti is not a general plant-chat interface. Its X factor is an **active, guided field inspection and case handoff**: **confirm the place → see the area on a map → show the crop → receive a targeted camera instruction → answer relevant symptom questions → capture a clear view automatically when the farmer holds the plant steady → combine the evidence with confirmed-area context → get cautious triage and a source-backed local referral**. The Live model supports the conversation; the app's inspection flow, evidence ledger, provenance-labeled local research, reviewed action playbooks, and expert referral make the service crop- and place-aware.

### Problem-to-design rationale to validate

- **Accessible interaction:** The Bardiya study's literacy finding motivates testing spoken Nepali/English interaction and low-text controls with local farmers. It is not evidence that every farmer prefers voice or that voice alone improves outcomes.
- **More than one view:** A single close-up may not show the whole plant, symptom distribution, affected plant part, or progression. The product therefore guides a short inspection and asks the farmer about onset and spread. This is a product-design rationale, not a claim that multiple images guarantee a diagnosis.
- **Useful expert handoff:** A farmer may need help organizing what they saw, when it began, what else is affected, and what local context is available before speaking with an adviser. The pilot should test whether the evidence ledger and PDF help advisers; do not claim a particular JTA-to-farm ratio, avoidable visits, or time savings without local evidence.

## 2. End-to-end user flows

### Flow 1 — Start, location, and consent

1. On app load, create a Supabase Anonymous Auth session; do not show an email/password signup.
2. Explain why the app needs an area. The farmer either grants one-time GPS permission and confirms the displayed location/coordinates, or selects district plus municipality and ward/locality. Map manual selections to a sourced representative point and elevation where available; label these as area-level metadata, not the farmer's precise position.
3. Show the confirmed area on a compact map. For GPS, show the position only after separate browser permission and explicit confirmation for this request. For manual selection, show a sourced representative point or locality and label it **approximate area**, never as the farmer's exact position. A map must not turn a manual area into a farm-centered radius or imply precision the source does not support.
4. Keep exact GPS optional, separately permissioned, and limited to the current request. Do not retain or upload precise coordinates by default. A manual ward/municipality selection is not the farmer's precise location.
5. If the farmer declines both options, continue in visual-only mode, label local context unavailable, and make no localized claims. Do not block a safe visual triage.
6. Before Live starts, clearly explain that sampled camera frames and microphone audio will be sent for live AI processing, and that automatically captured evidence frames and the case notes may be sent to the final AI assessment. Ask permission for camera/microphone access. Local session-video recording and cloud persistence are separate choices.

### Flow 2 — Parallel local research

Immediately after the area is confirmed, start a server-side research job while the farmer begins the Live conversation. Refresh only on a defined timer or meaningful context change, not once per video frame.

- **Open-Meteo:** Fetch current model conditions and the seven-day forecast for the confirmed area, including temperature, relative humidity, and precipitation where available. Include retrieval time and geographic resolution. These are area-level model estimates, not readings from the farmer's field. Elevation is location metadata from a documented source, not a live weather telemetry value.
- **Supabase PostGIS:** Call a server-controlled `get_nearby_outbreaks` RPC for recent, consented reports, returning aggregates only. A 5 km radius over the previous 14 days may be claimed only when the farmer consented to precise GPS for that query. With a manually selected area, return a ward/municipality-level aggregate and label it as such; never substitute a centroid for the farmer's location.
- **Gemini search grounding:** Use `gemini-3.8-flash` with Google Search grounding to find current, crop- and district-relevant seasonal alerts from credible sources. Preserve citation URL/title, publication or retrieval time, crop/geographic scope, and grounding status. Treat a public alert as an alert, not as proof of disease on this farm.
- **JTA/Krishi Gyan Kendra contact research:** In parallel, use server-side, Search-grounded research based on the confirmed administrative locality (not exact GPS) to find relevant JTA, Krishi Gyan Kendra, or municipal agriculture-office listings. Return only details supported by a credible official source: organization/person and role where published, service area, public contact details, source URL/title, retrieval time, and verification status. Check that each displayed phone number appears in its cited source before marking it verified or enabling call/SMS actions. Do not infer distance from a ward centroid or fabricate a contact; if no contact can be verified, show a generic referral. Map an office only when its location is supported by a reliable source.
- **Context envelope:** Normalize all results as `{source, retrieved_at, valid_time, geographic_resolution, status, data}`. Show loading, stale, unavailable, no-verified-report, and no-verified-contact states explicitly. Never fabricate missing values. Inject only a concise, source-labeled summary into the Live session and final triage request.

### Flow 3 — Guided visual scan, then voice Q&A

1. Connect the browser to `gemini-4-live` with a short-lived server-issued token. Keep the primary experience bidirectional Nepali-English voice plus rear-camera frames.
2. Process microphone input with `AudioWorklet` as mono 16-bit PCM at 16 kHz (`audio/pcm;rate=16000`); decode model output at 24 kHz, inspect the actual playback `AudioContext.sampleRate`, and adapt if needed.
3. Stream sampled video at no more than 1 FPS. Show the last-frame-sent time. The assistant actively coaches useful camera moves, such as getting closer to spots, turning a leaf over, or showing the stem/neighboring plant. Provide pause/mute controls.
4. Enable `inputAudioTranscription: {}` and `outputAudioTranscription: {}`. Accumulate both transcripts, treat them as fallible, and let the farmer correct crop or symptom details.
5. Keep Live in its fast default mode by omitting `thinkingLevel`; enable `contextWindowCompression: { slidingWindow: {} }` and session resumption, retaining the actual handle. On `serverContent.interrupted`, stop playback and clear queued audio immediately.
6. Pass new research through a supported Live context-update mechanism as concise, labeled facts; do not interrupt active speech. Test the behavior with the selected model/API version. Multi-step research and final triage remain server-side `gemini-3.8-flash` tasks.
7. When Live identifies a view worth inspecting, it asks the farmer to hold the plant steady in a visible guide area and requests an evidence capture through an app-controlled function call. The browser opens a short capture window using locally available camera-preview frames, runs lightweight blur/brightness checks, and retains the best passing frame. This is a quality filter, not disease detection; it cannot guarantee diagnostic quality or recover the exact past frame Live saw.
8. Keep a timestamped evidence ledger with separate entries for farmer-reported facts, Live's tentative visual observations, selected frame metadata, and source-labeled local context. Capture up to six passing evidence frames per session for the MVP; this is a technical payload bound, not a farmer photo-taking quota. If no frame passes the quality threshold, do not save a poor frame; ask the farmer to steady/reposition and retry.
9. When Live proposes that the visual scan is complete, it may announce the transition and request the app-controlled `stop_camera_scan` action. The app stops sending video and releases the camera track while keeping the microphone and Live session active. If the farmer ends the scan directly, the client must also send an immediate, non-interrupting user-role client-content update to the same Live session stating that the visual scan ended and voice-only Q&A should begin. Do not leave Live prompting for camera views or rely on the model alone to decide it has seen enough.
10. Continue with voice-only follow-up questions in the same Live session. Accumulate and let the farmer correct the answers/transcript before final review.
11. Keep captured evidence session-scoped and temporary by default. The farmer can inspect/delete captured evidence or cancel the case. Uploading images to Supabase Storage requires separate consent.

### Flow 4 — Structured triage and action branches

After the farmer confirms the inspection is complete, send the evidence ledger, corrected transcript, automatically captured passing frames, farmer answers, confirmed crop/area, and validated context envelope to one server-side `gemini-3.8-flash` triage request. Do not send every Live frame to the final model. Validate the complete response against a strict runtime schema before rendering, speaking, branching, storing, or generating a PDF.

The canonical triage states remain `HEALTHY_OR_NO_ISSUE_VISIBLE`, `NEED_CLEARER_IMAGE`, `POSSIBLE_ISSUE`, and `URGENT_EXPERT_REVIEW`. The user's requested action branches are derived from those states and `severity`, not new competing triage enums:

- `POSSIBLE_ISSUE` with `severity: LOW_MEDIUM` -> **Manageable / early-stage branch**.
- `URGENT_EXPERT_REVIEW` with `severity: HIGH` -> **Severe / urgent escalation branch**.
- Healthy or insufficient-evidence states -> no invented diagnosis, pesticide advice, or urgency; reassure or request clearer evidence.

The final report should separate **Observed signs**, **Farmer-reported context**, **Likely causes with uncertainty**, **Low-risk immediate steps**, and **Questions/notes for a JTA**, while preserving the canonical state and severity. After schema validation, render the report and generate the PDF from that validated object. Return only its approved, localized fields to the Live session for spoken explanation; the readout must not introduce new diagnoses or advice. For high-stakes instructions, prefer exact reviewed text rather than an open-ended paraphrase.

#### Branch A — Severe / urgent escalation

- Show only adviser-reviewed, crop-appropriate immediate precautions. Do not infer containment instructions from model output alone.
- Show the nearest verified Krishi Gyan Kendra, Municipal Krishi Shakha, or JTA contact, including source and last-verified date. If none is verified, use a generic referral.
- Offer a native call link (`tel:+977...`) and, where supported, a prefilled SMS link (`sms:+977...?body=...`) with URL-encoded crop, selected locality, symptoms, and relevant context. The farmer reviews and sends the SMS; the app does not send it silently. Provide copy/share fallbacks.
- Offer a lightweight on-device **English Summary PDF** with captured symptom views, confirmed area (not exact GPS by default), sourced microclimate/local-alert context, triage findings, uncertainty, approved action plan, and verified referral details.

#### Branch B — Manageable / early-stage issue

- Explain observed signs and uncertainty. Describe weather or nearby-report context as correlation/context, not proven cause.
- Present likely causes only as provisional possibilities supported by the crop-specific review; do not convert the Live model's observations into a confirmed diagnosis.
- Put verified low-risk IPM steps first. Give chemical dosage or harvest interval only from an adviser-verified, crop/pest-matched local product label.
- Provide a crop-specific, adviser-reviewed monitoring schedule: week-by-week checkpoints, simple daily observations, and red flags that trigger JTA escalation. Do not invent a number of weeks or red-flag timeline when no reviewed plan exists; show that the schedule needs expert confirmation.
- Offer the same lightweight on-device **English Summary PDF**. Do not bundle the full video into the PDF or ZIP.

### Flow 5 — Connectivity fallback

If bandwidth weakens but remains usable, keep Live voice when possible and reduce frame size/cadence (never above 1 FPS). If fully offline, save only up to two farmer-selected photos and a short voice/text note locally, mark the case pending, and allow cancel/delete. After reconnect, ask before sending selected evidence for a new asynchronous AI triage. Do not record full video in the offline fallback. A separate local session-video export may be offered only as an optional secondary feature, with explicit recording consent, user review, and no automatic cloud upload. Upload a PDF/report or evidence images to Supabase only after separate cloud-storage consent.

### Mermaid flowchart

```mermaid
flowchart TD
    A["Open app"] --> B["Create Supabase anonymous session"]
    B --> C{"Confirm growing area"}
    C -->|"GPS permission and farmer confirmation"| D["Use precise coordinates for this request"]
    C -->|"Manual selection"| E["Select district, municipality, ward/locality"]
    C -->|"Declines both"| V["Visual-only mode; local context unavailable"]
    D --> F["Lock area and resolution"]
    E --> F
    F --> M["Show confirmed area on map; label marker precision"]
    M --> R["Start background research"]
    M --> L["Connect gemini-4-live"]
    R --> W["Open-Meteo current and 7-day context"]
    R --> P{"Location precision"}
    P -->|"Consented precise GPS"| P1["PostGIS get_nearby_outbreaks: 5 km, 14 days"]
    P -->|"Manual locality"| P2["Ward/municipality aggregate; no 5 km claim"]
    R --> S["gemini-3.8-flash + Google Search: public crop alerts with citations"]
    R --> C2["Search official JTA/Krishi Gyan Kendra contacts; verify details and citations"]
    W --> X["Normalize source, time, resolution, and status"]
    P1 --> X
    P2 --> X
    S --> X
    C2 --> X
    X --> U["Send concise labeled context update"]
    L --> C1["1 FPS camera plus 16 kHz voice; active camera coaching"]
    U --> C1
    C1 --> E1["Tentative observations + timestamped evidence ledger"]
    E1 --> Q{"Potential useful view?"}
    Q -->|"Yes: hold steady"| CAP["App captures locally; blur/brightness gate"]
    Q -->|"No: continue inspection"| C1
    CAP -->|"Pass"| E2["Keep temporary frame; max 6 per session"]
    CAP -->|"Fail"| RETRY["Ask farmer to steady/reposition"]
    RETRY --> C1
    E2 --> C1
    E1 --> STOP["Farmer finishes scan or Live requests stop_camera_scan"]
    E2 --> STOP
    STOP --> AUDIO["App stops video/releases camera; syncs manual stop to Live"]
    AUDIO --> KEEP["Microphone and same Live session stay active"]
    KEEP --> QA["Voice-only follow-up Q&A; farmer can correct answers"]
    QA --> DONE["Farmer confirms final review"]
    DONE --> T["Final gemini-3.8-flash structured triage"]
    T --> J{"Canonical state and severity"}
    J -->|"URGENT_EXPERT_REVIEW + HIGH"| A1["Branch A: precautions, verified JTA, tel/SMS, Summary PDF"]
    J -->|"POSSIBLE_ISSUE + LOW_MEDIUM"| B1["Branch B: IPM, reviewed monitoring plan, red flags, Summary PDF"]
    J -->|"HEALTHY_OR_NO_ISSUE_VISIBLE"| H["Reassure; no invented diagnosis"]
    J -->|"NEED_CLEARER_IMAGE"| I["Ask for another guided clear view"]
    V --> L
    V --> X0["Set local-context status to unavailable"]
    X0 --> U
```

### ASCII user-flow diagram

```text
[Open app] -> [Supabase anonymous session; no signup]
                     |
                     v
          [Confirm farm growing area]
             /                   \
 [GPS + permission + confirm]   [Select district/municipality/ward]
             \                   /
              +------[Lock area + resolution]------+
                            |
            [Show confirmed area on map]
              [Manual marker = approximate]
                            |
            +---------------+----------------+----------------+----------------+
            |               |                |                |
      [Open-Meteo]   [PostGIS nearby]   [Search-grounded] [Official JTA/KGK
       weather/elev.  5 km only with     crop alerts]     contact lookup]
                      precise consent    citations         cited + checked
            +---------------+----------------+----------------+
                            |
             [Source/time/resolution envelope]
                            |
             +--------------+--------------+
             |                             |
 [Gemini Live coach]       [Context update to Live]
 [sampled video + voice] <------------------+
             |
 [Live coaching + observation ledger]
             |
 [Live asks: hold/reposition plant]
             |
 [Browser checks short local capture window]
    [blur/brightness gate; keep best passing frame]
             |
 [Temporary evidence set: up to 6 passing frames]
             |
 [Farmer ends scan or Live requests scan completion]
             |
 [App stops video/releases camera; manual stop syncs to Live]
              |
 [Microphone and same Live session stay active]
              |
 [Live asks follow-up questions; farmer answers]
              |
 [Farmer confirms final review]
              |
 [Final triage: frames + Q&A + local context]
             |
 [gemini-3.8-flash strict JSON; runtime validation]
             |
      +------+-------------------+
      |                          |
 [Urgent / HIGH]          [Possible / LOW_MEDIUM]
      |                          |
 [Verified JTA, tel/SMS,    [IPM, reviewed multi-week
  containment, PDF]          monitoring + red flags, PDF]

 [Healthy/unclear] -> [No invented diagnosis; reassure or request clearer evidence]
 [No area]         -> [Visual-only triage; local context unavailable]
 [Offline]         -> [2 selected photos + short note; pending; ask before AI review]
```

## 3. Safety and trust are product features

The assistant is a **triage and referral tool**, not a definitive diagnostic authority.

- Use explicit result states: `HEALTHY_OR_NO_ISSUE_VISIBLE`, `NEED_CLEARER_IMAGE`, `POSSIBLE_ISSUE`, and `URGENT_EXPERT_REVIEW`.
- Do not show a model-generated numeric confidence score in the hackathon demo. Explain evidence quality, observed signs, and uncertainty in plain language. Reconsider a numeric score only after evaluation establishes what it means and shows that users can interpret it safely.
- Healthy, blurry, non-plant, or ambiguous inputs must not trigger invented diagnoses or pesticide recommendations.
- Location-aware triage requires a farmer-confirmed coarse growing area. Precise GPS is optional and requires separate consent. If location or local data is unavailable, state that clearly and limit the result to evidence the system actually has.
- Map the action branches to the canonical states: `POSSIBLE_ISSUE` + `LOW_MEDIUM` severity is Manageable/Early-stage; `URGENT_EXPERT_REVIEW` + `HIGH` severity is Severe/Urgent escalation. Do not introduce the alternate branch labels as new model states.
- Keep nearby reports, public seasonal alerts, weather estimates, and image observations as distinct evidence types with separate provenance. A public alert or weather correlation is not proof of a farm diagnosis.
- Prefer prevention, monitoring, and low-risk IPM steps. Chemical recommendations require a trusted local source for registration, crop/pest applicability, dosage, protective equipment, and pre-harvest interval. If that source is unavailable, say so and refer the farmer to a JTA.
- Show multi-week monitoring schedules and escalation red flags only from an adviser-reviewed, crop-specific playbook. Never generate an arbitrary number of monitoring weeks or unverified red-flag timeline.
- Show the source and date for any verified chemical or harvest guidance. Never calculate a safe-harvest date from an unverified model-generated interval.
- Seeded outbreak records, mock JTA contacts, and prototype screens must be visibly labeled as demo data. Never present them as live reports or verified services.
- Ask permission before using the camera, microphone, precise location, or uploading evidence. Provide a clear way to cancel or delete locally saved evidence and avoid storing precise GPS longer than needed.

## 4. Proposed technical direction

| Area | Direction |
|---|---|
| Web app | Next.js App Router (React) and TypeScript; pin a supported stable major at Hour 0 (Next.js 15 only if still supported) |
| UI | Tailwind CSS and Lucide icons; mobile-first, accessible Nepali-English screens |
| Live consultation | `@google/genai` Live API with `gemini-4-live` primary; pretested `gemini-3.8-live` fallback, subject to project access and quota |
| Structured triage | `gemini-3.8-flash` primary, with only pretested compatible fallback models and runtime schema validation |
| Background research | Server-side parallel pipeline: Open-Meteo, Supabase PostGIS RPC, and `gemini-3.8-flash` with Google Search grounding for public crop alerts and nearby agriculture-contact research; test compatible fallbacks before enabling them |
| Server boundary | Next.js server routes issue short-lived Gemini Live tokens, run research/triage, and keep Gemini/Supabase service credentials off the client |
| Geographic context | GPS with explicit consent and confirmation, or mandatory district/municipality/ward selection; show the confirmed location on a compact map and label manual representative points as approximate area-level locations |
| Weather source | Open-Meteo current conditions and seven-day forecast; label the provider/model time and area resolution. Elevation is location metadata, not weather telemetry |
| Backend | Supabase Anonymous Auth and PostgreSQL with RLS; PostGIS `get_nearby_outbreaks` returns coarse aggregates; Storage is consent-based |
| PDF | `jsPDF` generates a lightweight, English-only local Summary PDF from validated triage and cited context; Nepali remains available in the UI and voice readout |
| Referral actions | Verified contact records plus user-triggered native `tel:` and prefilled `sms:` intents; include copy fallbacks |
| Map UI | A compact Leaflet map of the farmer-confirmed location is in scope; distinguish precise GPS from approximate administrative-area markers. Do not add outbreak layers or broad map analytics |
| Guided evidence capture | Browser camera preview plus lightweight local blur/brightness checks during short capture windows requested by Live; up to six passing evidence frames per session for MVP, temporary by default |
| Local fallback | Browser storage for up to two offline-selected photos and a short voice/text note; no full offline video recording |
| Optional session video | Local-only recording may be added as a secondary feature with separate explicit consent, device/storage checks, review, and delete controls; never required for triage or uploaded by default |
| Runtime validation | TypeScript types and runtime schema validation before rendering, branching, or generating the PDF |

Supabase is the app backend for anonymous identity, user-scoped case records, and PostGIS queries; it is not the Gemini media-processing service. Next.js server routes keep model credentials private and issue ephemeral Live tokens. The browser sends consented Live media to Gemini, while IndexedDB keeps offline selected evidence local. Uploading photos, PDF reports, or precise location to Supabase requires separate consent.

This is a proposed direction, not a pre-built application. During the event, use a supported framework release the team can explain and implement within 36 hours. A farmer-confirmed growing area with a simple map, background local research including source-checked agriculture contacts, the live consultation, structured triage, a one-tap English Summary PDF, and referral branches are core. Precise GPS and cloud file storage are optional. Confirm model/grounding access and quotas before the event; if a source or model fails, show a clear unavailable/retry state and never fabricate localized claims.

### Model access, explicit fallbacks, and credentials

- Use `gemini-4-live` as the Live primary and `gemini-3.8-live` as the only planned Live fallback. Keep `proactive_video` disabled by default; guided turns and app-controlled capture are the intended inspection flow. Confirm access, quota, audio behavior, function calls, and scan-stop behavior for both models before the event.
- Use `gemini-3.8-flash` as the primary model for Search-grounded public alerts and final structured triage. `gemini-3.6-flash` and `gemini-3.5-flash-lite` are candidate fallbacks for server-side research/triage only after confirming the exact model is enabled for the project and has the required image input, structured-output, and (for research) Search-grounding support. Test output quality against the same cases and runtime schema before allowing failover. Do not configure a `gemini-3.7-*` ID unless a current official model card verifies that exact ID and capability; it is not in the model catalog reviewed for this proposal.
- The requested `gemini-2.5-flash` contact-research model is deprecated: Google's current model page says requests to that ID automatically route to `gemini-3.5-flash-lite`. Do not rely on that implicit redirect. Use the existing `gemini-3.8-flash` research role for the JTA/Krishi Gyan Kendra search; consider `gemini-3.5-flash-lite` only as an explicitly selected, tested, role-compatible server-side fallback after verifying Search grounding, structured contact output, citations, and safety. Show the model actually used and surface failures instead of silently switching.
- Keep fallback lists role-specific. A Flash model is not a replacement for a Live audio session. Never silently change models: record and show the selected fallback, and surface an explicit unavailable/retry state if no approved model works. Do not switch models to hide invalid or unsafe output; schema failures remain errors.
- Store comma-separated Gemini credentials in server-only `GEMINI_API_KEYS`; trim and validate entries without logging them or exposing them to the browser. Keys from the same Google Cloud project do not create extra quota. On HTTP 429, honor `Retry-After` and back off; use another key only when it is explicitly provisioned with an independent, permitted quota. Otherwise use a pretested, role-compatible model fallback where appropriate or show a retry state. Key rotation is operational failover, not a way to bypass rate limits.

Keep the structured result consistent with the safety states: `severity` is `HIGH` or `LOW_MEDIUM` only when an issue is assessed, and is `null` for healthy-looking or insufficient-evidence outcomes. `phi_waiting_days` is populated only from a verified, applicable product-label record and is `null` otherwise. Do not force a healthy/uncertain result into a disease severity or invent a safe-harvest interval to satisfy the JSON shape.

The validated triage contract includes: canonical `triage_state`; nullable `severity`; observed signs and evidence quality; farmer-reported context; explicit uncertainty; cited local-context entries with source/time/resolution/status; provisional likely causes; low-risk `action_plan`; an adviser-reviewed `monitoring_plan` (weeks, checkpoints, daily observations, red flags, and source); JTA handoff notes; verified referral details; and product-label-backed chemical/PHI fields only when applicable. Invalid or incomplete output produces an explicit retry/referral state, never a success-shaped fallback.

### Important implementation details

- **Protect model credentials:** Never place a long-lived Gemini API key in browser code. Use a server endpoint to issue a short-lived Live API ephemeral token with model/config constraints. Keep the server-side `GEMINI_API_KEYS` comma-separated key pool private; honor backoff and rotate only to credentials with independent, permitted quota.
- **Run parallel research safely:** Start weather, nearby-report, seasonal-alert, and official agriculture-contact retrieval after location lock while Live starts. Refresh at a documented interval or meaningful event, not per video frame. Apply timeouts, source allowlists/quality checks, and per-source stale/unavailable states.
- **Ground seasonal alerts:** Use `gemini-3.8-flash` with Google Search grounding for district/crop-specific public alerts. Preserve returned citation URLs/titles and publication/retrieval time; prefer official agriculture sources. Do not convert an unverified search result into a confirmed local outbreak or treatment instruction.
- **Verify local agriculture contacts:** Use the confirmed administrative locality, not exact GPS, for Search-grounded JTA/Krishi Gyan Kendra/municipal agriculture-office research. Check each published contact detail against its cited official source, keep retrieval/verification time and service area, and label candidates as unverified until checked. Only verified numbers enable `tel:`/SMS actions; show a generic referral when no contact is verified. Google's current model page marks `gemini-2.5-flash` deprecated and says it auto-routes to `gemini-3.5-flash-lite`; use `gemini-3.8-flash` for this research unless the replacement has been explicitly tested and approved, and never rely on implicit routing.
- **Query spatial reports correctly:** Call `get_nearby_outbreaks` server-side, with a fixed 5 km/14-day scope and aggregate-only output when the farmer separately consented to precise coordinates. For manually selected areas, use a labeled ward/municipality aggregate; do not claim a farm-centered 5 km radius.
- **Label microclimate honestly:** Use Open-Meteo current/model conditions and seven-day forecast (and past values only when supported by the selected endpoint); show model/update time and spatial resolution. Do not describe model estimates as on-farm sensor telemetry. Keep elevation as separately sourced location metadata.
- **Update Live context:** Inject only a concise validated snapshot with source, timestamp, and geographic resolution using a documented Live context-update mechanism. Test updates during speech so research does not interrupt or override the farmer.
- **Handle Live sessions honestly:** Enable `contextWindowCompression: { slidingWindow: {} }`. Start with session resumption enabled, retain the actual resumable handle received from the service, and pass that handle when reconnecting. Handle the server's impending-disconnect signal. A five-minute consultation is a target to test, not a guarantee.
- **Keep Live responsive:** Omit `thinkingLevel` to use the fast default mode. Keep Proactive Video disabled by default; provide an obvious pause/mute control. Keep multi-step triage separate from live coaching.
- **Handle browser audio formats:** Use an `AudioWorklet` on HTTPS to resample microphone input to mono 16-bit little-endian PCM at 16 kHz (`audio/pcm;rate=16000`). Decode model audio at 24 kHz; request a 24 kHz playback `AudioContext` where supported, inspect the actual `sampleRate`, and adapt/resample if it differs.
- **Capture usable transcripts:** Set `inputAudioTranscription: {}` and `outputAudioTranscription: {}` in the Live session configuration. Accumulate the `inputTranscription` and `outputTranscription` text events as the dialogue log passed to structured triage; treat transcription as fallible and allow the farmer to correct key crop or symptom details.
- **Handle barge-in:** When `serverContent.interrupted` arrives, immediately stop current playback and clear all queued/scheduled model audio so it does not play over the farmer.
- **Budget the stream:** Sample video on-device and send no more than one frame per second. Live camera frames and microphone audio are transmitted to Gemini during a consented live consultation; the offline photo-and-note fallback is a separate review.
- **Capture evidence on a guided view:** Do not use a blind 4-second timer or run another vision model on every frame. When Live asks the farmer to hold/reposition a plant part, the client opens a short (about 1.5–2 second) local capture window. Sample frames from the camera preview, score basic sharpness/brightness locally, keep the best passing frame, and retry if none pass. The local heuristic filters obvious quality failures; it does not detect disease, guarantee a diagnostically clear image, or identify the exact past frame Live saw.
- **Bound and label evidence:** Keep up to six automatically captured passing frames per session for the MVP. Store them temporarily with timestamp, requested plant part, quality status, and associated farmer/Live note. Do not retain or transmit every local camera frame; do not save failed-quality frames. Let the farmer inspect/delete the evidence set and cancel the case.
- **Separate Live and final review:** Live uses sampled frames for coaching. At session completion, send the bounded evidence set, observation ledger, corrected transcript, farmer answers, and validated context to one structured final call. Explain up front that evidence frames may be processed by both stages. Do not silently reuse the Live stream or claim that Live exposes all its visual memory as files.
- **Return the validated result safely:** Validate the complete structured response first. Make that object the source for the UI and PDF; pass only its approved localized fields to Live for the spoken explanation. Never let a free-form voice readout add a diagnosis, chemical advice, or other unsupported content.
- **Optional session recording:** Keep full consultation recording secondary and local-only, behind separate explicit consent. Check platform support and available storage; provide review/delete controls. Do not include it in the offline fallback, upload it automatically, or make it a dependency for triage. No ZIP/full-video bundle in the primary flow.
- **Low-bandwidth mode:** If connectivity remains usable, keep Live voice where possible and reduce JPEG size/cadence while never exceeding one frame per second. Show the frame delivery time and offer a visible mode toggle.
- **Build the Summary PDF:** Generate an English-only PDF on-device with `jsPDF` after validated triage. Include captured symptom views, confirmed locality and geographic resolution, sourced microclimate/alert context, triage findings and uncertainty, approved action/monitoring plan, and verified referral. Render only approved English report fields, not raw Nepali transcript text. Keep Nepali in the UI and voice readout; do not render Devanagari through the jsPDF path. If Nepali PDF output is added later, first select and test a shaping-capable rendering path with conjuncts and vowel marks. Exclude full video and exact GPS by default; do not upload without separate consent.
- **Make contact actions user-controlled:** Use a verified contact only. `tel:` opens the native dialer; `sms:` opens a prefilled draft that the farmer reviews and sends. URL-encode the body and offer copy/share fallbacks.
- **Validate model output:** Enforce the JSON shape at the API boundary, validate it against the app's runtime schema, and show an explicit retry state when output is invalid. A JSON schema constrains format, not factual accuracy.
- **Protect cloud data:** Enable RLS for every exposed Supabase table and storage bucket; scope user-owned scans to the anonymous `auth.uid()` and keep service-role credentials server-side. Anonymous Auth is not durable identity.

### Data boundary

| Data | Device | Cloud |
|---|---|---|
| Live consultation media | Camera preview and microphone access are permission-based | Streamed camera frames (no more than 1 FPS) and microphone audio are transmitted to Gemini for processing during a consented consultation |
| Offline evidence | Up to two farmer-selected photos and a short voice/text note are saved locally; the case is marked pending | Submit selected evidence for AI review only when the farmer chooses to do so after reconnecting; cloud storage requires separate consent |
| Guided evidence frames | Up to six frames pass local quality checks and are held temporarily for the current case | Sent to the final AI assessment only after the user has consented to that processing; no Supabase upload without separate storage consent |
| Summary PDF | Generated locally from validated findings and source-labeled context | Upload only with separate cloud-storage consent |
| Location | Use the confirmed area for current research; exact coordinates only for a consented query | Persist only the minimum area detail with separate consent; do not retain precise GPS by default |
| Optional session recording | Local only, separate opt-in (including whether to include audio), review/delete before sharing | Never automatically uploaded; not required for triage |
| Full offline video | Not recorded as part of the fallback | Never upload to Gemini or Supabase |

## 5. Data and service design

- **Agriculture contacts:** Search current official sources for nearby JTA, Krishi Gyan Kendra, or municipal agriculture-office listings using the confirmed locality. Do not send exact GPS coordinates to contact research. Check each contact detail against its cited source, show source and retrieval/verification date, and label unverified candidates clearly. Enable direct call/SMS actions only for verified numbers. If none is verified, provide a generic referral without inventing a phone number.
- **Chemical and safe-harvest data:** Show product-specific guidance only when a local crop- and pest-matched product label has been verified by an agriculture adviser. Otherwise, withhold dosage and countdowns and refer the farmer to a JTA.
- **Required geographic context:** Require a farmer-confirmed local area at the finest reliable level (ward/locality where supported; otherwise district and municipality) for location-aware triage. Exact GPS is optional, separately permissioned, and confirmed before use. Manual areas may map to a sourced representative point/elevation for area-level weather lookup, but not to a farm-centered 5 km query. If the farmer provides no area, allow visual-only triage, mark local context unavailable, and make no localized claims.
- **Local conditions:** Retrieve source-labeled weather for the confirmed area when available, and show its source, retrieval time, and geographic resolution. Treat weather as context, never proof of a disease. Use nearby crop reports only when real, consented, recent, and reliable; otherwise explicitly show that no verified nearby signal is available. Calculate a true 5 km radius only from farmer-consented precise coordinates for that request; a municipality's representative point is not the farmer's location. Do not retain exact coordinates by default or seed synthetic reports as live evidence.
- **Deferred geographic features:** Broad outbreak map layers and PostGIS analytics are outside the core demo. A compact map showing the farmer-confirmed location is core; office markers require a reliable sourced location. The focused source-labeled context pipeline and consent-correct nearby query are core. Expose only coarse aggregates.
- **Storage retention:** If cloud storage is added, define a short retention period, provide deletion, and document access. Do not treat anonymous user IDs as proof of identity.

## 6. 36-hour build scope

The official rules allow pre-event brainstorming, research, tool installation, and environment preparation; project-specific development intended for judging must happen during the 36-hour event. The team should record AI assistance and pre-existing materials used and be ready to explain its own implementation.

### Must demonstrate: one trustworthy vertical slice

1. Zero-signup start with Supabase Anonymous Auth, then a confirmed GPS area (separate permission and explicit confirmation) or manual district + municipality/ward selection. Show the confirmed location on a compact map; identify a manual representative point as approximate.
2. Background research that runs alongside Live: Open-Meteo current/7-day weather context, PostGIS recent nearby aggregates with correct 5 km consent semantics, Gemini Search-grounded crop/area alerts, and source-checked nearby JTA/Krishi Gyan Kendra contacts. Show each source's time, geographic resolution, verification status, and unavailable/stale state.
3. A Nepali-English live inspection for one adviser-selected crop, including targeted camera coaching, quality-gated evidence capture, and frame-send status. At the end of the visual scan, stop video and release the camera while keeping the microphone and same Live session active for voice-only questions; synchronize a farmer-triggered stop to Live using a non-interrupting client-content update.
4. On a prompted hold-steady view, automatically capture a candidate from a short local camera-frame window, filter obvious blur/brightness failures, and retry when no candidate passes. Keep at most six passing evidence frames temporarily for the session; farmers do not need to click a shutter or select each frame.
5. Maintain a timestamped evidence ledger that distinguishes farmer-reported facts, tentative visual observations, image metadata, and source-labeled local context.
6. Final `gemini-3.8-flash` structured triage from the bounded evidence frames, corrected transcript, farmer answers, and validated local context; validate the response at runtime and cover all four canonical states.
7. A safe result card with observed signs, farmer-reported context, evidence quality, uncertainty, source-labeled local context, and low-risk next steps. Live reads only the validated report fields; UI/PDF remain the authoritative report.
8. Both action branches: severe cases show verified human referral, user-triggered `tel:`/prefilled `sms:` intents, and immediate precautions; manageable cases show verified IPM and adviser-reviewed multi-week monitoring/red flags.
9. A downloadable lightweight **English Summary PDF** generated with jsPDF, containing captured symptom views, confirmed-area context, sources/timestamps, findings, and action plan. Nepali remains available in the UI and voice readout. No full-video/ZIP bundle in the primary flow.
10. A weak/offline fallback that reduces frame size/cadence while keeping voice where possible; fully offline, save up to two selected photos plus a short voice/text note locally, mark pending, and ask before asynchronous review after reconnect.
11. A clear privacy explanation: Live media and final evidence are AI-processed with consent; exact location, cloud storage, and optional local video recording are separate choices.

### Defer until the vertical slice works

- Broad outbreak map layers and analytics beyond the focused nearby aggregate query; the simple confirmed-location map is part of the core flow.
- Persistent cloud case history, cloud photo/PDF storage, seven-day image comparison, and full offline video recording.
- Optional online session-video recording/export if it threatens the guided triage, PDF, or reliable handoff flow.
- Additional crops, multilingual expansion beyond the pilot language pair, and advanced sensor integrations.

### Suggested order

- **Before the event:** Choose one pilot crop with an agriculture adviser, verify primary and proposed fallback model access/quota/capabilities, install tools, and prepare permitted healthy, unclear, and symptomatic example images. Test Live tool calls, manual scan-stop synchronization, structured-output validation, and Research grounding. Verify one local referral contact or plan to use a generic referral. Do not prepare product-specific treatment guidance without an adviser-verified local label.
- **At Hour 0:** Start a clean project repository and keep project-specific code commits within the official development window. Do not prewrite app components in a scratch repository; disclose any permitted starter templates, assets, datasets, and substantial AI assistance.
- **First block:** Build the consultation shell, confirmed GPS/manual locality flow, map preview with clear precision labels, permission states, and Live API connection; test camera, microphone, and resumption on a target phone.
- **Second block:** Implement parallel Open-Meteo, PostGIS, grounded-alert, and official JTA/Krishi Gyan Kendra contact research; label source/time/resolution/verification and test no-data/stale/error paths.
- **Third block:** Implement camera coaching, local quality-gated capture, the evidence ledger, transcript correction, strict triage validation, both safe branches, and adviser-reviewed content.
- **Fourth block:** Add the English-only jsPDF Summary PDF, validated spoken readout, verified referral and user-triggered contact intents, plus the local photo-and-note fallback.
- **Final block:** Test on a real phone and weak network, exercise approved model/key failover without quota cycling, verify GPS consent/radius semantics, fix highest-risk failures, rehearse the demo, and remove unsupported claims.

## 7. Success criteria for the demo

- A first-time user can start a scan without an email/password form.
- The flow can decline to diagnose an unclear or non-plant image.
- Healthy-looking input does not produce a disease diagnosis or chemical treatment.
- A prompted capture window rejects obviously blurry/dark frames, retries rather than saving a failed frame, and keeps only a bounded set of passing evidence.
- The final assessment receives the evidence ledger and bounded images, farmer answers, and validated context; the report, PDF, and spoken readout do not contradict one another.
- A possible issue response separates observed evidence from uncertainty and routes serious cases to human support.
- A location-aware result shows the confirmed GPS/manual area on a map and displays Open-Meteo, nearby-report, public-alert, and local agriculture-contact context with source, freshness, geographic resolution, and contact verification status. A manual marker is clearly approximate. Missing context is stated rather than fabricated; exact GPS is not silently required.
- Nearby reports use a true 5 km radius only for a separately consented precise-location query; manual areas show only the appropriate administrative aggregate.
- Both action branches work: severe referral and reviewed contact intents; manageable IPM and a reviewed multi-week monitoring/red-flag plan.
- English Summary PDF downloads locally with captured evidence, labeled local context, findings, and action plan; Nepali is not rendered through jsPDF.
- Offline photos and notes remain local unless the farmer chooses to submit them; cloud storage requires separate consent.
- Optional session recording is off by default, stored locally only, and independently consented/reviewable/deletable.
- Weather, location, authentication, and model failures have visible, usable fallbacks.
- Local image-quality thresholds are tested on actual target devices, lighting, and crop views; a passing sharpness score is not treated as proof the evidence is diagnostically sufficient.
- Every displayed JTA contact and any chemical/harvest guidance has a verifiable source; only verified contact numbers enable direct call/SMS actions.
- Demo material clearly distinguishes working, simulated, and planned functionality.

Do not claim diagnostic accuracy, pesticide savings, yield improvement, or disease reduction without a defined evaluation and credible evidence.

## 8. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Model overstates a diagnosis or pesticide advice | Explicit uncertainty states, invalid-image checks, strict output validation, source-gated chemical guidance, and human referral |
| Live sessions or mobile media fail during the demo | Keep a photo-and-note review path available and show when AI review is pending |
| Weak connectivity prevents a consultation | Reduce outgoing frame rate while preserving voice if possible; offline, capture selected photos and a short note locally and submit only after user choice |
| Live model notices a sign after the farmer has moved | Ask the farmer to hold/reposition; capture from the next short local window rather than claiming to recover the exact past frame |
| Local sharpness heuristic accepts an unusable image | Use it only as a basic quality gate, allow retry, keep evidence-quality labels, and test across actual target phones/lighting |
| Reusing session frames surprises the farmer | Disclose final-review reuse before the session; keep evidence temporary and provide inspect/delete/cancel controls |
| Voice readout drifts from final assessment | Generate UI/PDF from validated JSON; have Live read only approved localized fields and route critical advice through reviewed text |
| JTA workload/access claims lack evidence | Treat service access and turnaround as pilot questions; verify locally before making numerical claims |
| Sensitive location/image data is over-collected | Require only a coarse confirmed area for location-aware triage; make GPS optional, minimize retention, apply RLS if cloud storage is used, and expose only coarse aggregates |
| Location or weather data is inaccurate or misleading | Display source, timestamp, and geographic resolution; state when data is unavailable; never equate weather or nearby counts with diagnosis |
| Demo contacts or outbreak reports appear real | Verify contacts and use only reliable, consented reports; never present synthetic records as live outbreak evidence |
| Team overcommits in 36 hours | Keep one crop and a small set of reviewed content; implement the location/context pipeline, compact confirmed-location map, and PDF as core, while deferring broad map analytics, cloud history, full recording, and multi-week historical comparisons |

## 9. Round 2 positioning

**Innovation:** KrishiDrishti turns a live field walk into a structured crop case. It coaches a farmer through targeted inspection, automatically captures quality-gated evidence when the farmer holds the requested view, records spoken context, and combines those with confirmed-area research. It then returns uncertainty-aware triage, reviewed next steps, and a portable JTA handoff—not just an image label or open-ended live chat.

**Feasibility:** A focused 36-hour pilot can support one crop, one locality workflow with a compact confirmed-location map, a bounded research pipeline with source-checked local agriculture contacts, a live guided inspection, a simple local image-quality gate, up to six temporary evidence frames, one validated final assessment, an English-only jsPDF summary, and verified or clearly generic referral. The sharpness check is a capture aid—not a disease detector. Broad map analytics, cloud history, and session-video recording remain secondary or out of scope until the core is reliable.

**Impact:** The project aims to help farmers make safer first decisions and communicate symptoms to local agriculture workers. Treat this as intended impact until evaluated with farmers and agricultural advisers.

**Validation plan:** Select one pilot crop with a local adviser, review the voice-first accessibility hypothesis and JTA handoff locally, collect representative healthy/unclear/symptomatic examples with permission, test the four outcome states and capture quality on target phones, and review all actionable advice before demoing it. Do not claim diagnostic accuracy or claim that the project prevents losses without a defined evaluation.

## 10. Official technical references

- [U-TEC Hackathon Gamma official rules](https://www.unitedtechclub.com/docs/u-tec-hackathon-gamma-rules.pdf)
- Karki, R. et al. (2025), [“Knowledge and practices regarding safe pesticide use among farmers in the Bardiya District, Nepal”](https://pmc.ncbi.nlm.nih.gov/articles/PMC12188041/) — local 2024 survey of 287 farmers in Ward 9, Rajapur; not a national estimate.
- [FAO: Plant health](https://www.fao.org/plant-health-2020/about/en/) — global context for plant pests and diseases; not a Nepal-specific loss estimate.
- Savary, S. et al. (2019), [“The global burden of pathogens and pests on major food crops”](https://pubmed.ncbi.nlm.nih.gov/30718852/) — global estimates, not evidence that this project will prevent losses.
- [Google Gemini models](https://ai.google.dev/gemini-api/docs/models)
- [Gemini 3.8 Live](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-live)
- [Gemini 3.6 Flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.6-flash)
- [Gemini 3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite)
- [Gemini 2.5 Flash deprecation notice](https://ai.google.dev/gemini-api/docs/models/gemini-2.5-flash)
- [Gemini Live API capabilities](https://ai.google.dev/gemini-api/docs/live-guide)
- [Live API session management](https://ai.google.dev/gemini-api/docs/live-api/session-management)
- [Gemini Live API ephemeral tokens](https://ai.google.dev/gemini-api/docs/ephemeral-tokens)
- [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output)
- [Gemini Google Search grounding](https://ai.google.dev/gemini-api/docs/google-search)
- [Open-Meteo forecast API](https://open-meteo.com/en/docs)
- [Supabase anonymous sign-ins](https://supabase.com/docs/guides/auth/auth-anonymous)
- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase PostGIS](https://supabase.com/docs/guides/database/extensions/postgis)
- [jsPDF](https://github.com/parallax/jsPDF)
