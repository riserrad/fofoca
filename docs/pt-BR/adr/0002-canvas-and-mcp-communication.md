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
2. **Plugin Global Gerenciado e Settings Efêmeros por Instância (`agy`)**:
   - Configs MCP de workspace no `agy` sofrem de condição de corrida no Turno 1 (conectados assincronamente após `resolve_agent_config`), e `eager: true` na raiz do servidor é ignorado se não for declarado por tool (`tools.<tool>.eager: true`).
   - O Fofoca provisiona um plugin global gerenciado em `~/.gemini/config/plugins/fofoca/` (`plugin.json` + `mcp_config.json` com servidor `"broker"` e `tools.<tool>.eager: true` nas 3 tools), que o `agy` conecta no boot do TUI para disponibilizar as tools já no Turno 1.
   - Cada sessão `antigravity` recebe um diretório temporário isolado (`os.tmpdir()/fofoca-mcp/<pid>-<runId>/<sessionId>/`) contendo `bridge-config.json` (`0600`) e um `settings.json` efêmero (merge _read-only_ das configurações do usuário + `--settings` de `extraArgs`, adicionando `permissions.allow += ["mcp(fofoca_broker/*)", "mcp(fofoca/*)"]`), injetados via `--settings` e `FOFOCA_MCP_BRIDGE_CONFIG` sem `--add-dir` e sem mutar `cwd` nem `~/.gemini/config/mcp_config.json`.
   - Nota: "sem `--add-dir`" continua válido para a configuração de MCP. Sessões com papel adicionam via `--add-dir` um diretório exclusivo do papel; veja o [ADR 0004](./0004-actionable-roles.md).
   - Quando o `agy` roda fora do Fofoca (sem `FOFOCA_MCP_BRIDGE_CONFIG`), o `wsl-stdio-bridge.ts` opera em **modo inerte** (0 tools, `tools/list` vazio), e `cleanupAll()` remove o plugin gerenciado no encerramento limpo.
3. **Broker Streamable HTTP Local e Ponte Unificada `stdio -> HTTP`**:
   - `McpBroker` (`src/main/mcp/mcp-broker.ts`) escuta exclusivamente em `127.0.0.1:0` via `@modelcontextprotocol/sdk` (`McpServer` + `StreamableHTTPServerTransport`), com Bearer tokens de 256 bits por sessão (`crypto.timingSafeEqual`), `instructions` agnósticas de sessão (evitando colisão global em `instructions.md` entre abas) e validação de `Host`/`Origin` contra DNS rebinding.
   - Tanto alvos nativos quanto WSL2 utilizam `wsl-stdio-bridge.ts` (`ELECTRON_RUN_AS_NODE=1` e `WSLENV=ELECTRON_RUN_AS_NODE:FOFOCA_MCP_BRIDGE_CONFIG` no WSL2) para encaminhar JSON-RPC via `127.0.0.1` sem segredos em `argv` e sem latência extra de probe no spawn.
4. **Visibilidade Guiada pelo Canvas**:
   - As tools MCP (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) autorizam e filtram pares em tempo real com base em `edges[]`, utilizando um ring buffer em memória de 100 mensagens por sessão (limite de 64 KB por payload).
5. **Wake-up de TUIs Ociosos com Guardrails `OSC 9;4`**:
   - `AntigravityAdapter` define `AGY_CLI_OSC94=on` para o `PtyManager` detectar sequências `OSC 9;4` (`4`/`2`/`3` -> `needsInput = true`, `0` -> `needsInput = false`) e rastrear `userInputDirty` + cooldown de 3500 ms.
   - `WakeupCoordinator` agrupa rajadas (debounce de 700 ms) e injeta gatilho de 1 linha (`[Fofoca] New message(s) from <names>. Call fofoca_read_inbox to read.`) seguido de 50 ms e `\r`, com botão manual "Acordar" e toggle global na `StatusBar`.
