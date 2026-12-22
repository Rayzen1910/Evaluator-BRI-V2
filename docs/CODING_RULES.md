# CODING_RULES.md

## Conventions
- Components: PascalCase (`EvaluationCard.tsx`), hooks/utils: camelCase (`formatters.ts`).
- Keep UI components strictly presentational; move API/upload/model-rotation logic into `src/services/`.
- Always use strict TypeScript interfaces from `src/types.ts` (avoid `any`).

## Anti-Patterns
- Do not split script upload back into per-role cards.
- Do not expose raw technical error messages or model IDs to end users.
- Do not bundle unrelated refactors into one commit.
- Do not rely on `server.ts` inline base64 for large MP4 uploads in production.

## Context Isolation & Atomic Commits
- Execute one roadmap step per fresh AI coding session.
- Use Conventional Commits: `feat(settings): ...`, `fix(upload): ...`, `refactor(types): ...`, `chore(deploy): ...`.
- Always verify `npx tsc --noEmit` and `npm run build` separately before committing.
