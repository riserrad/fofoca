[English](./README.md) | **Português (Brasil)**

# Fofoca

**Fofoca** é um aplicativo desktop multi-terminal cross-platform projetado para executar e orquestrar múltiplas instâncias de harnesses de IA em CLI (Antigravity CLI, Claude Code, Copilot CLI e outros) lado a lado.

> **Status**: Pré-lançamento (`v0.1` em andamento) — alterne entre Abas Verticais persistentes e um Canvas interativo de nós com cards de terminal vivos, conexões unidirecionais/bidirecionais entre agentes, MCP Broker local embutido com wake-up de TUIs ociosos, launchers de primeira classe para Antigravity (`agy`) e Claude Code (`claude`), isolamento por Git worktree, suporte a WSL e interface bilíngue (`en-US` / `pt-BR`).

---

## Roadmap e Ideias

O Fofoca conduz a descoberta e a priorização de funcionalidades abertamente no [**GitHub Discussions**](https://github.com/riserrad/fofoca/discussions), em vez de manter uma lista estática dentro do repositório.

- **Foco Atual (Release `v0.1`)**: Instaladores empacotados e notificações de atualização multiplataforma (Windows, macOS, Linux), observabilidade e robustez de PTY/Canvas e do MCP Broker local, além de novos adapters de harnesses de CLI (como Codex CLI).
- **Explorando a Seguir (`Pós-v0.1`)**: Fluxos `Shell ↔ Agent` no Canvas, controles em massa de contexto e ciclo de vida, topologias/workspaces multi-projeto e cobertura adicional de harnesses (como GitHub Copilot CLI).
- **Princípios Local-First**: O Fofoca orquestra ferramentas de CLI já instaladas na sua máquina — não pretende substituir sua IDE/editor de código, atuar como wrapper proprietário de LLM nem depender de serviços em nuvem.

Acompanhe ou participe do roadmap:

- [**Product Roadmap & Triage Radar (Fixado)**](https://github.com/riserrad/fofoca/discussions/95) — panorama curado de prioridades, atualizado a cada ciclo de triagem.
- [**Aprovadas para o Ciclo Atual (`triage:approved`)**](https://github.com/riserrad/fofoca/discussions/categories/ideas?discussions_q=category%3AIdeas+label%3Atriage%3Aapproved+is%3Aopen) · [**Backlog Futuro (`triage:deferred`)**](https://github.com/riserrad/fofoca/discussions/categories/ideas?discussions_q=category%3AIdeas+label%3Atriage%3Adeferred+is%3Aopen)
- [**Propor ou Votar em Ideias**](https://github.com/riserrad/fofoca/discussions/categories/ideas)

---

## Funcionalidades Principais

- **Abas Verticais Persistentes**: Execute múltiplas instâncias do Antigravity CLI (`agy`), Claude Code CLI (`claude`) e terminais nativos/WSL lado a lado; alterne entre abas sem perder o estado da TUI nem o histórico.
- **Canvas Interativo (`@xyflow/react`)**: Adicione instâncias existentes (pelo seletor ou arrastando da barra lateral) ou crie novas direto no Canvas, redimensione/recolha cards com terminais totalmente interativos e conecte instâncias com fios unidirecionais (`A → B`) ou bidirecionais (`A ↔ B`).
- **Launcher Dedicado para Antigravity**: Detecta automaticamente o binário `agy` e os modelos via `agy models`, expõe `--mode`, `--effort`, `--prompt-interactive`, `--add-dir`, `--continue`, `--sandbox`, `--dangerously-skip-permissions` e exibe um preview do comando em tempo real.
- **Launcher de Primeira Classe para Claude Code**: Detecta automaticamente o binário `claude` (nativo ou WSL), expõe `--model`, `--permission-mode`, `--effort`, `--add-dir`, `--continue`, `--dangerously-skip-permissions`, prompt inicial e integra cada sessão automaticamente ao MCP Broker local via `--mcp-config` e `--allowedTools` efêmeros sem alterar a configuração global.
- **Isolamento por Git Worktree**: no launcher, ative "Isolar em Git Worktree" para dar a cada agente sua própria branch e pasta (`<repo>-worktrees/<slug>`), de modo que agentes concorrentes nunca dividam a árvore de trabalho nem o `.git/index.lock`. O nó aparece imediatamente enquanto o worktree é preparado (progresso, cancelar, tentar de novo), avisa quando outra sessão já usa o mesmo repositório e mostra a branch ativa nas abas e cards.
- **MCP Broker Local e Wake-up de TUIs**: Agentes conectados por arestas no Canvas (`agy` e `claude`) descobrem pares e trocam mensagens localmente (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) com wake-up automático de TUIs ociosos.
- **Cross-Platform & WSL**: Usa ConPTY no Windows, PTY POSIX no macOS/Linux (com resolução de `PATH` de login shell) e detecção de distros WSL via `wsl.exe` no Windows.
- **Terminal de Alta Fidelidade**: Baseado em `@xterm/xterm` (TrueColor, Unicode 11, links clicáveis, busca interna, WebGL com fallback automático para canvas) e batching de saída IPC.
- **Interface Bilíngue**: Alterne entre inglês (`en-US`, padrão) e português (`pt-BR`) diretamente na barra de status.
- **Notificações de Atualização**: Ao iniciar, no máximo uma vez a cada 24 horas, o Fofoca consulta o GitHub em busca de uma release estável mais nova e mostra um banner dispensável com link para a página da Release. Ele apenas notifica: nada é baixado nem instalado; você instala a nova versão por conta própria. Desative em **Configurações** (engrenagem na barra de status), onde o botão manual **Verificar atualizações** está sempre disponível.

### Isolamento por Git Worktree: o que o Fofoca faz e não faz

- **"Pronto" = um terminal aberto no novo worktree.** O Fofoca só executa `git worktree add` (preparar um worktree em um monorepo grande pode levar minutos). Ele **não** instala dependências, copia arquivos `.env` nem executa hooks de setup: o Fofoca não conhece a stack do seu repositório, então rode o install no novo terminal ou peça ao agente.
- Fechar uma aba ou card nunca apaga nada. A sessão que criou um worktree pode oferecer removê-lo (nunca com `--force`; um worktree sujo permanece intacto). Branches nunca são apagadas.
- Peers no Canvas só veem o trabalho **commitado** da branch uns dos outros: faça commit antes de pedir review. O Fofoca nunca executa `git fetch` por você.
- Detalhes e justificativas: [ADR 0003](./docs/pt-BR/adr/0003-git-worktree-isolation.md).

### Verificação de atualização: o que é enviado

- **Esta é a única requisição de rede que o próprio Fofoca faz.** O MCP Broker escuta apenas em `127.0.0.1`; as CLIs que você executa (`agy`, `claude`, ...) fazem suas próprias requisições.
- **A requisição**: um único `GET https://api.github.com/repos/riserrad/fofoca/releases/latest` não autenticado, com os headers `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28` e `User-Agent: Fofoca-update-check`, e timeout de 5 segundos.
- **O que não é enviado**: a versão do app, qualquer identificador, conta ou dado de uso. A comparação de versões acontece na sua máquina. O GitHub vê o que qualquer requisição HTTP expõe: seu endereço IP e os headers padrão da requisição.
- **Quando**: ao iniciar (depois que a janela aparece), no máximo uma vez a cada 24 horas, e sempre que você clica em **Verificar atualizações** em Configurações. Verificações automáticas falham em silêncio (offline, rate limit, erros); verificações manuais mostram o resultado.
- **Opt-out**: desmarque **Verificar atualizações automaticamente** em Configurações. A escolha, o horário da última verificação e a versão dispensada ficam salvos localmente em `fofoca-settings.json`, na pasta de dados do usuário do app. Dispensar o banner o esconde até que uma versão mais nova seja lançada.

---

## Pré-requisitos

- **Node.js LTS** (`>= 20.0.0`)
- **Windows**: Visual Studio 2022 Build Tools com o workload **Desenvolvimento para desktop com C++** e **bibliotecas com mitigação de Spectre** (necessário para compilar o `node-pty` para o ABI do Electron).
- **macOS**: Xcode Command Line Tools (`xcode-select --install`).
- **Linux**: `python3`, `make`, `g++` (para `node-pty`).
- **Harnesses de IA em CLI (opcional)**: Instale o **Antigravity CLI** (`agy`) e/ou o **Claude Code CLI** (`claude`) localmente ou em uma distro WSL no Windows para detecção automática e integração com o MCP Broker.

---

## Primeiros Passos

```bash
npm install
npm run rebuild-pty
npm run dev
```

> **Nota para Windows PowerShell**: Se a política de execução do PowerShell bloquear `npm.ps1`, execute com `npm.cmd` e `npx.cmd` (por exemplo, `npm.cmd run dev`).
>
> **Nota para macOS / Node 24+ e `ignore-scripts`**: `npm run rebuild-pty` e `npm run dev` executam automaticamente `npm run ensure-runtime` para verificar/baixar o binário do Electron (mesmo quando o `.npmrc` define `ignore-scripts=true` ou uma instalação anterior não extraiu o `electron`) e ajustar as permissões do `spawn-helper` do `node-pty` no macOS.

### Comandos de Verificação

```bash
npm run lint        # Verificação de lint e formatação com Biome
npm run typecheck   # Verificação TypeScript (Main, Preload, Renderer)
npm run test        # Testes unitários com Vitest
npm run build       # Build de produção via electron-vite
npm run check       # Gate completo (lint + typecheck + test + build)
```

---

## Atalhos de Teclado

| Atalho (`Win/Linux` · `macOS`)       | Ação                             |
| :----------------------------------- | :------------------------------- |
| `Ctrl+N` · `Cmd+N`                   | Abrir launcher de Nova Instância |
| `Ctrl+1..9` · `Cmd+1..9`             | Alternar para a aba 1–9          |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`        | Navegar entre abas               |
| `Ctrl+W` · `Cmd+W`                   | Fechar aba ativa                 |
| `Ctrl+Shift+F` · `Cmd+Shift+F`       | Abrir/fechar busca no terminal   |
| `Ctrl+Shift+C` / `V` · `Cmd+C` / `V` | Copiar / Colar no terminal       |
| `Shift+Enter`                        | Nova linha no prompt do harness  |

---

## Documentação

- [Visão Geral da Arquitetura](./docs/pt-BR/architecture.md)
- [Guia de Desenvolvimento Agêntico](./docs/pt-BR/agentic-development.md) & [AGENTS.md](./AGENTS.md)
- [ADRs (Registros de Decisão Arquitetural)](./docs/pt-BR/adr/0001-electron-node-pty-stack.md) · [Canvas e MCP](./docs/pt-BR/adr/0002-canvas-and-mcp-communication.md) · [Isolamento por Git worktree](./docs/pt-BR/adr/0003-git-worktree-isolation.md)
- [Guia de Contribuição](./CONTRIBUTING.pt-BR.md) · [Política de Segurança](./SECURITY.md) · [Código de Conduta](./CODE_OF_CONDUCT.md)

## Licença

[MIT](./LICENSE) © 2026 Ricardo Serradas
