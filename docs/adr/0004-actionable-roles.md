**English** | [Português (Brasil)](../pt-BR/adr/0004-actionable-roles.md)

# ADR 0004: Ephemeral Role Instruction Injection

- **Status**: Implemented (`v0.1`)
- **Date**: 2026-12-21

## Context

A session's role was only a label. An actionable role carries guidelines and guardrails that the agent must receive as instructions, per session, without editing the repository or the user's global CLI configuration, and without mixing roles between concurrent sessions on the same folder.

## Architectural Decisions

1. **Ephemeral injection**: the instructions are written to `role-instructions.md` (`0600`) in the session's temp directory (`os.tmpdir()/fofoca-mcp/<pid>-<runId>/<sessionId>/`) and removed with it. Nothing is written to the repository. Injection does not depend on the MCP broker being up.
2. **Immutable snapshot**: the session stores a copy of the role (`roleSnapshot`) taken at launch. Editing or deleting the role in the catalog never changes existing sessions. An invalid snapshot is discarded and the plain `role` label is kept.
3. **Subordinate to the repository**: the instructions state that `AGENTS.md`, `CLAUDE.md` and other repository rules win over the role.
4. **Claude Code**: `--append-system-prompt-file <path>`, after the user's extra arguments and before the MCP flags and the initial prompt. It adds to the default system prompt.
5. **Conflict rule**: `claude` silently keeps only the last `--append-system-prompt-file`. If the user's extra arguments already pass it, the user wins and Fofoca does not inject the role. `--append-system-prompt`, `--system-prompt` and `--system-prompt-file` are not conflicts: the role is added on top of them.
6. **Preview**: the Launcher preview shows `<role-file>` and the exact instructions, built by the same function as the injection, without writing to disk.
7. **Antigravity CLI: `--agent` rejected**. A custom agent replaces the default agent instead of extending it. In the spike (agy 1.6.1, Windows):
   - with minimal frontmatter the session had 11 tools instead of 20, with no command execution or file editing;
   - with every listable tool declared it had 19 (`swarm` cannot be listed), and the prompt still lost its identity, skills, sandbox and work-efficiency sections, among others (about 41k to 18k characters);
   - an unknown tool name aborts startup.
8. **Antigravity CLI**: `--add-dir <session dir>/fofoca-role` containing `.agents/rules/role.md` (`trigger: always_on`), added after the user's own directories and never saved to the session's `addDirs`. The body is exactly the previewed text, which starts by telling the agent not to read, list or write in that directory. The directory is always the `fofoca-role` subdirectory, never the session directory, which holds the broker token. A `--agent` passed by the user is not a conflict. The spike kept all 20 tools and every prompt section, added the role from the first turn, did not mix three concurrent sessions, left the primary workspace and command directory unchanged, showed no trust prompt and left settings and project files under `~/.gemini` unchanged. It revises the "without `--add-dir`" note of ADR 0002, which concerned MCP configuration only.
9. **Peers can see the role**: `fofoca_list_peers` returns `roleCategory`, `roleGuidelines` and `roleGuardrails` for the caller and for peers connected by a Canvas edge, omitting absent values. They describe the assigned role (even when it was not injected) and the broker instructions state they are not instructions to the reader. No other tool returns them.

## Consequences and Known Limitations

- Antigravity CLI on WSL has not been validated against a real `agy` binary; only the generated arguments and paths are covered by unit tests.
- `agy` gives all `always_on` and global rules a shared budget of 20,000 tokens (24,000 bytes per file). The role fits easily, but with large user or workspace rules, over-budget rules are demoted to a file reference, and the role could be one of them.
- With Antigravity CLI, `--continue` resumes the latest conversation of the folder, even one that is open in another session. In a test, session B (role B) started with `--continue` next to a live session A (role A) on the same folder resumed A's conversation and received **both** roles; A was not affected. The Launcher should warn about `--continue` with a role.
- Claude Code records the system prompt per conversation. Resuming with `--continue` reuses the recorded prompt, so the role of the original conversation stays and a role added later is ignored.
- `/clear` keeps the role in Claude Code; the file is read once per process.
- With Antigravity CLI, `--continue` without `--add-dir` still applies the role while its directory exists, and stops once the directory is removed. The dead directory stays listed as a workspace of that conversation.
- With Antigravity CLI the role is a workspace rule, not a system persona, and its directory is visible to the agent.
