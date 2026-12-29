[English](./CONTRIBUTING.md) | **Português (Brasil)**

# Contribuindo com o Fofoca

Obrigado pelo interesse em contribuir com o **Fofoca**!

## Setup de Desenvolvimento

1. Faça um fork e clone o repositório.
2. Instale os pré-requisitos (veja [README.pt-BR.md](./README.pt-BR.md#pré-requisitos)).
3. Instale as dependências e recompile o `node-pty` nativo para o Electron:

   ```bash
   npm install
   npm run rebuild-pty
   ```
4. Inicie o aplicativo em modo de desenvolvimento:

   ```bash
   npm run dev
   ```

> No Windows PowerShell, use `npm.cmd` / `npx.cmd` caso a execução de scripts `.ps1` esteja bloqueada. Se o seu `.npmrc` definir `ignore-scripts=true`, `npm run rebuild-pty` e `npm run dev` executam automaticamente `npm run ensure-runtime` para baixar o binário do Electron e garantir as permissões do helper do `node-pty` no macOS.

Builds de desenvolvimento e preview (`npm run dev`, `npm run preview`) gravam os dados em uma pasta `fofoca-dev`, ao lado da pasta `fofoca` do app instalado (`%APPDATA%` no Windows), então os dois nunca compartilham o workspace.

## Publicando uma versão

> O job de assinatura e notarização do macOS exige os repository secrets `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID` e `APPLE_API_ISSUER`. Tags de pré-lançamento com `-` (ex.: `v0.1.1-rc.1`) marcam a release em rascunho como prerelease para que ela não vire `releases/latest` por engano.

1. Atualize `version` no `package.json` e no `package-lock.json` (`npm version <versão> --no-git-tag-version`).
2. Atualize `.github/release-notes.md`.
3. Faça o merge na `main` e envie a tag `v<versão>` correspondente (ou envie uma tag de RC de uma branch de release antes para validar a assinatura). O workflow Release gera o instalador `.exe` do Windows e o `.dmg` `arm64` assinado e notarizado do macOS, anexando ambos a uma release em **rascunho**.
4. Valide os dois rascunhos antes de publicar:
   - **Windows (`.exe`):** abre pelo Menu Iniciar com o ícone do Fofoca; terminais nativos, WSL, `claude` e `agy` respondem; agentes conectados trocam mensagens; uma segunda abertura foca a janela; o `npm run dev` roda junto com dados separados; reinstalar preserva o workspace; desinstalar remove o app e o plugin do `agy`, mas mantém `%APPDATA%\fofoca`.
   - **macOS (`.dmg`, Apple Silicon):** baixado pelo navegador e aberto pelo Finder, instala ao arrastar para Aplicativos e abre sem bloqueio do Gatekeeper; shell nativo, `claude` e `agy` abrem a partir do app iniciado pelo Finder; dois agentes conectados trocam mensagens; alternar Abas ↔ Canvas preserva os terminais ativos; o workspace é restaurado ao encerrar e reabrir; arrastar para o Lixo remove o app mantendo `~/Library/Application Support/fofoca` e `~/Library/Logs/Fofoca`.
5. Publique o rascunho.

## Ideias e Roadmap

Antes de iniciar o desenvolvimento de uma nova funcionalidade visível ao usuário, consulte o [**Milestone `v0.1`**](https://github.com/riserrad/fofoca/milestone/1) (ou o [**Portal do Roadmap**](https://github.com/riserrad/fofoca/discussions/95)) e abra propostas em [**GitHub Issues**](https://github.com/riserrad/fofoca/issues). As ideias passam por triagem com base no [`PRODUCT.md`](./PRODUCT.md) (`triage:approved`, `triage:deferred`, `triage:cut`, `triage:pending`) para evitar retrabalho em mudanças fora de escopo. Use o [**GitHub Discussions**](https://github.com/riserrad/fofoca/discussions) para anúncios e perguntas gerais.

## Fluxo de Pull Request

1. Crie uma branch focada a partir de `main` (ex.: `feat/claude-code-adapter`, `fix/wsl-cwd-escape`).
2. Escreva testes unitários para novos adapters, parsers, persistência ou utilitários.
3. Mantenha a paridade bilíngue:
   - Textos visíveis na interface devem existir tanto em `src/renderer/src/i18n/en-US.ts` quanto em `src/renderer/src/i18n/pt-BR.ts`.
   - Mudanças na documentação pública devem atualizar as versões em inglês (`*.md`) e em português (`*.pt-BR.md` / `docs/pt-BR/`).
4. Execute o gate completo de verificação antes de abrir o PR:

   ```bash
   npm run check
   ```

   Esse comando executa Biome (`lint`), TypeScript (`typecheck`), Vitest (`test`) e `electron-vite build` (`build`).

## Contribuições com Agentes de IA

Este repositório é estruturado para **Agentic Development**. Ao usar um agente de código (Antigravity, Claude Code, Copilot CLI, etc.), garanta que ele leia [`AGENTS.md`](./AGENTS.md) e as skills em `.agents/skills/`. Sempre revise cuidadosamente as alterações geradas por agentes antes de enviar um PR.
