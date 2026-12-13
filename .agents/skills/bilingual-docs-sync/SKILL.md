---

name: bilingual-docs-sync
description: Use this skill whenever modifying user-facing UI strings, README files, contributing guides, or architecture documentation so en-US and pt-BR stay synchronized.
---

# Bilingual Documentation & UI Sync

Fofoca uses **`en-US` as the default language** while maintaining complete **`pt-BR` parity** across both the desktop UI and repository documentation.

## UI Translation Files

- Canonical dictionary: `src/renderer/src/i18n/en-US.ts`
- Portuguese (Brazil) dictionary: `src/renderer/src/i18n/pt-BR.ts`
- Parity test: `src/renderer/src/i18n/i18n.test.ts`

Whenever adding or renaming a UI string:

1. Add the key to `enUS` in `en-US.ts`.
2. Add the matching key to `ptBR` in `pt-BR.ts` (TypeScript will fail `npm run typecheck` if any key is missing).
3. Use `const { t } = useT()` in React components — never hardcode user-visible prose.
4. Run `npm test` to verify key parity and placeholder interpolation.

## Documentation Pairs

Keep these paired files aligned when updating behavior, setup steps, or roadmap milestones:

- `README.md` ↔ `README.pt-BR.md`
- `CONTRIBUTING.md` ↔ `CONTRIBUTING.pt-BR.md`
- `docs/architecture.md` ↔ `docs/pt-BR/architecture.md`
- `docs/agentic-development.md` ↔ `docs/pt-BR/agentic-development.md`
- `docs/adr/*.md` ↔ `docs/pt-BR/adr/*.md`
