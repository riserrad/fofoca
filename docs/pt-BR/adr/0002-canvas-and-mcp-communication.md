[English](../../adr/0002-canvas-and-mcp-communication.md) | **Português (Brasil)**

# ADR 0002: Topologia em Canvas e Arquitetura de Comunicação MCP Inter-Harnesses

- **Status**: Implementado (`v0.1` · Phase 3 Core)
- **Data**: 2026-12-13

## Contexto

Na Fase 2, o usuário alterna entre Abas Verticais e um Canvas interativo conectando agentes com arestas visuais (`AgentEdge`). Na Fase 3, os harnesses de IA executando dentro desses terminais colaboram através de um MCP Broker local compartilhado.

## Decisões Arquiteturais

1. **Modelo de Estado Único (`src/shared/types.ts`)**:
   - Cada `TerminalSessionConfig` armazena `canvasRect` e `WorkspaceSnapshot` inclui `viewMode`, `edges: AgentEdge[]` e `mcpAutoWake`.
   - Alternar entre Abas Verticais e Canvas reutiliza exatamente os mesmos PTYs vivos sem reiniciar processos.
2. **Injeção Efêmera de MCP por Instância (`agy`)**:
   - Validado empiricamente no `agy.exe`: `--settings` não aceita `mcpServers`. O Fofoca provisiona um diretório temporário isolado (`os.tmpdir()/fofoca-mcp/<pid>-<runId>/<sessionId>/`) contendo `.agents/mcp_config.json` (servidor `"fofoca"`, `eager: true`) e um `settings.json` efêmero mesclando _read-only_ o `settings.json` do usuário (`~/.gemini/antigravity-cli/settings.json` e eventual `--settings` de `extraArgs`) com `permissions.allow += "mcp(fofoca/*)"` e `trustedWorkspaces += <ephemeralDir>`, injetados via `--add-dir` + `--settings`.
   - As configurações globais (`~/.gemini`) e o `cwd` permanecem intocados, e uma varredura no startup remove diretórios órfãos de PIDs mortos.
3. **Broker Streamable HTTP Local e Ponte Windows ↔ WSL2**:
   - `McpBroker` (`src/main/mcp/mcp-broker.ts`) escuta exclusivamente em `127.0.0.1:0` via `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`), com Bearer tokens de 256 bits por sessão (`crypto.timingSafeEqual`) e validação de `Host`/`Origin` contra DNS rebinding.
   - Em alvos WSL2, `WslBridgeProbe` testa `127.0.0.1:<porta>/health` (modo Mirrored) e faz fallback automático em modo NAT para `wsl-stdio-bridge.ts` via WSL interop (`ELECTRON_RUN_AS_NODE=1` + `WSLENV`) com `bridge-config.json` (`0600`, sem segredos em `argv`).
4. **Visibilidade Guiada pelo Canvas**:
   - As tools MCP (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) autorizam e filtram pares em tempo real com base em `edges[]`, utilizando um ring buffer em memória de 100 mensagens por sessão (limite de 64 KB por payload).
5. **Wake-up de TUIs Ociosos com Guardrails `OSC 9;4`**:
   - `AntigravityAdapter` define `AGY_CLI_OSC94=on` para o `PtyManager` detectar sequências `OSC 9;4` (`4`/`2`/`3` -> `needsInput = true`, `0` -> `needsInput = false`) e rastrear `userInputDirty` + cooldown de 3500 ms.
   - `WakeupCoordinator` agrupa rajadas (debounce de 700 ms) e injeta gatilho de 1 linha (`[Fofoca] New message(s) from <names>. Call fofoca_read_inbox to read.`) seguido de 50 ms e `\r`, com botão manual "Acordar" e toggle global na `StatusBar`.
