# KrishiDrishti AI

Location-aware, voice-first Nepali-English crop triage and referral assistant built for **U-TEC Hackathon Gamma**.

- Judge-facing overview: [docs/ROUND_2_SUBMISSION.md](./docs/ROUND_2_SUBMISSION.md)
- Detailed product and safety proposal: [docs/PROJECT_PROPOSAL.md](./docs/PROJECT_PROPOSAL.md)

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
