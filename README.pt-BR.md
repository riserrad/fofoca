<div align="center">

[English](./README.md) · **Português (Brasil)**

# Fofoca

**Extraia o máximo de cada CLI de IA deixando elas trabalharem - e conversarem - lado a lado.**

Orquestrador desktop multi-terminal local-first para Antigravity CLI, Claude Code e seus terminais habituais (incluindo WSL no Windows).

[![CI](https://github.com/riserrad/fofoca/actions/workflows/ci.yml/badge.svg)](https://github.com/riserrad/fofoca/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL-informational)](#pré-requisitos)
[![Status](https://img.shields.io/badge/status-v0.1%20pre--release-orange)](https://github.com/riserrad/fofoca/milestone/1)

[Por que o Fofoca?](#por-que-o-fofoca) · [Destaques](#destaques) · [Primeiros Passos](#primeiros-passos) · [Arquitetura](./docs/pt-BR/architecture.md) · [Roadmap](https://github.com/riserrad/fofoca/milestone/1) · [Contribuindo](./CONTRIBUTING.pt-BR.md)

</div>

<p align="center">
  <img src="./docs/assets/fofoca-demo.gif" alt="Fofoca Demo - Abas, Isolamento por Git Worktree e Conexão de Agentes no Canvas" width="900" />
</p>

---

## Por que o Fofoca?

**Fofoca** (em inglês, _gossip_) é passar informação de boca em boca. No app, seus agentes de IA fazem o mesmo: repassam contexto entre terminais por conta própria, sem você precisar copiar e colar de um lado para o outro.

Ao programar com agentes de IA, **o harness - a ferramenta de CLI construída em volta do modelo - faz toda a diferença**. Diferentes CLIs se destacam em diferentes tarefas - arquitetura, refatoração profunda, verificação ou fluxos de terminal - mas rodá-las em paralelo quase sempre vira uma bagunça de abas de terminal e agentes atropelando os arquivos e o estado do Git uns dos outros. O Fofoca permite combinar diferentes CLIs e tirar o melhor de cada uma.

```mermaid
flowchart LR
    subgraph WT1["Git Worktree: feat/plan"]
        A["Claude Code"]
    end
    subgraph WT2["Git Worktree: feat/impl"]
        B["Antigravity CLI"]
    end
    M["Central de mensagens do Fofoca (local)"]

    A <-->|"1. Você desenha uma conexão"| B
    A <-->|"2. Envia / lê mensagens"| M
    B <-->|"2. Envia / lê mensagens"| M
```

---

## Destaques

- **Abas e Canvas Infinito, nada reinicia** - Alterne entre abas verticais e um canvas com cards de terminal vivos e redimensionáveis sem reiniciar o que está rodando nem perder o histórico do terminal.
- **Conexão Visual entre Agentes e Auto-Wake** - Desenhe conexões de mão única (`A → B`) ou mão dupla (`A ↔ B`) no Canvas para que agentes conectados se enxerguem e troquem mensagens via MCP (o protocolo padrão que CLIs de IA usam para chamar ferramentas), acordando agentes ociosos quando uma mensagem chega.
- **Isolamento por Git Worktree com Um Clique** - Inicie cada agente em sua própria branch e Git worktree (uma cópia de trabalho separada do mesmo repositório) direto pelo launcher para que agentes em paralelo nunca sobrescrevam o trabalho uns dos outros ([notas de design](./docs/pt-BR/adr/0003-git-worktree-isolation.md)).
- **Papéis Acionáveis e Categorias Personalizadas** - Atribua papéis embutidos ou personalizados (com diretrizes e restrições) por sessão; o Fofoca injeta as instruções de forma efêmera sem editar seu repositório nem sua configuração global de CLI, e expõe os papéis dos pares no Canvas ([notas de design](./docs/pt-BR/adr/0004-actionable-roles.md)).
- **Launchers Integrados para CLIs** - Launchers dedicados para **Antigravity CLI** (`agy`) e **Claude Code** (`claude`), além de terminais comuns e WSL; o Fofoca conecta tudo automaticamente (uma configuração temporária para o Claude Code, um plugin próprio do Fofoca para o `agy`) sem nunca editar seus próprios arquivos de configuração das CLIs.
- **Windows, macOS, Linux e WSL** - Roda nativamente nos três sistemas, detecta suas distros WSL automaticamente e alterna a interface entre inglês e português (Brasil) na hora.

---

## Primeiros Passos

### Instalar no Windows

1. Baixe o `fofoca-<versão>-setup.exe` em [GitHub Releases](https://github.com/riserrad/fofoca/releases) e execute. Não é preciso ter Node.js nem ferramentas de build. A instalação vale só para o seu usuário e cria atalhos no Menu Iniciar e na Área de Trabalho.
2. O build **não é assinado**, então o Windows SmartScreen exibe um aviso: escolha **Mais informações → Executar assim mesmo**.

**Desinstalação:** feche o Fofoca antes, para que ele limpe o plugin dentro do WSL, e depois remova-o em **Configurações → Aplicativos → Aplicativos instalados**.

- Seu workspace, configurações e papéis personalizados permanecem em `%APPDATA%\fofoca`, e seus worktrees e branches do git não são tocados. Para apagar os dados do Fofoca, exclua essa pasta manualmente.
- Se o Fofoca travou ou foi encerrado à força, execute `rm -rf ~/.gemini/config/plugins/fofoca` em cada distro WSL onde você usou o `agy`.

### Instalar no macOS

Requer um Mac com Apple Silicon (M1 ou posterior) e macOS 13 Ventura ou superior. Macs com Intel não são compatíveis.

1. Baixe o `fofoca-<versão>-arm64.dmg` em [GitHub Releases](https://github.com/riserrad/fofoca/releases) e abra.
2. Arraste o **Fofoca** para **Aplicativos** e ejete a imagem de disco.
3. Abra o Fofoca pela pasta Aplicativos. Na primeira vez, o macOS pede que você confirme a abertura de um app baixado da internet: escolha **Abrir**.

**Desinstalação:** encerre o Fofoca e mova-o de **Aplicativos** para o Lixo.

- Seu workspace, configurações e papéis personalizados permanecem em `~/Library/Application Support/fofoca`, os logs em `~/Library/Logs/Fofoca`, e seus worktrees e branches do git não são tocados. Para apagar os dados do Fofoca, exclua essas duas pastas manualmente.
- Se o Fofoca travou ou foi encerrado à força e você usou o `agy`, execute `rm -rf ~/.gemini/config/plugins/fofoca`.

Um instalador para Linux ainda não está disponível: [execute a partir do código-fonte](#executar-a-partir-do-código-fonte).

### Executar a partir do código-fonte

Requer **Node.js ≥ 22.22.2** e ferramentas de build C++ (veja [Pré-requisitos](#pré-requisitos)):

```bash
git clone https://github.com/riserrad/fofoca.git
cd fofoca
npm install
npm run rebuild-pty # compila a biblioteca de terminal para o Electron
npm run dev
```

### Pré-requisitos

- **Node.js** (`^22.22.2 || ^24.15.0 || >=26.0.0`)
- **Ferramentas nativas de compilação C++** (para compilar o `node-pty`, a biblioteca de terminal, para o Electron):
  - **Windows**: Visual Studio 2022 Build Tools (_Desenvolvimento para desktop com C++_ + _bibliotecas com mitigação de Spectre_)
  - **macOS**: Xcode Command Line Tools (`xcode-select --install`)
  - **Linux**: `python3`, `make`, `g++`
- **CLIs de IA para código (opcional)**: Instale o **Antigravity CLI** (`agy`) e/ou o **Claude Code** (`claude`), no seu sistema ou dentro do WSL; o Fofoca detecta e conecta ambos automaticamente no Canvas.

<details>
<summary><strong>Solução de problemas e comandos para contribuidores</strong></summary>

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

| Atalho (`Win/Linux` · `macOS`)                                                                     | Ação                                          |
| :------------------------------------------------------------------------------------------------- | :-------------------------------------------- |
| `Ctrl+N` · `Cmd+N`                                                                                 | Abrir launcher de Nova Instância              |
| `Ctrl+1..9` · `Cmd+1..9`                                                                           | Alternar para a aba 1-9                       |
| `Ctrl+Tab` / `Ctrl+Shift+Tab`                                                                      | Navegar entre abas                            |
| `Ctrl+W` · `Cmd+W`                                                                                 | Fechar aba ativa (visão de Abas)              |
| `Ctrl+Shift+F` · `Cmd+Shift+F`                                                                     | Abrir/fechar busca no terminal                |
| `Ctrl+C` (com texto selecionado) / `Ctrl+Shift+C` (Win) · `Ctrl+Shift+C` (Linux) · `Cmd+C` (macOS) | Copiar no terminal                            |
| `Ctrl+V` / `Ctrl+Shift+V` (Win) · `Ctrl+Shift+V` (Linux) · `Cmd+V` (macOS)                         | Colar no terminal                             |
| `Shift+arrastar` · `Option+arrastar`                                                               | Selecionar texto quando a TUI captura o mouse |
| `Shift+Enter`                                                                                      | Nova linha no prompt do agente                |

</details>

---

## Local-First e Privacidade

- **Use suas próprias CLIs** - O Fofoca não substitui sua IDE, não é um wrapper proprietário de LLM nem um serviço em nuvem. Ele executa as ferramentas de CLI já instaladas na sua máquina sem contas de usuário nem backends hospedados.
- **Git não destrutivo por design** - O isolamento por worktree executa apenas `git worktree add`: não instala dependências nem copia arquivos `.env`, nunca apaga branches e nunca força a remoção de worktrees com alterações não commitadas. Fechar uma aba ou card nunca exclui arquivos, e agentes conectados só enxergam o trabalho já commitado uns dos outros - faça commit antes de pedir uma revisão ([notas de design](./docs/pt-BR/adr/0003-git-worktree-isolation.md)).
- **Transparência total de rede** - A central de mensagens do Fofoca aceita conexões apenas da sua própria máquina (`127.0.0.1`); as CLIs que você inicia, como `agy` ou `claude`, fazem suas próprias requisições de rede. A **única** requisição externa feita pelo próprio Fofoca é uma verificação de atualizações no GitHub Releases (no máximo uma vez a cada 24 horas ao iniciar; você pode desativar, e ela apenas notifica, nunca baixa nada). Nenhum dado de uso, identificador ou versão do app é enviado - o GitHub vê apenas seu IP como em qualquer requisição HTTP padrão. Desative quando quiser em **Configurações** ([detalhes](./docs/pt-BR/architecture.md#subsistemas-principais)).
- **Log de diagnóstico** - O Fofoca mantém um log local para ajudar a diagnosticar falhas de inicialização e de lançamento. Ele faz rotação entre 3 arquivos de 2 MB cada (entradas antigas são apagadas) e nunca é enviado a lugar nenhum. Valores sensíveis de ambiente, tokens MCP, caminhos conhecidos de workspaces e da home e formatos comuns de credenciais são mascarados. **Revise o log antes de anexá-lo a uma issue:** ele inclui nomes de papéis personalizados e textos de erro, que podem conter informações que o mascaramento não reconhece ([detalhes](./docs/pt-BR/architecture.md#subsistemas-principais)).

  | SO      | App instalado                      | A partir do código (`npm run dev`)     |
  | :------ | :--------------------------------- | :------------------------------------- |
  | Windows | `%APPDATA%\fofoca\logs\fofoca.log` | `%APPDATA%\fofoca-dev\logs\fofoca.log` |
  | macOS   | `~/Library/Logs/Fofoca/fofoca.log` | `~/Library/Logs/Electron/fofoca.log`   |
  | Linux   | `~/.config/fofoca/logs/fofoca.log` | `~/.config/fofoca-dev/logs/fofoca.log` |

---

## Roadmap e Documentação

Ideias de funcionalidades, bugs e o roadmap do produto são acompanhados no [**GitHub Issues**](https://github.com/riserrad/fofoca/issues) (labels `triage:*` + Milestones), enquanto anúncios e perguntas ficam no [**GitHub Discussions**](https://github.com/riserrad/fofoca/discussions):

- **Roadmap e Ideias**: [Milestone `v0.1`](https://github.com/riserrad/fofoca/milestone/1) · [Portal do Roadmap](https://github.com/riserrad/fofoca/discussions/95) · [Propor funcionalidade (Issue)](https://github.com/riserrad/fofoca/issues/new/choose)
- **Arquitetura e decisões de design (ADRs)**: [Visão Geral da Arquitetura](./docs/pt-BR/architecture.md) · [ADR 0001 (Stack)](./docs/pt-BR/adr/0001-electron-node-pty-stack.md) · [ADR 0002 (Canvas e MCP)](./docs/pt-BR/adr/0002-canvas-and-mcp-communication.md) · [ADR 0003 (Git Worktrees)](./docs/pt-BR/adr/0003-git-worktree-isolation.md) · [ADR 0004 (Papéis)](./docs/pt-BR/adr/0004-actionable-roles.md)
- **Contribuição e Governança**: [Guia de Contribuição](./CONTRIBUTING.pt-BR.md) · [Desenvolvendo o Fofoca com agentes de IA](./docs/pt-BR/agentic-development.md) · [AGENTS.md](./AGENTS.md) · [Política de Segurança](./SECURITY.md) · [Código de Conduta](./CODE_OF_CONDUCT.md)

## Inspirado por

O Fofoca é inspirado pelo [Clubhouse](https://github.com/Agent-Clubhouse/Clubhouse), um aplicativo desktop open source para orquestrar agentes de IA de programação. O Fofoca é um projeto independente, com código próprio. Obrigado aos mantenedores e contribuidores do Clubhouse pelas ideias compartilhadas abertamente.

## Licença

[MIT](./LICENSE) © 2026 Ricardo Serradas
