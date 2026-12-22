# ROADMAP.md (Atomic Execution Plan)

1. `feat(settings):` Add per-user Gemini API key input (`Kunci Gemini`) and `Jaga Layar Tetap Menyala` toggle (Wake Lock) in `src/types.ts` and `src/components/ScriptsAndSettingsModal.tsx`.

2. `refactor(types):` Align `RoleOption` to `Otomatis | Teller | CS | Universal Banker | Satpam` in `src/types.ts`, `src/data/seedData.ts`, and `src/App.tsx`.

3. `feat(gemini):` Add `src/services/geminiClient.ts` with automatic `503`/`429` model rotation (`gemini-helium -> gemini-4-hydrogen -> gemini-3.8-flash -> gemini-3.6-flash`) and client-side key support.

4. `feat(upload):` Replace inline 25 MB base64 media upload with direct Gemini File API resumable upload + hard timeouts in `src/services/geminiClient.ts` and `src/App.tsx`.

5. `chore(deploy):` Add `vercel.json` (SPA rewrites) and `README.md` with local run steps.

6. `feat(storage):` Optional upgrade of `bri_roleplay_sessions_v3` & `bri_roleplay_scripts_v3` from `localStorage` to IndexedDB when history grows large.
