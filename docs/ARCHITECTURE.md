# ARCHITECTURE.md

## High-Level Data Flow
1. User drops script/guide files (`.pdf`, `.docx`, `.txt`, `.md`) into the unified dropzone in `ScriptsAndSettingsModal`.
2. Text is extracted (client-side for `.txt`/`.md`/`.docx` or via `/api/scripts/extract` for `.pdf`) and stored in browser storage.
3. User attaches a roleplay video/audio in the chat composer (`App.tsx`), optionally enables `Mode Cepat (Hanya Suara & Skrip)`, and sends.
4. Evaluation uses **Single-Pass Audit**: sends 1 multimodal Gemini request with active scripts + media + strict structured schema.
   - Target upgrade: upload media > 4 MB directly to Gemini File API (resumable upload) to bypass Vercel 4.5 MB limit and 25 MB memory cap.
5. Response renders as an `EvaluationCard` inside the chat thread with accordions (`Identitas`, `Transkrip`, `Checklist`, `Visual & Gestur`, `Penjelasan Lengkap`), KPI strip, `Salin Format WA`, and `Cek di Gemini` 3-step modal.
6. Follow-up Q&A calls `/api/followup` (or direct Gemini call) scoped to the active `EvaluationSession`.

## Module Map
- `src/types.ts`: Domain types (`RoleOption`, `EvaluationSession`, `ScriptFile`, `AppSettings`, `HealthStatus`)
- `src/App.tsx`: Layout shell, chat thread, sticky composer, session/script/settings orchestration
- `src/components/Sidebar.tsx`: `+ Evaluasi Baru`, `Skrip Aktif`, `Pengaturan`, grouped `Riwayat`
- `src/components/EvaluationCard.tsx`: Structured evaluation card, SLA KPI pills, accordions, WA copy
- `src/components/ScriptsAndSettingsModal.tsx`: 2-tab modal (`Skrip Aktif` unified dropzone + `Pengaturan` key, Auto notice, Mode Cepat, Wake Lock)
- `src/components/GeminiCheckModal.tsx`: 3-step copy-and-open fallback to `https://gemini.google.com/app`
- `src/components/RichTextWithTimestamps.tsx`: Renders prose with clickable/highlighted `[MM:SS]` timestamps
- `src/utils/formatters.ts`: Timestamp parsing, WA summary generator
- `src/services/` (planned): `geminiClient.ts` (direct File API upload + auto model rotation), `storage.ts` (IndexedDB/localStorage wrapper)
- `server.ts`: Local Express dev server (keep lightweight for local fallback & `/api/scripts/extract`)
