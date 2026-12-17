<div align="center">

[English](./README.md) · **Português (Brasil)**

# Fofoca

**Extraia o máximo de cada CLI de IA colocando diferentes harnesses para trabalhar - e conversar - lado a lado.**

Orquestrador desktop multi-terminal local-first para Antigravity CLI, Claude Code e shells nativos/WSL.

[![CI](https://github.com/riserrad/fofoca/actions/workflows/ci.yml/badge.svg)](https://github.com/riserrad/fofoca/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL-informational)](#pré-requisitos)
[![Status](https://img.shields.io/badge/status-v0.1%20pre--release-orange)](https://github.com/riserrad/fofoca/discussions/95)

[Por que o Fofoca?](#por-que-o-fofoca) · [Destaques](#destaques) · [Primeiros Passos](#primeiros-passos) · [Arquitetura](./docs/pt-BR/architecture.md) · [Roadmap](https://github.com/riserrad/fofoca/discussions/95) · [Contribuindo](./CONTRIBUTING.pt-BR.md)

</div>

<!-- Descomente assim que docs/assets/fofoca-demo.gif for gravado:
<p align="center">
  <img src="./docs/assets/fofoca-demo.gif" alt="Fofoca Demo - Abas, Isolamento por Git Worktree e Conexão de Agentes no Canvas" width="900" />
</p>
-->

---

## Por que o Fofoca?

**Fofoca** (em inglês, _gossip_) é passar informação de boca em boca. No app, seus agentes de IA fazem o mesmo: repassam contexto entre terminais por conta própria, sem você precisar copiar e colar de um lado para o outro.

No desenvolvimento agêntico, **o harness faz toda a diferença**. Diferentes harnesses de CLI têm potenciais distintos - arquitetura, refatoração profunda, verificação ou automação em shell - mas executá-los em paralelo normalmente gera abas TUI perdidas e colisões de `.git/index.lock`. O Fofoca permite combinar diferentes harnesses e extrair o máximo potencial de cada um.

```mermaid
flowchart LR
    subgraph WT1["Git Worktree: feat/plan"]
        A["Claude Code"]
    end
    subgraph WT2["Git Worktree: feat/impl"]
        B["Antigravity CLI"]
    end
    M["MCP Broker Local (127.0.0.1)"]

    A <-->|"1. Conexão Visual no Canvas"| B
    A <-->|"2. MCP (fofoca_*)"| M
    B <-->|"2. MCP (fofoca_*)"| M
```

---

## Destaques

- **Abas e Canvas Infinito, Zero Perda de Estado** - Alterne entre Abas Verticais persistentes e um Canvas espacial de cards de terminal vivos e redimensionáveis sem reiniciar TUIs em execução nem perder o histórico.
- **Conexão Visual entre Agentes e Auto-Wake** - Desenhe conexões unidirecionais (`A → B`) ou bidirecionais (`A ↔ B`) no Canvas para que os harnesses conectados descubram pares e troquem mensagens MCP localmente, acordando agentes ociosos quando uma mensagem chega.
- **Isolamento por Git Worktree com Um Clique** - Inicie cada agente em sua própria branch e pasta de worktree direto pelo launcher para que sessões paralelas nunca disputem arquivos ou o `.git/index.lock` ([ADR 0003](./docs/pt-BR/adr/0003-git-worktree-isolation.md)).
- **Launchers de Primeira Classe para CLIs** - Launchers dedicados para **Antigravity CLI** (`agy`) e **Claude Code** (`claude`), além de shells nativos/WSL; o Claude recebe `--mcp-config` efêmero por sessão e o `agy` usa um plugin gerenciado pelo Fofoca, sem editar seus próprios arquivos de configuração das CLIs.
- **Multiplataforma, WSL e Bilíngue** - ConPTY nativo e integração com distros `wsl.exe` no Windows, PTY POSIX no macOS e Linux, com troca instantânea de idioma (`en-US` / `pt-BR`) na barra de status.

---

## Primeiros Passos

> Instaladores pré-compilados para Windows, macOS e Linux estão previstos para a release [`v0.1`](https://github.com/riserrad/fofoca/discussions/95). Para executar a partir do código-fonte (requer **Node.js ≥ 20** e ferramentas de build C++ - veja [Pré-requisitos](#pré-requisitos)):

```bash
git clone https://github.com/riserrad/fofoca.git
cd fofoca
npm install
npm run rebuild-pty
npm run dev
```

### Pré-requisitos

- **Node.js LTS** (`>= 20.0.0`)
- **Ferramentas nativas de compilação C++** (para compilar o `node-pty` para o Electron):
  - **Windows**: Visual Studio 2022 Build Tools (_Desenvolvimento para desktop com C++_ + _bibliotecas com mitigação de Spectre_)
  - **macOS**: Xcode Command Line Tools (`xcode-select --install`)
  - **Linux**: `python3`, `make`, `g++`
- **Harnesses de IA em CLI (opcional)**: Instale o **Antigravity CLI** (`agy`) e/ou o **Claude Code** (`claude`) nativamente ou em uma distro WSL para detecção automática e integração via MCP no Canvas.

<details>
<summary><strong>Notas de build por plataforma e comandos de verificação</strong></summary>

<br />

- **Windows PowerShell**: Se a política de execução bloquear `npm.ps1`, utilize `npm.cmd` e `npx.cmd` (ex.: `npm.cmd run dev`).
- **macOS / Node 24+ e `ignore-scripts`**: `npm run rebuild-pty` e `npm run dev` executam automaticamente `npm run ensure-runtime` para verificar/baixar o binário do Electron e ajustar as permissões do `spawn-helper` do `node-pty` no macOS.

```bash
npm run lint        # Verificação de lint e formatação com Biome
npm run typecheck   # Verificação TypeScript (Main, Preload, Renderer)
npm run test        # Testes unitários com Vitest
npm run build       # Build de produção via electron-vite
npm run check       # Gate completo (lint + typecheck + test + build)
```

</details>

<details>
<summary><strong>Atalhos de Teclado</strong></summary>

<br />

| Atalho (`Win/Linux` · `macOS`)       | Ação                             |
| :----------------------------------- | :------------------------------- |
| `Ctrl+N` · `Cmd+N`                   | Abrir launcher de Nova Instância |
| `Ctrl+1..9` · `Cmd+1..9`             | Alternar para a aba 1-9          |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`        | Navegar entre abas               |
| `Ctrl+W` · `Cmd+W`                   | Fechar aba ativa                 |
| `Ctrl+Shift+F` · `Cmd+Shift+F`       | Abrir/fechar busca no terminal   |
| `Ctrl+Shift+C` / `V` · `Cmd+C` / `V` | Copiar / Colar no terminal       |
| `Shift+Enter`                        | Nova linha no prompt do harness  |

</details>

---

## Local-First e Privacidade

- **Use suas próprias CLIs** - O Fofoca não substitui sua IDE, não é um wrapper proprietário de LLM nem um serviço em nuvem. Ele orquestra as ferramentas de CLI já instaladas na sua máquina sem contas de usuário nem backends hospedados.
- **Git não destrutivo por design** - O isolamento por worktree executa apenas `git worktree add`: não instala dependências nem copia arquivos `.env`, nunca apaga branches e nunca remove worktrees sujos à força. Fechar uma aba ou card nunca exclui arquivos, e os pares no Canvas veem apenas trabalho commitado - faça commit antes de pedir review ([ADR 0003](./docs/pt-BR/adr/0003-git-worktree-isolation.md)).
- **Transparência total de rede** - O MCP Broker escuta exclusivamente em `127.0.0.1` (as CLIs que você inicia, como `agy` ou `claude`, fazem suas próprias requisições de rede). A **única** requisição externa feita pelo próprio Fofoca é uma verificação opt-out de novas versões no GitHub Releases (apenas notificação, no máximo uma vez a cada 24h ao iniciar), sem enviar versão do app, identificadores ou dados de uso - o GitHub vê apenas seu IP como em qualquer requisição HTTP padrão. Desative quando quiser em **Configurações** ([detalhes](./docs/pt-BR/architecture.md#subsistemas-principais)).

---

## Roadmap e Documentação

A descoberta e a triagem de funcionalidades acontecem abertamente no [**GitHub Discussions**](https://github.com/riserrad/fofoca/discussions):

- **Roadmap e Ideias**: [Product Roadmap & Triage Radar (`v0.1` e além)](https://github.com/riserrad/fofoca/discussions/95) · [Propor ou Votar em Ideias](https://github.com/riserrad/fofoca/discussions/categories/ideas)
- **Arquitetura e ADRs**: [Visão Geral da Arquitetura](./docs/pt-BR/architecture.md) · [ADR 0001 (Stack)](./docs/pt-BR/adr/0001-electron-node-pty-stack.md) · [ADR 0002 (Canvas e MCP)](./docs/pt-BR/adr/0002-canvas-and-mcp-communication.md) · [ADR 0003 (Git Worktrees)](./docs/pt-BR/adr/0003-git-worktree-isolation.md)
- **Contribuição e Governança**: [Guia de Contribuição](./CONTRIBUTING.pt-BR.md) · [Desenvolvimento Agêntico](./docs/pt-BR/agentic-development.md) · [AGENTS.md](./AGENTS.md) · [Política de Segurança](./SECURITY.md) · [Código de Conduta](./CODE_OF_CONDUCT.md)

## Licença

[MIT](./LICENSE) © 2026 Ricardo Serradas
