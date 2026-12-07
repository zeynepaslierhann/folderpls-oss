# FolderPls (open-source copy)

Google Drive labelling tool. No backend, no accounts: labels live in the browser (IndexedDB), files stay in the user's Drive (scope `drive.file` only). Read `README.md` and `ARCHITECTURE.md` first.

## Commands
- `npm run dev` — local server on :3000
- `npm test` — Vitest (all suites must pass)
- `npx tsc --noEmit` — type check
- `npm run lint` — ESLint (warnings only today, no errors)
- `npm run build` — production build

## Rules
- Never commit `.env*` (only `.env.example`), keys, tokens, personal names or e-mails. `.githooks/pre-commit` runs a secret scan; enable with `git config core.hooksPath .githooks`.
- Do not add a database, account system or server-side storage of user labels. The only API route is `/api/csp-report`.
- Do not widen the Drive scope beyond `drive.file`.
- `NEXT_PUBLIC_*` values are inlined at build time; changing them needs a rebuild.
- Some code comments are in Turkish; user-facing strings go through `lib/i18n/` (TR + EN).
