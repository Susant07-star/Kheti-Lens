# Kheti Lens

Kheti Lens is a mobile-first, Nepali-English crop consultation prototype. It combines a consent-based voice-and-camera session, a bounded evidence review, structured crop triage, and an optional handoff to an agriculture adviser. It is decision support, not a confirmed diagnosis or a replacement for local expert advice.

This repository contains working application code, but external-service configuration and live acceptance are required for several workflows. Read [the developer handoff](./DEVELOPER_HANDOFF.md) for the code map, setup details, known limitations, and outstanding acceptance checks.

## What the software does

- **Confirms an area before localized context:** The farmer can confirm a location for area-level research. Weather comes from Open-Meteo model estimates. Nearby reports use Supabase/PostGIS and apply separate precision rules for GPS and administrative-area queries.
- **Researches local context:** Server routes provide weather, nearby-report, seasonal-alert, agriculture-contact, and locality-based soil-research results. Soil search results are unverified references, not a soil test or fertilizer recommendation. Seasonal-alert API code exists, but seasonal alerts are not yet connected to the farmer-facing context panel. Contact actions are enabled only for verified numbers.
- **Guides a Live consultation:** The app defaults to Nepali and supports English. With explicit consent, Gemini Live receives microphone audio and sampled camera frames. The camera stream is limited to at most one frame per second. The app can capture up to six quality-passing crop frames for review and final assessment; its blur/brightness checks are image-quality filters, not plant or disease detection. Ending the scan releases the camera while keeping voice Q&A available in the same session.
- **Reviews evidence and requests triage:** Farmers can review and correct the transcript and evidence ledger before submitting a bounded packet to server-side Gemini. The response is runtime-validated before display. Invalid output and provider errors produce an explicit retry path rather than a fabricated result.
- **Creates a Summary PDF:** A validated result can be exported as a lightweight English-only PDF. It is generated locally; it is not uploaded unless the farmer separately consents to sharing a case with a partner.
- **Helps read a product label:** A separate Live product-help path can inspect a farmer-shown label and explain legible directions. It does not submit crop triage or generate the crop Summary PDF. Search excerpts are supporting references, not verified dose or pre-harvest-interval instructions.
- **Supports optional offline notes:** IndexedDB can hold a pending case with a short note and up to six farmer-selected photos for later submission. The service worker caches only a static offline notice; it does not cache the app workflow or sync a case automatically.
- **Includes account and adviser case workflows:** Supabase-backed email/password and Google sign-in support farmer and adviser roles, with partner access gated by admin approval. A farmer can explicitly consent to share a report and PDF with an active partner. Advisers can review assigned cases, message the farmer, prepare a voice-assisted editable report draft, and explicitly approve a report before it is shown to the farmer.

The app does not promise diagnostic accuracy, prevention, yield protection, pesticide savings, or reduced crop loss. Soil-search references are not field measurements, weather is not farm-sensor data, and a nearby report or public alert is not proof of a problem on the farmer's field.

## Technology

- **Application:** Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, and Lucide icons.
- **Server routes:** Next.js route handlers keep provider credentials server-side and implement research, ephemeral Live-token provisioning, final triage, and case operations.
- **AI and research:** Gemini Live for consented voice/camera consultation; Gemini for structured final triage and the seasonal-alert API; Open-Meteo for modeled weather; Tavily for contact, soil-reference, and product research. Seasonal alerts are not yet displayed in the farmer-facing context panel.
- **Accounts and data:** Supabase Auth and PostgreSQL, including PostGIS queries and private case-PDF storage protected by row-level security policies.
- **PDF and offline storage:** jsPDF for local English Summary PDFs; browser IndexedDB for pending offline evidence; a small service worker for an offline navigation notice and weather-alert notifications.
- **Checks:** Vitest, ESLint, and TypeScript.

## Run locally

Requirements: Node.js and npm. On Windows PowerShell, copy the example environment file with `Copy-Item`; in a Bash shell, use `cp`.

```powershell
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Add credentials to `.env.local` for the providers you want to use. The main integration settings are:

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEYS` | Required for Gemini Live and server-side triage. Server-only; never expose or commit it. |
| `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase browser client, sign-in, and user-scoped data access. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase operations that require elevated access. Never expose it with a `NEXT_PUBLIC_` prefix. |
| `TAVILY_API_KEY` | Server-side contact, soil-reference, and product searches. |
| `OPEN_METEO_BASE_URL` | Optional override; defaults to the Open-Meteo forecast endpoint. |
| `NEXT_PUBLIC_AGRICULTURE_CONTACTS_MODE` | Optional `demo` mode for admin-entered demo contacts; demo data must remain clearly labeled. |

Other optional settings, including web-push, map, and experimental AgriNet configuration, are documented in [.env.example](./.env.example). Keep `.env.local` private and do not commit credentials.

### Supabase setup

Database-backed accounts, research, and partner cases require a Supabase project. Apply the numbered SQL files in [`src/lib/server/sql/`](./src/lib/server/sql/) in order (`001` through `006`), configure email confirmation and the `/auth/callback` redirect, and bootstrap the platform administrator as described in migration `003`. Configure the server-only service-role key only for server operations. See [the developer handoff](./DEVELOPER_HANDOFF.md) for the detailed setup and role-based acceptance checklist.

Do not use real farmer data until row-level security, farmer/adviser role isolation, partner assignment, and consent-based PDF sharing have been verified against the target Supabase project. Demo partner records and phone numbers must be explicitly identified as demo data.

## Commands

- `npm run dev` — Start the development server.
- `npm run build` — Create a production build.
- `npm run start` — Serve a production build.
- `npm run typecheck` — Generate Next.js route types and run TypeScript checks.
- `npm run lint` — Run ESLint.
- `npm test` — Run Vitest unit and route tests.

## Project layout

- `src/app/` — App Router UI, layout, and API route handlers.
- `src/components/` — Farmer flow, evidence review, triage, accounts, and adviser case UI.
- `src/lib/client/` — Browser Live session, Supabase client, offline queue, and case handoff.
- `src/lib/server/` — Provider adapters, model boundaries, PDF generation, and server utilities.
- `src/lib/server/sql/` — Ordered Supabase/PostgreSQL migrations.
- `src/types/` — Shared context, Live, triage, and UI contracts.
- `public/` — Service worker, offline notice, and microphone AudioWorklet.
- `docs/` — Product rationale, execution gates, team ownership, and submission materials.

## Important implementation limits

- Live credentials, target-device behavior, and final model responses still need live-service testing. Runtime schema validation checks output shape; it does not prove agronomic correctness.
- Seasonal-alert API implementation is present but is not yet wired into the farmer-facing local-context panel. Locality-based soil results are unverified search references.
- Supabase account and partner-case code requires migrations and role-based RLS acceptance. Do not treat the presence of UI or route code as proof of deployment security.
- Adviser review is still needed for agronomic guidance and label-related behavior. Chemical rates and pre-harvest intervals must not be inferred from search excerpts.
- Offline mode stores selected evidence locally; it does not record full video, submit automatically, or make the consultation available offline.

## Project references

- [Product and safety proposal](./docs/PROJECT_PROPOSAL.md)
- [Hackathon execution guide and acceptance gates](./docs/HACKATHON_EXECUTION_GUIDE.md)
- [Team ownership](./docs/TEAM_WORK_SPLIT.md)
- [Judge-facing submission](./docs/ROUND_2_SUBMISSION.md)
- [Current implementation handoff](./DEVELOPER_HANDOFF.md)
