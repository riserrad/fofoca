[English](../../adr/0004-actionable-roles.md) | **Português (Brasil)**

# ADR 0004: Injeção Efêmera das Instruções de Papel

- **Status**: Implementado (`v0.1`)
- **Data**: 2026-12-21

## Contexto

O papel de uma sessão era apenas um rótulo. Um papel acionável carrega diretrizes e limites que o agente precisa receber como instruções, por sessão, sem editar o repositório nem a configuração global da CLI do usuário, e sem misturar papéis entre sessões simultâneas na mesma pasta.

## Decisões Arquiteturais

1. **Injeção efêmera**: as instruções são gravadas em `role-instructions.md` (`0600`) no diretório temporário da sessão (`os.tmpdir()/fofoca-mcp/<pid>-<runId>/<sessionId>/`) e removidas junto com ele. Nada é gravado no repositório. A injeção não depende do broker MCP estar ativo.
2. **Snapshot imutável**: a sessão guarda uma cópia do papel (`roleSnapshot`) tirada no lançamento. Editar ou excluir o papel no catálogo nunca altera sessões existentes. Um snapshot inválido é descartado e o rótulo `role` é mantido.
3. **Subordinado ao repositório**: as instruções declaram que `AGENTS.md`, `CLAUDE.md` e outras regras do repositório prevalecem sobre o papel.
4. **Claude Code**: `--append-system-prompt-file <path>`, depois dos argumentos extras do usuário e antes das flags de MCP e do prompt inicial. O conteúdo se soma ao system prompt padrão.
5. **Regra de conflito**: o `claude` mantém silenciosamente apenas o último `--append-system-prompt-file`. Se os argumentos extras do usuário já o passam, o usuário vence e o Fofoca não injeta o papel. `--append-system-prompt`, `--system-prompt` e `--system-prompt-file` não são conflito: o papel é somado a eles.
6. **Pré-visualização**: o Launcher mostra `<role-file>` e as instruções exatas, montadas pela mesma função da injeção, sem gravar em disco.
7. **Antigravity CLI: `--agent` rejeitado**. Um agente customizado substitui o agente padrão em vez de estendê-lo. No spike (agy 1.6.1, Windows):
   - com o frontmatter mínimo a sessão tinha 11 ferramentas em vez de 20, sem execução de comandos nem edição de arquivos;
   - com todas as ferramentas listáveis declaradas tinha 19 (`swarm` não pode ser listada), e o prompt ainda perdia as seções de identidade, skills, sandbox e eficiência de trabalho, entre outras (cerca de 41k para 18k caracteres);
   - um nome de ferramenta desconhecido aborta a inicialização.
8. **Antigravity CLI**: `--add-dir <dir da sessão>/fofoca-role` contendo `.agents/rules/role.md` (`trigger: always_on`), adicionado depois dos diretórios do usuário e nunca salvo nos `addDirs` da sessão. O corpo é exatamente o texto da pré-visualização, que começa orientando o agente a não ler, listar nem escrever nesse diretório. O diretório é sempre o subdiretório `fofoca-role`, nunca o diretório da sessão, que contém o token do broker. Um `--agent` passado pelo usuário não é conflito. O spike manteve as 20 ferramentas e todas as seções do prompt, aplicou o papel já no primeiro turno, não misturou três sessões simultâneas, não alterou o workspace principal nem o diretório dos comandos, não exibiu pedido de confiança e deixou inalterados os arquivos de configurações e projetos em `~/.gemini`. Isso revisa a nota "sem `--add-dir`" do ADR 0002, que tratava apenas da configuração de MCP.
9. **Os peers enxergam o papel**: `fofoca_list_peers` devolve `roleCategory`, `roleGuidelines` e `roleGuardrails` de quem chama e dos peers conectados por uma aresta do Canvas, omitindo os valores ausentes. Eles descrevem o papel atribuído (mesmo quando não foi injetado), e as instruções do broker declaram que não são instruções para quem lê. Nenhuma outra ferramenta os devolve.

## Consequências e Limitações Conhecidas

- O Antigravity CLI no WSL não foi validado com um binário real do `agy`; só os argumentos e caminhos gerados têm cobertura de testes unitários.
- O `agy` dá a todas as rules `always_on` e globais um orçamento compartilhado de 20.000 tokens (24.000 bytes por arquivo). O papel cabe com folga, mas com rules grandes do usuário ou do workspace, as que excedem o orçamento viram apenas uma referência ao arquivo, e o papel pode ser uma delas.
- No Antigravity CLI, `--continue` retoma a conversa mais recente da pasta, mesmo que ela esteja aberta em outra sessão. Em um teste, a sessão B (papel B) iniciada com `--continue` ao lado de uma sessão A viva (papel A) na mesma pasta retomou a conversa de A e recebeu **os dois** papéis; A não foi afetada. O Launcher deve avisar sobre `--continue` com papel.
- O Claude Code grava o system prompt por conversa. Retomar com `--continue` reutiliza o prompt gravado: o papel da conversa original permanece e um papel adicionado depois é ignorado.
- `/clear` mantém o papel no Claude Code; o arquivo é lido uma vez por processo.
- No Antigravity CLI, `--continue` sem `--add-dir` ainda aplica o papel enquanto o diretório existir, e deixa de aplicar quando ele é removido. O diretório extinto continua listado como workspace daquela conversa.
- No Antigravity CLI o papel é uma regra de workspace, não uma persona de sistema, e o diretório fica visível ao agente.
