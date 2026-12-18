# Kheti Lens - Round 2 Project Proposal

> Internal product and implementation brief. Use [ROUND_2_SUBMISSION.md](./ROUND_2_SUBMISSION.md) for judge-facing copy; this file also contains team and coding constraints.

**Hackathon:** U-TEC Hackathon Gamma, Dec 17-19, 2026  
**Theme:** Agriculture & Rural Innovation - Crop Disease and Pest Management  
**Working tagline:** Talk, show, and get a safer next step.

## 1. The idea

### One-line concept

Kheti Lens is a location-aware, voice-first Nepali-English crop triage assistant. Farmers confirm where they are growing the crop, see that confirmed area on a simple map, and talk with an AI while showing their plants. The guide directs a field inspection, and the app automatically captures a few usable evidence frames during those prompted views. A final assessment combines those frames with farmer answers and source-labeled local context, including verified nearby agriculture contacts when available. If the connection is weak, farmers can save selected photos and a short voice/text note for review after reconnecting.

### Short pitch

When crop symptoms appear, the farmer must decide whether to monitor, take a safe first step, or seek an agriculture expert. Kheti Lens guides a Nepali-English voice-and-camera inspection, asks about the crop's history and observed symptoms, and combines the answers and visual evidence with available context for the confirmed growing area. A small map shows that area, and a source-backed lookup can surface nearby JTA/Krishi Gyan Kendra contacts. It returns a cautious triage and next step, not an asserted diagnosis. The hackathon pilot focuses on one adviser-selected crop. During a consented live consultation, sampled camera frames and microphone audio are transmitted for AI processing. The app can optionally save a local session video only with separate consent; it does not upload a full video. Kheti Lens supports, but does not replace, a JTA or agronomist.

### Problem and target user

- **Primary users:** Smallholder farmers in Nepal, especially people who have limited access to timely crop advice or prefer speaking Nepali.
- **Supporting users:** Cooperatives, community agriculture workers, and Krishi Gyan Kendra/JTA staff who need a concise, farmer-shared symptom summary.
- **Accessibility and pesticide-safety signal, limited to one study area:** In a 2024 survey of 287 farmers in Ward 9, Rajapur, 54.7% were reported unable to read and write, 5.2% reported formal IPM training, and only 20.2% correctly stated that pesticide instructions should be read before use. The study also reported 34.5% had adequate pesticide-safety knowledge and 86.8% had adequate overall practices. These are findings from a local cross-sectional study, not national estimates or evidence that the project improves safety or diagnosis. They motivate testing voice-first access and source-reviewed pesticide guidance with local farmers.
- **Problem hypothesis to validate:** Between noticing a crop symptom and reaching a trusted adviser, farmers may need help capturing useful evidence, describing the issue, interpreting urgency, and choosing a safe next step that accounts for their crop and growing area. Validate access barriers, response times, and the JTA handoff with farmers and agricultural workers; do not claim a national JTA workload ratio or that the app prevents losses without evidence.
- **Global stakes, not local loss proof:** FAO estimates that plant pests and diseases cause up to 40% of food-crop losses globally. This is not a Nepal-specific estimate and does not establish that lack of guidance caused those losses. [FAO plant-health overview](https://www.fao.org/plant-health-2020/about/en/).

Evidence motivates the pilot but does not prove a nationwide causal claim: the Rajapur survey is a single-ward cross-sectional study ([Karki et al., 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12188041/)); the global pest/pathogen loss assessment is not Nepal-specific ([Savary et al., 2019](https://pubmed.ncbi.nlm.nih.gov/30718852/)). Neither shows that an advice gap caused crop losses. Validate the specific workflow with local farmers and an agriculture worker.

### Product differentiator

Kheti Lens is not a generic crop chatbot or image classifier. Its X factor is a **low-literacy, evidence-to-adviser conversation**: the farmer speaks and shows the field; Live first asks which crop the farmer is growing, coaches the next useful view, and the app keeps only a passing evidence frame; the same voice session then moves from camera guidance to follow-up questions or spoken product-label reading. Live starts in clear, conversational Nepali by default, with a respectful farmer-first voice and an explicit English option. It does not assume a default crop; crop-specific guidance waits until the farmer names the crop. The product path can research a label and capture what a JTA/doctor advised, then should cross-check reliable sources before confirming a rate. Local signals and their uncertainty (weather, nearby reports, verified contacts, and eventually NARC soil properties) give the conversation a place-aware frame without pretending a map cell is the farmer's plot. The app's value is the coordinated workflow—**show → hear → document → check → hand off**—with explicit limits, not a claim that the model alone diagnoses better than an agronomist.

**Pitch line:** “Show the crop. Hear the label. Get a safer next step.” The farmer does not need to type a diagnosis or read a pesticide packet aloud; the assistant guides the camera and explains visible directions in the farmer's language. Phase 7 now connects a schema-validated final triage route, but live model behavior and adviser review remain outstanding. Product dose verification also remains incomplete; do not claim a confirmed diagnosis or completed dose verification.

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

- **Open-Meteo:** Fetch current model conditions and the 14-day forecast for the confirmed area, including temperature, relative humidity, and precipitation where available. Include retrieval time and geographic resolution. These are area-level model estimates, not readings from the farmer's field. Elevation is location metadata from a documented source, not a live weather telemetry value.
- **Supabase PostGIS:** Call a server-controlled `get_nearby_outbreaks` RPC for recent, consented reports, returning aggregates only. A 5 km radius over the previous 14 days may be claimed only when the farmer consented to precise GPS for that query. With a manually selected area, return a ward/municipality-level aggregate and label it as such; never substitute a centroid for the farmer's location.
- **Gemini search grounding:** Use `gemini-3.8-flash` with Google Search grounding to find current, crop- and district-relevant seasonal alerts from credible sources. Preserve citation URL/title, publication or retrieval time, crop/geographic scope, and grounding status. Treat a public alert as an alert, not as proof of disease on this farm.
- **JTA/Krishi Gyan Kendra contact research:** Use server-side Tavily Search based on the confirmed administrative locality (not exact GPS) to find relevant JTA, Krishi Gyan Kendra, or municipal agriculture-office listings. Accept only relevant results on official Nepal government domains (`*.gov.np`) and preserve the source URL/title and retrieval time. Check each displayed phone number against its cited official page before marking it verified or enabling call/SMS actions. Do not infer an unlisted service area or distance from a ward centroid. If no number can be verified, show a generic referral. Map an office only when its location is supported by a reliable source.
- **Soil research:** `POST /api/research/soil` uses Tavily Search with the confirmed administrative locality only; the current client sends only district/municipality/ward fields, not exact GPS. It returns an answer and up to five HTTPS-linked excerpts with a retrieval time. HTTPS is a transport check, not source verification: these results are unverified background references, not farm-specific soil measurements or fertilizer prescriptions. Keep them separate from diagnosis and medication guidance. The client records returned content in the evidence ledger and sends it as explicitly unverified context with the final triage request; it is not presented as a reviewed soil card.
- **Geographic soil quality:** A better Nepal-specific candidate exists: NARC/NSSRC's Digital Soil Map advertises 100 m raster data and a coordinate API for properties including pH, organic matter, total nitrogen, P/K, zinc, boron, and texture. NARC says its mapping uses 23,273 samples from 56 districts/seven provinces; this is meaningful local coverage for broad soil context, not proof of accuracy at an individual farm. The public portal's per-property “data accuracy” field is blank, and its FAQ warns that farm values are predictions and recommends expert interpretation or detailed soil testing. NARC's metadata lists a December 2024 release; its portal says update every five years, while FAO's listing says every two years, so verify the dataset version directly with NARC. The NARC use terms also currently say non-commercial and non-derivative; obtain permission/clarify rights before integration into a product that may be commercial. Show predictions as approximate area context and route fertilizer decisions to applicable NARC recommendations or soil testing. Use the representative point by default; soil use of exact GPS needs consent for that purpose, separate from nearby-report consent. Current Tavily soil search does not use this dataset. [NARC soil data and use terms](https://soil.narc.gov.np/data), [NARC coordinate API](https://soil.narc.gov.np/soil/soilapidoc/), [NARC pH accuracy field](https://soil.narc.gov.np/data/ph/), [FAO dataset limitations](https://www.fao.org/asiapacific/work-in-the-region/regional-priorities/faorap-regional-priority-two/soil-management/capacity-building-and-knowledge-exchange/asia-pacific-knowledge-hub-on-sustainable-soil-and-land-management/sand-and-dust-storms---a-guide-to-mitigation--adaptation--policy-and-risk-management-measures-in-agriculture/en).
- **Water and weather quality:** The current Open-Meteo integration supplies gridded model weather, including precipitation, not irrigation availability or water quality. Open-Meteo also exposes model soil-moisture at several depths and reference evapotranspiration, but these are not currently requested and would be model estimates, not sensor readings; evaluating them as crop-water context would require locally reviewed assumptions and validation. Model resolution varies by provider/region. DHM publishes hydrological stations and observation/data-request services, but its water-quality page says Nepal still lacks a strong ambient-water-quality database. A station's river level, modelled soil moisture, or rainfall estimate cannot establish the farmer's canal schedule, well level, or irrigation-water safety. Add station context only when a relevant station, timestamp, distance/catchment, and observation/forecast status are available; do not infer farm water conditions from the municipality. [Open-Meteo model variables](https://open-meteo.com/en/docs), [DHM hydrological stations/data](https://dhm.gov.np/pages/data), [DHM water-quality limitations](https://dhm.gov.np/hydrology/water-quality).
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

### Flow 3A — Product label and medication questions

This is a separate Live conversation mode, not a crop-triage outcome. When the farmer asks about a pesticide or other crop product, the Live assistant should offer to read the packet: the farmer points the camera at the label, and the app captures a high-resolution still after local blur/brightness checks. Do not require the farmer to read or type the label. Ask only for missing context needed to interpret the visible directions, such as the crop/use row or the water volume they plan to mix.

1. Read the visible product name and applicable directions with the active Live session. Product identity can be approximate when the label photo is readable enough to assist; do not block label reading on an exact web match.
2. Ask whether a JTA/doctor has already recommended a product or amount, and capture the answer as farmer-reported context. The farmer should not have to read or type the packet. Search Tavily using the visible product name and crop, with active ingredient/formulation/pest details only when available. Do not block basic product explanation just because an exact web title or every metadata field does not match.
3. Do not restrict general product research to government websites. Search broadly for relevant sources, then judge each source by who published it, evidence quality, date, geography, and whether the crop, use, formulation, and product actually match. Prefer the applicable package label/registration record and manufacturer technical documents for product-specific directions; credible universities, extension services, peer-reviewed research, and established agricultural references can add context or corroboration. Government sources are valuable, but are not a blanket requirement. Retailer pages, forums, and unsourced articles may help discover terms or leads, but are not enough by themselves to support a treatment rate. Tavily hits remain candidate references: the current endpoint returns unverified excerpts and does not inspect the cited page or validate dosage. Compare relevant sources with the visible packet and farmer-reported JTA/doctor direction. A rate can be described as supported only after source-page review and clear applicability; do not infer a rate from a search snippet or a near-match product.
4. When a supported rate is printed per a known water volume and the farmer states the amount of water, the deterministic calculator may scale that same printed unit (`ml` or `g`) proportionally. It must not convert units, invent a rate, or derive per-hectare recommendations. If product/use identity or source evidence is unclear, or a discrepancy between packet, research, and reported JTA/doctor advice remains unresolved, explain what does not line up and ask the farmer to confirm before mixing. Do not dismiss or silently override the human adviser.
5. Product help does not continue into crop disease triage, structured triage submission, or Summary PDF generation. The farmer can return to the crop flow explicitly. End Scan releases the camera while preserving the same Live voice session; label capture may reopen the camera without starting another Live session.

Implementation files and known gaps are tracked in [DEVELOPER_HANDOFF.md](../DEVELOPER_HANDOFF.md). In particular, validate spoken label-reading accuracy and conflict behavior with an agriculture adviser before presenting chemical-use guidance as safe.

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
- Put verified low-risk IPM steps first. For a product-use question, let the farmer show the packet, hear the directions, and report any JTA/doctor recommendation. Do not require an exact web-title match for basic label reading. For an amount, review credible source pages for product/use/rate and compare them with the visible packet and reported adviser direction; an unverified Tavily excerpt is not enough. If the applicable rate is supported and printed per a known water volume, scale the same printed unit to the farmer's stated mix volume without unit conversion. If source evidence is incomplete or a discrepancy remains unresolved, explain it and ask the farmer to confirm before mixing.
- Provide a crop-specific, adviser-reviewed monitoring schedule: week-by-week checkpoints, simple daily observations, and red flags that trigger JTA escalation. Do not invent a number of weeks or red-flag timeline when no reviewed plan exists; show that the schedule needs expert confirmation.
- Offer the same lightweight on-device **English Summary PDF**. Do not bundle the full video into the PDF or ZIP.

### Flow 5 — Connectivity fallback

If bandwidth weakens but remains usable, keep Live voice when possible and reduce frame size/cadence (never above 1 FPS). If fully offline, save only up to six farmer-selected photos and a short voice/text note locally, mark the case pending, and allow cancel/delete. After reconnect, ask before sending selected evidence for a new asynchronous AI triage. Do not record full video in the offline fallback. A separate local session-video export may be offered only as an optional secondary feature, with explicit recording consent, user review, and no automatic cloud upload. Upload a PDF/report or evidence images to Supabase only after separate cloud-storage consent.

### Mermaid flowchart

```mermaid
flowchart TD
    A["Open app"] --> B["Verified email link + named farmer profile"]
    B --> C{"Confirm growing area"}
    C -->|"GPS permission and farmer confirmation"| D["Use precise coordinates for this request"]
    C -->|"Manual selection"| E["Select district, municipality, ward/locality"]
    C -->|"Declines both"| V["Visual-only mode; local context unavailable"]
    D --> F["Lock area and resolution"]
    E --> F
    F --> M["Show confirmed area on map; label marker precision"]
    M --> R["Start background research"]
    M --> L["Connect gemini-4-live"]
    R --> W["Open-Meteo current and 14-day context"]
    R --> P{"Location precision"}
    P -->|"Consented precise GPS"| P1["PostGIS get_nearby_outbreaks: 5 km, 14 days"]
    P -->|"Manual locality"| P2["Ward/municipality aggregate; no 5 km claim"]
    R --> S["gemini-3.8-flash + Google Search: public crop alerts with citations"]
    R --> C2["Search official JTA/Krishi Gyan Kendra contacts; verify details and citations"]
    R --> SOIL["Tavily soil lookup by administrative area; unverified excerpts"]
    W --> X["Normalize source, time, resolution, and status"]
    P1 --> X
    P2 --> X
    S --> X
    C2 --> X
    SOIL --> SOILLEDGER["Record unverified soil answer and source links in review ledger"]
    X --> U["Send concise labeled context update"]
    L --> C1["1 FPS camera plus 16 kHz voice; active camera coaching"]
    U --> C1
    C1 --> E1["Tentative observations + timestamped evidence ledger"]
    C1 --> MED{"Farmer asks for product or medication help?"}
    MED -->|"Yes"| PMODE["Enter product-help mode in the same Live session"]
    PMODE --> LABEL["Capture label still; local blur/brightness gate"]
    LABEL --> READ["Live reads visible label directions; ask for missing crop/use/water context"]
    READ --> WEB["Server Tavily research; candidate sources and unverified excerpts"]
    WEB --> VERIFY["Review credible source pages against the label and reported JTA/doctor advice"]
    VERIFY --> CONFLICT{"Can credible source evidence reconcile product/use/rate and reported adviser advice?"}
    CONFLICT -->|"Yes; supported per-water rate"| MIX["Optional same-unit proportional mix calculation"]
    CONFLICT -->|"No / unresolved conflict / unclear"| HUMAN["Explain uncertainty; ask JTA/doctor to confirm before mixing"]
    MIX --> PQA["Voice-only product Q&A; skip disease triage and PDF"]
    HUMAN --> PQA
    PQA -->|"Farmer chooses crop check"| C1
    PQA -->|"Done"| ENDPRODUCT["End product help; no triage/PDF generated"]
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
    A1 --> HANDOFF{"Farmer chooses a verified partner and consents?"}
    B1 --> HANDOFF
    H --> HANDOFF
    HANDOFF -->|"Yes"| CASE["Create private ticket + share Summary PDF"]
    CASE --> ADVISER["Assigned adviser replies and approves report"]
    ADVISER --> HISTORY["Farmer sees ticket-specific history and approved advice"]
    HANDOFF -->|"No"| LOCAL["Keep Summary PDF with farmer"]
    V --> L
    V --> X0["Set local-context status to unavailable"]
    X0 --> U
```

### ASCII user-flow diagram

```text
[Open app] -> [Verified email link + named farmer profile]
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
 [Product question] -> [Photograph label -> Live reads directions -> ask JTA/doctor advice -> review credible product sources -> same-unit mix math only for a supported per-water rate -> skip crop triage/PDF]
 [No area]         -> [Visual-only triage; local context unavailable]
 [Offline]         -> [Up to 6 selected photos + short note; pending; ask before AI review]
```

## 3. Safety and trust are product features

The assistant is a **triage and referral tool**, not a definitive diagnostic authority.

- Use explicit result states: `HEALTHY_OR_NO_ISSUE_VISIBLE`, `NEED_CLEARER_IMAGE`, `POSSIBLE_ISSUE`, and `URGENT_EXPERT_REVIEW`.
- Do not show a model-generated numeric confidence score in the hackathon demo. Explain evidence quality, observed signs, and uncertainty in plain language. Reconsider a numeric score only after evaluation establishes what it means and shows that users can interpret it safely.
- Healthy, blurry, non-plant, or ambiguous inputs must not trigger invented diagnoses or pesticide recommendations.
- Location-aware triage requires a farmer-confirmed coarse growing area. Precise GPS is optional and requires separate consent. If location or local data is unavailable, state that clearly and limit the result to evidence the system actually has.
- Map the action branches to the canonical states: `POSSIBLE_ISSUE` + `LOW_MEDIUM` severity is Manageable/Early-stage; `URGENT_EXPERT_REVIEW` + `HIGH` severity is Severe/Urgent escalation. Do not introduce the alternate branch labels as new model states.
- Keep nearby reports, public seasonal alerts, weather estimates, and image observations as distinct evidence types with separate provenance. A public alert or weather correlation is not proof of a farm diagnosis.
- Prefer prevention, monitoring, and low-risk IPM steps. For chemical product help, let the farmer show the packet and report what the JTA/doctor advised. Use Tavily to find candidate references, then require source review before calling an amount supported. Do not require a perfect web-title match to read/explain a visible label, but do not treat a near-match as dosage evidence. A deterministic same-unit calculation may scale a supported per-volume rate to the farmer's stated water volume. Never infer an unreadable rate, convert units, or use an unverified search excerpt as proof. If the evidence does not resolve an applicability or dosage discrepancy, explain it and ask the farmer to confirm with the adviser before mixing.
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
| Background research | Server-side Open-Meteo, Supabase PostGIS RPC, Gemini Search-grounded public alerts, Tavily contact discovery, and administrative-area soil references; product-label lookup is a separate Live tool path. Keep provenance and verification status explicit. |
| Server boundary | Next.js server routes issue short-lived Gemini Live tokens, run research/triage, and keep Gemini/Supabase service credentials off the client |
| Geographic context | GPS with explicit consent and confirmation, or mandatory district/municipality/ward selection; show the confirmed location on a compact map and label manual representative points as approximate area-level locations |
| Weather source | Open-Meteo current conditions and 14-day forecast; label the provider/model time and area resolution. Elevation is location metadata, not weather telemetry |
| Backend | Supabase email Auth and PostgreSQL with RLS; PostGIS `get_nearby_outbreaks` returns coarse aggregates; private case Storage is written only after explicit partner-sharing consent |
| PDF | `jsPDF` generates a lightweight, English-only local Summary PDF from validated triage and cited context; Nepali remains available in the UI and voice readout |
| Referral actions | Verified contact records plus user-triggered native `tel:` and prefilled `sms:` intents; include copy fallbacks |
| Map UI | A compact Leaflet map of the farmer-confirmed location is in scope; distinguish precise GPS from approximate administrative-area markers. Do not add outbreak layers or broad map analytics |
| Guided evidence capture | Browser camera preview plus lightweight local blur/brightness checks during short capture windows requested by Live; up to six passing evidence frames per session for MVP, temporary by default |
| Local fallback | Browser storage for up to six offline-selected photos and a short voice/text note; no full offline video recording |
| Optional session video | Local-only recording may be added as a secondary feature with separate explicit consent, device/storage checks, review, and delete controls; never required for triage or uploaded by default |
| Runtime validation | TypeScript types and runtime schema validation before rendering, branching, or generating the PDF |

Supabase is the app backend for verified-email account access, consented partner cases, and PostGIS queries; it is not the Gemini media-processing service. Next.js server routes keep model credentials private and issue ephemeral Live tokens. The browser sends consented Live media to Gemini, while IndexedDB keeps offline selected evidence local. A farmer-share action persists the identity and coarse case details and uploads the generated Summary PDF to the selected partner's private case; precise GPS is excluded from the shared area and PDF.

This section describes target behavior and code status separately. See [DEVELOPER_HANDOFF.md](../DEVELOPER_HANDOFF.md) for the current code map and remaining work. The current branch includes the guided Live flow, source-labeled context ledger, final triage, and Summary PDF. It also includes verified-email roles, admin approval, a consented partner ticket, private PDF access, case-specific messages, an adviser-approved response flow, ticket-scoped text Q&A, a farmer voice follow-up path, and an adviser voice scribe that produces an editable draft. Apply migrations 003–006 and pass role-based Supabase acceptance before presenting these case features as demo-ready. Farmer and adviser voice transcripts/model metadata are scoped to each case; raw audio and ephemeral tokens are not stored. The Live follow-up context is bounded to recent saved chat and voice turns plus the latest approved adviser report. Case-event push alerts, sharing withdrawal, and retention/deletion controls remain unimplemented. Live credentials and agriculture-adviser review are still needed. If a source or model fails, show a clear unavailable/retry state and never fabricate localized claims.

### Model access, explicit fallbacks, and credentials

- Use `gemini-4-live` as the Live primary and `gemini-3.8-live` as the only planned Live fallback. Keep `proactive_video` disabled by default; guided turns and app-controlled capture are the intended inspection flow. Confirm access, quota, audio behavior, function calls, and scan-stop behavior for both models before the event.
- Use `gemini-3.8-flash` as the primary model for Search-grounded public alerts and final structured triage. `gemini-3.6-flash` and `gemini-3.5-flash-lite` are candidate fallbacks for server-side research/triage only after confirming the exact model is enabled for the project and has the required image input, structured-output, and (for research) Search-grounding support. Test output quality against the same cases and runtime schema before allowing failover. Do not configure a `gemini-3.7-*` ID unless a current official model card verifies that exact ID and capability; it is not in the model catalog reviewed for this proposal.
- Use Tavily Search for agriculture-contact discovery, administrative-area soil references, and product research with a server-only `TAVILY_API_KEY`. Keep Tavily separate from Gemini's seasonal-alert grounding; do not expose the key in browser code or use it to bypass provider quotas. Source requirements depend on the claim: verify agriculture contacts against their official page; for general soil/product research, government sites are not mandatory, but every source needs provenance and an applicability/quality review. Soil excerpts remain unverified background only; product search excerpts cannot supply pesticide dose or PHI.
- Keep fallback lists role-specific. A Flash model is not a replacement for a Live audio session. Never silently change models: record and show the selected fallback, and surface an explicit unavailable/retry state if no approved model works. Do not switch models to hide invalid or unsafe output; schema failures remain errors.
- Store comma-separated Gemini credentials in server-only `GEMINI_API_KEYS`; trim and validate entries without logging them or exposing them to the browser. Keys from the same Google Cloud project do not create extra quota. On HTTP 429, honor `Retry-After` and back off; use another key only when it is explicitly provisioned with an independent, permitted quota. Otherwise use a pretested, role-compatible model fallback where appropriate or show a retry state. Key rotation is operational failover, not a way to bypass rate limits.

Keep the structured result consistent with the safety states: `severity` is `HIGH` or `LOW_MEDIUM` only when an issue is assessed, and is `null` for healthy-looking or insufficient-evidence outcomes. `phi_waiting_days` is populated only from a verified, applicable product-label record and is `null` otherwise. Do not force a healthy/uncertain result into a disease severity or invent a safe-harvest interval to satisfy the JSON shape.

The validated triage contract includes: canonical `triage_state`; nullable `severity`; observed signs and evidence quality; farmer-reported context; explicit uncertainty; cited local-context entries with source/time/resolution/status; provisional likely causes; low-risk `action_plan`; an adviser-reviewed `monitoring_plan` (weeks, checkpoints, daily observations, red flags, and source); JTA handoff notes; verified referral details; and product-label-backed chemical/PHI fields only when applicable. Invalid or incomplete output produces an explicit retry/referral state, never a success-shaped fallback.

### Important implementation details

- **Protect model credentials:** Never place a long-lived Gemini API key in browser code. Use a server endpoint to issue a short-lived Live API ephemeral token with model/config constraints. Keep the server-side `GEMINI_API_KEYS` comma-separated key pool private; honor backoff and rotate only to credentials with independent, permitted quota.
- **Run parallel research safely:** Start weather, nearby-report, seasonal-alert, and official agriculture-contact retrieval after location lock while Live starts. Refresh at a documented interval or meaningful event, not per video frame. Apply timeouts, source allowlists/quality checks, and per-source stale/unavailable states.
- **Ground seasonal alerts:** Use `gemini-3.8-flash` with Google Search grounding for district/crop-specific public alerts. Preserve returned citation URLs/titles and publication/retrieval time; prefer official agriculture sources. Do not convert an unverified search result into a confirmed local outbreak or treatment instruction.
- **Verify local agriculture contacts:** Use Tavily Search with the confirmed administrative locality, not exact GPS, to discover relevant JTA/Krishi Gyan Kendra/municipal agriculture-office listings. Accept only relevant official Nepal government domains (`*.gov.np`), preserve source and retrieval time, and verify any phone number directly against its cited official page. Leave service area unset unless it is explicit in the office title. Only verified numbers enable `tel:`/SMS actions; show a generic referral when no number is verified.
- **Query spatial reports correctly:** Call `get_nearby_outbreaks` server-side, with a fixed 5 km/14-day scope and aggregate-only output when the farmer separately consented to precise coordinates. For manually selected areas, use a labeled ward/municipality aggregate; do not claim a farm-centered 5 km radius.
- **Label microclimate honestly:** Use Open-Meteo current/model conditions and 14-day forecast (and past values only when supported by the selected endpoint); show model/update time and spatial resolution. Do not describe model estimates as on-farm sensor telemetry. Keep elevation as separately sourced location metadata.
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
- **Protect cloud data:** Enable RLS for every exposed Supabase table and storage bucket; limit cases to the farmer and active assigned organization members; keep service-role credentials server-side. Provision platform admins out of band. A verified email is an account credential, not legal identity.

### Data boundary

| Data | Device | Cloud |
|---|---|---|
| Live consultation media | Camera preview and microphone access are permission-based | Streamed camera frames (no more than 1 FPS) and microphone audio are transmitted to Gemini for processing during a consented consultation |
| Offline evidence | Up to six farmer-selected photos and a short voice/text note are saved locally; the case is marked pending | Submit selected evidence for AI review only when the farmer chooses to do so after reconnecting; cloud storage requires separate consent |
| Guided evidence frames | Up to six frames pass local quality checks and are held temporarily for the current case | Sent to the final AI assessment only after the user has consented to that processing; no Supabase upload without separate storage consent |
| Summary PDF | Generated on request from validated findings and source-labeled context | Remains local unless the farmer explicitly chooses a partner handoff; the private case PDF is readable only by the farmer and that partner's active members |
| Shared crop case | Farmer reviews the partner, shared fields, and consent before sending | Persist ticket code, farmer name/verified email, coarse confirmed area, validated report, and PDF under RLS; no exact GPS; generic in-app notifications |
| Location | Use the confirmed area for current research; exact coordinates only for a consented query | Persist only the minimum area detail with separate consent; do not retain precise GPS by default |
| Optional session recording | Local only, separate opt-in (including whether to include audio), review/delete before sharing | Never automatically uploaded; not required for triage |
| Full offline video | Not recorded as part of the fallback | Never upload to Gemini or Supabase |

## 5. Data and service design

- **Agriculture contacts:** Search current official sources for nearby JTA, Krishi Gyan Kendra, or municipal agriculture-office listings using the confirmed locality. Do not send exact GPS coordinates to contact research. Check each contact detail against its cited source, show source and retrieval/verification date, and label unverified candidates clearly. Enable direct call/SMS actions only for verified numbers. If none is verified, provide a generic referral without inventing a phone number.
- **Chemical and safe-harvest data:** Let Live read a farmer-shown label aloud and ask what the JTA/doctor recommended. Search results are candidate references; a source review must establish whether the rate fits the product/use before describing it as supported. Do not require an exact web-title match for basic label reading, and do not treat a near-match or unverified excerpt as a dose source. A same-unit proportional calculation is allowed for a supported per-volume rate and the farmer's stated water volume. If the label, credible sources, and reported adviser direction leave an unresolved discrepancy, explain it and ask the farmer to confirm before mixing.
- **Required geographic context:** Require a farmer-confirmed local area at the finest reliable level (ward/locality where supported; otherwise district and municipality) for location-aware triage. Exact GPS is optional, separately permissioned, and confirmed before use. Manual areas may map to a sourced representative point/elevation for area-level weather lookup, but not to a farm-centered 5 km query. If the farmer provides no area, allow visual-only triage, mark local context unavailable, and make no localized claims.
- **Local conditions:** Retrieve source-labeled weather for the confirmed area when available, and show its source, retrieval time, and geographic resolution. Treat weather as context, never proof of a disease. Use nearby crop reports only when real, consented, recent, and reliable; otherwise explicitly show that no verified nearby signal is available. Calculate a true 5 km radius only from farmer-consented precise coordinates for that request; a municipality's representative point is not the farmer's location. Do not retain exact coordinates by default or seed synthetic reports as live evidence.
- **Deferred geographic features:** Broad outbreak map layers and PostGIS analytics are outside the core demo. A compact map showing the farmer-confirmed location is core; office markers require a reliable sourced location. The focused source-labeled context pipeline and consent-correct nearby query are core. Expose only coarse aggregates.
- **Case identity and access:** Email magic-link confirmation identifies an account credential, not a person's legal identity. A farmer explicitly selects a verified partner and consents before their name, verified email, coarse confirmed area, report, and PDF enter that partner's case queue. RLS scopes cases to the farmer and active members of that partner; adviser reports remain private until the adviser approves them. The case loop is implemented in code but needs the Supabase migration and role-based acceptance checks before a live pilot. No AI-generated adviser report is sent.
- **Storage retention:** The private case bucket and participant access policies are present in migration 003. Retention/deletion controls and withdrawal after sharing are not implemented; use only with informed demo participants until those policies are agreed and built. Do not treat email verification as legal identity or a mobile contact method.

## 6. 36-hour build scope

The official rules allow pre-event brainstorming, research, tool installation, and environment preparation; project-specific development intended for judging must happen during the 36-hour event. The team should record AI assistance and pre-existing materials used and be ready to explain its own implementation.

### Must demonstrate: one trustworthy vertical slice

1. Email magic-link sign-in and a named farmer profile, then a confirmed GPS area (separate permission and explicit confirmation) or manual district + municipality/ward selection. Adviser and organization accounts remain pending until an administrator verifies and assigns them. Show the confirmed location on a compact map; identify a manual representative point as approximate. Email is an account credential, not verified legal identity.
2. Background research that runs alongside Live: Open-Meteo current/14-day weather context, PostGIS recent nearby aggregates with correct 5 km consent semantics, Gemini Search-grounded crop/area alerts, source-checked nearby JTA/Krishi Gyan Kendra contacts, and unverified Tavily soil references queried by administrative area. Show each source's time, geographic resolution, verification status, and unavailable/stale state. Soil lookup is not a field measurement or a fertilizer recommendation.
3. A Nepali-English live inspection for one adviser-selected crop, including targeted camera coaching, quality-gated evidence capture, and frame-send status. At the end of the visual scan, stop video and release the camera while keeping the microphone and same Live session active for voice-only questions; synchronize a farmer-triggered stop to Live using a non-interrupting client-content update.
4. On a prompted hold-steady view, automatically capture a candidate from a short local camera-frame window, filter obvious blur/brightness failures, and retry when no candidate passes. Keep at most six passing evidence frames temporarily for the session; farmers do not need to click a shutter or select each frame.
5. Maintain a timestamped evidence ledger that distinguishes farmer-reported facts, tentative visual observations, image metadata, and source-labeled local context.
6. Final `gemini-3.8-flash` structured triage from the bounded evidence frames, corrected transcript, farmer answers, and validated local context; validate the response at runtime and cover all four canonical states.
7. A safe result card with observed signs, farmer-reported context, evidence quality, uncertainty, source-labeled local context, and low-risk next steps. Live reads only the validated report fields; UI/PDF remain the authoritative report.
8. Both action branches: severe cases show verified human referral, user-triggered `tel:`/prefilled `sms:` intents, and immediate precautions; manageable cases show verified IPM and adviser-reviewed multi-week monitoring/red flags.
9. A downloadable lightweight **English Summary PDF** generated with jsPDF, containing captured symptom views, confirmed-area context, sources/timestamps, findings, and action plan. Nepali remains available in the UI and voice readout. No full-video/ZIP bundle in the primary flow.
10. A weak/offline fallback that reduces frame size/cadence while keeping voice where possible; fully offline, save up to six selected photos plus a short voice/text note locally, mark pending, and ask before asynchronous review after reconnect.
11. A clear privacy explanation: Live media and final evidence are AI-processed with consent; exact location, cloud storage, and optional local video recording are separate choices.
12. The current code also includes a consented JTA handoff: a signed-in farmer can select an active verified partner in the confirmed district/municipality, create a unique ticket, and share the farmer identity, report, coarse area, and private PDF. The partner can message the farmer and explicitly approve a written response; the farmer sees only approved advice in that ticket's history. **This slice, ticket-scoped text Q&A, resumed voice follow-up, and the editable adviser voice-scribe path still need migration setup and role-based acceptance checks before they are presented as a working demo.** Voice session transcripts/model metadata are ticket-scoped; raw audio and ephemeral tokens are not stored. Case-event push alerts are not implemented; existing weather/alert web-push is separate. Sharing withdrawal and retention/deletion controls are also not implemented.

### Defer until the vertical slice works

- Broad outbreak map layers and analytics beyond the focused nearby aggregate query; the simple confirmed-location map is part of the core flow.
- Case-event push alerts, sharing withdrawal, case deletion/retention controls, seven-day image comparison, and full offline video recording.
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

- A first-time farmer can access the app through a verified email magic link and a named profile; adviser and organization accounts cannot access cases until an admin approves and assigns them.
- A farmer can share a ticket only after selecting a verified partner and consenting; the ticket shows a unique code, farmer contact details to the selected partner, private PDF, and isolated case messages.
- An assigned adviser can write and explicitly approve a response; the farmer sees only approved reports and the JTA-entered medication decision. No treatment is inferred while waiting, and the reopened ticket does not claim to offer AI Q&A yet.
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
| Sensitive location/image data is over-collected | Require only a coarse confirmed area for location-aware triage; make GPS optional, minimize retention, use RLS for shared case data, and expose only coarse aggregates |
| Location or weather data is inaccurate or misleading | Display source, timestamp, and geographic resolution; state when data is unavailable; never equate weather or nearby counts with diagnosis |
| Demo contacts or outbreak reports appear real | Verify contacts and use only reliable, consented reports; never present synthetic records as live outbreak evidence |
| Team overcommits in 36 hours | Keep one crop and a small set of reviewed content; implement the location/context pipeline, compact confirmed-location map, and PDF as core. Treat the new partner handoff as an optional slice until Supabase role checks pass; defer AI case Q&A, push alerts, retention/deletion, broad map analytics, full recording, and multi-week historical comparisons |

## 9. Round 2 positioning

**Innovation:** Kheti Lens turns a live field walk into a structured crop case. It coaches a farmer through targeted inspection, automatically captures quality-gated evidence when the farmer holds the requested view, records spoken context, and combines those with confirmed-area research. It then returns uncertainty-aware triage, reviewed next steps, and a portable JTA handoff—not just an image label or open-ended live chat.

**Feasibility:** The core pilot supports one crop, one locality workflow with a compact confirmed-location map, a bounded research pipeline with source-checked local agriculture contacts, a live guided inspection, a simple local image-quality gate, up to six temporary evidence frames, one validated final assessment, an English-only jsPDF summary, and verified or clearly generic referral. The sharpness check is a capture aid—not a disease detector. Email roles, the consented partner case loop, ticket-scoped text and voice follow-up, and the adviser voice scribe are implemented in code but still require database setup and role-based acceptance; case-event alerts, retention/deletion, broad map analytics, and session-video recording remain secondary or out of scope until verified.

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
