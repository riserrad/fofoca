**English** | [Português (Brasil)](../pt-BR/adr/0003-git-worktree-isolation.md)

# ADR 0003: Git Worktree Isolation for Concurrent Agents

- **Status**: Implemented (`v0.1`)
- **Date**: 2026-12-15
- **Origin**: GitHub Discussion #12 (decisions `P1–P13` closed in a `/grill-me` session on 2026-12-14)

## Context

`NewInstanceModal` defaults `cwd` to the most recent folder, so launching two agents on the same repository puts them in one working tree: overwritten uncommitted edits, `.git/index.lock` contention and a corrupted `git status`. Fofoca isolates each agent in its own `git worktree` without becoming a Git UI (`PRODUCT.md` Anti-Goal #1).

## Architectural Decisions

1. **Collision key is `(target, toplevel)` (P1)**: same-folder detection compares `git rev-parse --show-toplevel` on the session's `ExecutionTarget`, never the `cwd` string. A subdirectory shares `index.lock` with its repository, and `--show-toplevel` normalizes case and separators on Windows. If git times out, the Launcher falls back to a normalized `cwd` comparison and labels the warning low-confidence.
2. **Git runs inside the target; no path translation**: `GitService` executes named probes natively or through `wsl.exe --exec`, so `\\wsl$\` ↔ POSIX mapping never happens. There is no generic "run git" IPC channel.
3. **"Ready" means a terminal is open in the worktree (P2, P3)**: provisioning is asynchronous. The node appears at once in `provisioning` (progress, cancel) and the PTY spawns only after `git worktree add` finishes. There is no time target: in monorepos `git worktree add` takes minutes and that time is excluded from the 1-minute zero-config criterion.
4. **No bootstrap (P4)**: Fofoca only runs `git worktree add`. It does not know the repository's stack, so it never runs install commands, `postCreateCommand` or `.env` copies. **Installing dependencies is the user's or the agent's job.**
5. **`--force` exception (P5)**: `git worktree remove --force` + `prune` run only for a worktree Fofoca created (`createdByFofoca`) that never left `provisioning` (no PTY ever ran there) and whose `initializing` lock git still holds. Ownership is persisted in the session. The same cleanup applies to cancel and failure.
6. **Teardown is opt-in and owner-only (P6, P6-bis)**: closing a tab or card never removes a worktree. Only the creating session offers "Close and remove worktree", after PTY exit, without `--force`. A dirty worktree is refused by git and left intact. Removal is blocked, listing the sessions, when another live Fofoca session shares the same `toplevel` (on Windows, removing a worktree with a live process in it deletes files, fails on the directory and unregisters the worktree). External processes (IDE, other terminals) stay invisible, so git's error is shown.
7. **Missing `cwd` is an explicit error (P6)**: the silent fallback to `homedir` was removed.
8. **Base ref (P7)**: selectable, default `origin/HEAD`, else `HEAD` labeled "local". Fofoca never runs `git fetch` automatically (monorepos, credentials).
9. **Location (P8)**: `<main-toplevel>/../<repo>-worktrees/<slug>`, derived from `--git-common-dir` so a session already in a linked worktree does not nest. Override per `(target, repoId)`; there is no global root.
10. **Name collisions (P9)**: the Launcher auto-suffixes (`reviewer-2`) when the branch exists, the folder exists, or another session owns it, and the provisioner revalidates with a typed failure.
11. **Git-aware MCP peers (P10)**: `fofoca_list_peers` returns `cwd`, `target`, `repoId`, `gitBranch`, `isWorktree` and `resolvedAt` from `GitMetadataCache` (refreshed at session start, on worktree `ready` and on every `busy → idle`); git never runs on the request path. The server instructions state the _commit-before-review_ contract: worktrees isolate the index and working tree, so a peer only sees committed work, and an empty `git diff <base>...<peer.gitBranch>` may mean uncommitted work.
12. **Native `--worktree` is blocked (P11)**: with the toggle on, Claude Code's own `-w`/`--worktree` in extra arguments blocks creation. Delegating to the harness is tracked in Discussion #48.
13. **Crash recovery (P12)**: at boot, sessions persisted as `provisioning` are cleaned up under the P5 exception and marked `failed` with "Try again".
14. **Branches are never deleted (P13)**: not on cancel, failure or removal, in `v0.1`.

## Consequences

- Fofoca owns a small, auditable set of git commands (`worktree add/remove/prune` plus named probes) and never mutates user work by force.
- Users must install dependencies in each new worktree themselves.
- Peers see each other's branches only after commit, and only when `repoId` and `target` match.
- Out of scope: Git status/diff/commit/merge UI, automatic dependency or `.env` setup, a global worktree manager, automatic `fetch`.
