# ENGINEERING.md

## Existing API Contracts (`server.ts`)
- `GET /api/health` -> `{ ok, configured, model }`
- `POST /api/scripts/extract` (`multipart/form-data`, field `file`, max 12 MB) -> `{ name, text, size }`
- `POST /api/evaluate` (`multipart/form-data`, field `media` max 25 MB + form fields: `role`, `audioOnly`, `scripts`, `note`) -> `EvaluationResult`
- `POST /api/followup` (`application/json`: `{ session, scripts, question }`) -> `{ answer }`

## Storage Schema (Current: `localStorage`)
- `bri_roleplay_sessions_v3`: `EvaluationSession[]`
- `bri_roleplay_scripts_v3`: `ScriptFile[]`
- `bri_roleplay_settings_v3`: `AppSettings` (planned additions: `geminiApiKey?: string`, `keepScreenAwake?: boolean`)

## Security & Limits
- Never commit `.env` or real `GEMINI_API_KEY`.
- Add `vercel.json` SPA rewrite before Vercel deployment.
- Keep `audioOnlyFastMode` optional (default `false`); never run aggressive noise suppression that degrades spoken digits.
- Target per-video timeout cap: hard upload/poll watchdogs so failed videos never hang the UI.
- Role taxonomy update: replace `"Mantri"` with `"Universal Banker"` in `RoleOption` if matching BRI roleplay scope (`"Otomatis" | "Teller" | "CS" | "Universal Banker" | "Satpam"`).
- Note on current upload limit: `server.ts` uses `multer.memoryStorage()` + inline base64 capped at 25 MB; replace with direct Gemini File API resumable upload for larger MP4 files and Vercel compatibility.
