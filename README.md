# Evaluator BRI V2

Desktop-first AI chatbot for bank supervisors to evaluate weekly roleplay videos against active script guides, SLA thresholds, and checklists, with ready-to-copy WhatsApp summaries.

## Local development

```bash
npm install
npm run dev
```

## Checks

Run separately (PowerShell does not support `&&`):

```bash
npx tsc --noEmit
npm run build
```

## Deployment (Vercel)

This is a Vite SPA: `npm run build` outputs to `dist/`, and `vercel.json` rewrites all routes to `/index.html`.

No server Gemini key is required for browser-side evaluation. Each user enters their own Gemini API key in **Pengaturan** (`ScriptsAndSettingsModal`); it is stored locally in the browser and passed per request. Never hardcode keys.

## Folder overview

- `src/components/` — UI components (`Sidebar`, `EvaluationCard`, `ScriptsAndSettingsModal`, `GeminiCheckModal`, `RichTextWithTimestamps`)
- `src/services/geminiClient.ts` — browser-side Gemini client (uses the per-user key; single-pass evaluation per video)
- `src/App.tsx` — main chat workspace, composer, session state, local persistence
- `src/data/seedData.ts`, `src/utils/formatters.ts`, `src/types.ts` — seed data, formatting helpers, shared types
- `server.ts` — local Express dev API (not required for the Vercel browser-side flow)
- `docs/` — architecture, coding rules, engineering notes, and roadmap
- `design/` — reference HTML prototypes (not part of the build)
