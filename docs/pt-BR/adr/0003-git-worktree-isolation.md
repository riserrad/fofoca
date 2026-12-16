[English](../../adr/0003-git-worktree-isolation.md) | **Português (Brasil)**

# ADR 0003: Isolamento por Git Worktree para Agentes Concorrentes

- **Status**: Implementado (`v0.1`)
- **Data**: 2026-12-15
- **Origem**: GitHub Discussion #12 (decisões `P1–P13` fechadas em sessão `/grill-me` em 2026-12-14)

## Contexto

O `NewInstanceModal` usa por padrão a pasta mais recente como `cwd`; ao abrir dois agentes no mesmo repositório, ambos dividem a mesma árvore de trabalho: edições não commitadas sobrescritas, disputa por `.git/index.lock` e `git status` corrompido. O Fofoca isola cada agente em seu próprio `git worktree` sem virar uma UI de Git (Anti-Goal #1 do `PRODUCT.md`).

## Decisões Arquiteturais

1. **A chave de colisão é `(target, toplevel)` (P1)**: a detecção de pasta repetida compara `git rev-parse --show-toplevel` no `ExecutionTarget` da sessão, nunca a string de `cwd`. Um subdiretório compartilha o `index.lock` com o repositório, e `--show-toplevel` normaliza caixa e separadores no Windows. Se o git der timeout, o Launcher cai para a comparação de `cwd` normalizado e rotula o aviso como de baixa confiança.
2. **O git roda dentro do target; sem tradução de caminhos**: o `GitService` executa probes nomeadas nativamente ou via `wsl.exe --exec`, então o mapeamento `\\wsl$\` ↔ POSIX nunca acontece. Não existe canal IPC genérico para "rodar git".
3. **"Pronto" = terminal aberto no worktree (P2, P3)**: o provisionamento é assíncrono. O nó aparece de imediato em `provisioning` (progresso, cancelar) e o PTY só sobe depois do `git worktree add`. Não há meta de tempo: em monorepos o `git worktree add` leva minutos, e esse tempo fica fora do critério de 1 minuto de configuração zero.
4. **Sem bootstrap (P4)**: o Fofoca só executa `git worktree add`. Ele não conhece a stack do repositório, então nunca roda install, `postCreateCommand` nem cópia de `.env`. **Instalar dependências é responsabilidade do usuário ou do agente.**
5. **Exceção do `--force` (P5)**: `git worktree remove --force` + `prune` só rodam para um worktree criado pelo Fofoca (`createdByFofoca`) que nunca saiu de `provisioning` (nenhum PTY rodou ali) e cujo lock `initializing` o git ainda mantém. A posse é persistida na sessão. A mesma limpeza vale para cancelamento e falha.
6. **Remoção é opt-in e só do criador (P6, P6-bis)**: fechar aba ou card nunca remove um worktree. Só a sessão criadora oferece "Fechar e remover worktree", após o `exit` do PTY e sem `--force`. Um worktree sujo é recusado pelo git e permanece intacto. A remoção é bloqueada, listando as sessões, quando outra sessão viva do Fofoca usa o mesmo `toplevel` (no Windows, remover um worktree com processo vivo apaga os arquivos, falha no diretório e desregistra o worktree). Processos externos (IDE, outros terminais) continuam invisíveis, então o erro do git é exibido.
7. **`cwd` inexistente é erro explícito (P6)**: o fallback silencioso para `homedir` foi removido.
8. **Ref base (P7)**: selecionável, padrão `origin/HEAD`, senão `HEAD` rotulada "local". O Fofoca nunca executa `git fetch` automaticamente (monorepos, credenciais).
9. **Localização (P8)**: `<toplevel-principal>/../<repo>-worktrees/<slug>`, derivada de `--git-common-dir` para não aninhar quando a sessão já está em um worktree linkado. Override por `(target, repoId)`; não existe raiz global.
10. **Colisão de nomes (P9)**: o Launcher adiciona sufixo automático (`reviewer-2`) quando a branch existe, a pasta existe ou outra sessão a usa, e o provisioner revalida com falha tipada.
11. **Peers MCP cientes de git (P10)**: `fofoca_list_peers` retorna `cwd`, `target`, `repoId`, `gitBranch`, `isWorktree` e `resolvedAt` a partir do `GitMetadataCache` (atualizado no início da sessão, no `ready` do worktree e em toda transição `busy → idle`); o git nunca roda no caminho do request. As instruções do servidor declaram o contrato _commit-before-review_: worktrees isolam o index e a árvore de trabalho, então um peer só enxerga trabalho commitado, e um `git diff <base>...<peer.gitBranch>` vazio pode significar trabalho não commitado.
12. **`--worktree` nativo é bloqueado (P11)**: com o toggle ligado, `-w`/`--worktree` do próprio Claude Code nos argumentos extras bloqueia a criação. A delegação ao harness está na Discussion #48.
13. **Recuperação de crash (P12)**: no boot, sessões persistidas como `provisioning` são limpas pela exceção P5 e marcadas `failed` com "Tentar de novo".
14. **Branches nunca são apagadas (P13)**: nem em cancelamento, falha ou remoção, na `v0.1`.

## Consequências

- O Fofoca mantém um conjunto pequeno e auditável de comandos git (`worktree add/remove/prune` e probes nomeadas) e nunca altera trabalho do usuário à força.
- O usuário precisa instalar as dependências de cada novo worktree por conta própria.
- Peers só veem as branches uns dos outros depois do commit, e só quando `repoId` e `target` coincidem.
- Fora de escopo: UI de status/diff/commit/merge do Git, setup automático de dependências ou `.env`, gerenciador global de worktrees, `fetch` automático.
