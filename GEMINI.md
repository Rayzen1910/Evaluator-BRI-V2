# Evaluator BRI V2 - Project Rules

## Project Overview
Desktop-first AI chatbot web app ("Evaluator Roleplay BRI") for bank supervisors to evaluate weekly roleplay videos (Satpam/GM, Teller, CS, Universal Banker) against active script guides, SLA thresholds, checklists, and ready-to-copy WhatsApp summaries.

## Tech Stack & Environment
- Frontend: React 19, TypeScript 7, Vite 8, Tailwind CSS v4, Lucide React
- Backend (local dev): Express (`server.ts`), Multer, Mammoth (`.docx`), `@google/genai`
- Package manager: Bun (`bun.lock`) / npm compatible
- Deployment target: Vercel (SPA + serverless endpoints or direct client Gemini calls)

## Directory Structure
- `src/App.tsx`: Main chat workspace, composer, session state, local persistence
- `src/components/`: UI components (`Sidebar`, `EvaluationCard`, `ScriptsAndSettingsModal`, `GeminiCheckModal`, `RichTextWithTimestamps`)
- `src/data/seedData.ts`: Initial seed sessions, scripts, default settings
- `src/utils/formatters.ts`: Formatting helpers (WA copy, timestamps, SLA)
- `src/types.ts`: Shared TypeScript contracts
- `server.ts`: Express API (`/api/health`, `/api/scripts/extract`, `/api/evaluate`, `/api/followup`)
- `design/`: Reference HTML prototypes from Stitch

## UI & Copy Standards
- Desktop-first light mode: bg `#F6F8FB`, surface `#FFFFFF`, border `#E2E8F0`, primary BRI Blue `#00529C`, WA Green `#15803D`, Warning `#B45309`, Danger `#B91C1C`, text `#0F172A` / `#475569`.
- Typography: Plus Jakarta Sans for UI, monospace `tabular-nums` for `[MM:SS]` timestamps and SLA values.
- All user-facing UI text MUST be plain everyday Indonesian with zero technical jargon (no BYOK, LLM, fallback, HTTP codes, diarization, token, or model IDs in UI labels).
- Scripts tab uses a single unified drag-and-drop zone (do not split upload boxes by role).

## Engineering & Workflow Rules
- Single-pass evaluation by default (1 Gemini call per video) to conserve free-tier quota.
- Never hardcode API keys; support per-user Gemini API key stored locally in the browser and passed securely when needed.
- Always handle `503`/`429` with automatic model rotation (`gemini-helium`, `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.6-flash`).
- Read only the target files before editing; make small atomic changes (1-2 files per task).
- Verify both commands separately after edits (PowerShell does not support `&&`): `npx tsc --noEmit` and `npm run build`.
- Do not touch unrelated files, `design/`, or lockfiles unless explicitly requested.
