[English](../../adr/0002-canvas-and-mcp-communication.md) | **Português (Brasil)**

# ADR 0002: Topologia em Canvas e Arquitetura de Comunicação MCP Inter-Harnesses

- **Status**: Proposto (Blueprint das Fases 2 e 3)
- **Data**: 2026-12-12

## Contexto

Na Fase 2, o usuário alternará entre Abas Verticais e um Canvas interativo conectando agentes com arestas visuais (`AgentEdge`). Na Fase 3, os harnesses de IA executando dentro desses terminais colaborarão através de um protocolo compartilhado.

## Decisões Arquiteturais (Preservadas desde a Fase 1)

1. **Modelo de Estado Único (`src/shared/types.ts`)**:
   - Cada `TerminalSessionConfig` já armazena `canvasRect` e `WorkspaceSnapshot` já inclui `viewMode` e `edges: AgentEdge[]`.
   - Alternar entre Abas Verticais e Canvas reutilizará exatamente os mesmos PTYs vivos sem reiniciar processos.
2. **Injeção Efêmera de MCP por Instância**:
   - Para não poluir configurações globais do usuário, o Fofoca hospedará um MCP Broker local Streamable HTTP (`127.0.0.1:<porta>/mcp`) e injetará configuração efêmera por sessão (ex.: `agy --settings <temp-json>`, Claude Code `--mcp-config`).
3. **Visibilidade Guiada pelo Canvas**:
   - As tools MCP (`fofoca_list_peers`, `fofoca_send_message`, `fofoca_read_inbox`) filtrarão e autorizarão pares com base no grafo `edges[]` desenhado pelo usuário.
4. **Ponto Aberto de Pesquisa para a Fase 3 — Wake-up de TUIs Ociosos**:
   - MCP padrão é _pull-based_: um agente parado no prompt de um TUI não consulta `fofoca_read_inbox` sozinho.
   - A Fase 3 pesquisará e validará estratégias seguras de wake-up: injeção controlada no PTY quando `status === 'idle'` (com opção de aprovação manual), modos estruturados (`agy acp` / `stream-json`) ou hooks de notificação.
