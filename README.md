# Kheti Lens

Location-aware, voice-first Nepali-English crop triage and referral assistant built for **U-TEC Hackathon Gamma**.

- Judge-facing overview: [docs/ROUND_2_SUBMISSION.md](./docs/ROUND_2_SUBMISSION.md)
- Detailed product and safety proposal: [docs/PROJECT_PROPOSAL.md](./docs/PROJECT_PROPOSAL.md)
- Current implementation and developer handoff: [DEVELOPER_HANDOFF.md](./DEVELOPER_HANDOFF.md)

## Getting Started

1. Copy the environment template and fill in local credentials (never commit `.env.local`):
   ```bash
   cp .env.example .env.local
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the development server:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Start local Next.js development server
- `npm run typecheck` — Generate Next.js route types and run TypeScript checks (`next typegen && tsc --noEmit`)
- `npm run lint` — Run ESLint across the repository
- `npm test` — Run unit and route tests with Vitest
- `npm run build` — Create a production build

## PWA and offline behavior

The app can be installed from a supported browser when served over HTTPS (or localhost). If a page navigation fails offline, the service worker shows a static connection notice; it does not cache the app workflow, farmer data, or media, and crop consultation is unavailable until the connection returns.

## Directory Structure

- `src/app/` — Next.js App Router pages, layouts, and styles
- `src/app/api/` — Server-only route handlers (credentials remain server-side)
- `src/components/` — Client and UI components (created as UI slices are added)
- `src/lib/server/` — Server-only utilities, research adapters, and model boundaries
- `src/types/` — Shared TypeScript contracts between client and server

## Current feature map

- Location-confirmed research: weather, nearby reports, agriculture contacts, and a current Tavily administrative-area soil search (unverified references). A Nepal-specific NARC/NSSRC coordinate soil map is a promising next source, pending clarity on its usage terms, data version, and accuracy limits. Water-quality/irrigation context is not currently integrated.
- Live crop inspection: consented voice and sampled camera stream, guided evidence capture, same-session voice Q&A after camera release, and reviewable evidence/transcript ledger.
- Final crop triage: a bounded server-side multimodal request accepts only locally quality-passing crop frames and returns a runtime-validated four-state result; no confirmed crop means no crop-specific result, and model/provider failures show an explicit retry state. Local contract tests use mocked model responses; live credential smoke testing and agriculture-adviser review remain.
- Product-label help: a separate Live tool path for reading a photographed package label, searching supporting Tavily references, and calculating a same-unit mix amount only from legible label directions and the farmer's stated water volume. This path skips crop triage and PDF generation. Research-assisted verification of reported JTA/doctor rates remains unfinished.
- Product and soil search results are not verified agronomic advice. A research source review must support product/use/rate before the app can present a farmer-reported rate as confirmed; a Tavily snippet alone is not enough.

See the developer handoff for what is merged, what is only in the current local worktree, known gaps, and the next acceptance checks.

**X factor:** Kheti Lens is a guided, voice-first evidence-to-adviser conversation: the farmer shows the crop, hears where to point the camera, then can show a product packet and hear its directions in the same voice experience. The app organizes what the farmer showed, said, and what local sources actually support. It is not positioned as a generic photo-diagnosis bot.
