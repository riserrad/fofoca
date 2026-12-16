[English](../agentic-development.md) | **Português (Brasil)**

# Guia de Desenvolvimento Agêntico

O Fofoca foi estruturado para **Agentic Development multi-harness** — permitindo que humanos e agentes de código (Antigravity CLI, Claude Code, GitHub Copilot CLI, etc.) colaborem com segurança na mesma base de código.

## Estrutura

1. **Fonte Canônica Única (`AGENTS.md` + `PRODUCT.md`)**:
   - [`AGENTS.md`](../../AGENTS.md): mapa de arquitetura, invariantes inegociáveis (segurança Electron, ConPTY/WSL, preservação de estado do terminal, paridade bilíngue) e comandos de verificação.
   - [`PRODUCT.md`](../../PRODUCT.md): visão interna de produto, anti-goals, foco da `v0.1` e critérios de corte usados pelas skills de PM.
2. **Bridges Enxutas por Harness**:
   - [`CLAUDE.md`](../../CLAUDE.md) importa `@AGENTS.md` para o Claude Code.
   - [`.github/copilot-instructions.md`](../../.github/copilot-instructions.md) aponta o GitHub Copilot / Copilot CLI para `AGENTS.md`.
   - O Antigravity descobre nativamente `AGENTS.md` e `.agents/skills/`.
3. **Skills do Projeto (`.agents/skills/`)**:
   - `add-harness-adapter`: receita passo a passo para integrar um novo harness CLI de IA.
   - `verify-fofoca`: runbook de verificação determinística e checagem do `node-pty` nativo.
   - `bilingual-docs-sync`: garante que documentação (`en-US`/`pt-BR`) e chaves de i18n permaneçam sincronizadas.
   - `pm-brainstorm`: descoberta divergente de produto orientada a problemas, ancorada no `PRODUCT.md`, publicando ideias confirmadas em GitHub Discussions (`Ideas`).
   - `pm-triage`: triagem adversarial e priorização cética de features usando GitHub Discussions (`Ideas`) como fonte de verdade contra o `PRODUCT.md`, sincronizando labels `triage:*` e a Discussion fixada `Fofoca Product Roadmap & Triage Radar` após confirmação.
4. **Guardrails Determinísticos**:
   - `npm run check` executa Biome (`lint`), TypeScript (`typecheck`), Vitest (`test`, incluindo teste de paridade i18n) e `electron-vite build` (`build`).
   - `.github/workflows/ci.yml` aplica esse gate em matriz Ubuntu, macOS e Windows.
5. **Registros de Decisão Arquitetural (`docs/pt-BR/adr/`)**:
   - Documenta escolhas técnicas e restrições planejadas para as Fases 2 e 3 para que agentes não quebrem premissas futuras do Canvas ou do protocolo MCP.
