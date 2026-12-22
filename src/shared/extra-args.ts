/**
 * Splits the free-form "extra arguments" field into argv tokens (POSIX-like quoting). Shared so
 * the Launcher inspects exactly the tokens the harness adapters will pass to the CLI.
 */
export function splitExtraArgs(raw?: string): string[] {
  if (!raw?.trim()) {
    return []
  }

  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let escaping = false

  for (const ch of raw.trim()) {
    if (escaping) {
      current += ch
      escaping = false
      continue
    }
    if (ch === '\\' && quote !== "'") {
      escaping = true
      continue
    }
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }

  if (current.length > 0) {
    tokens.push(current)
  }

  return tokens
}

/**
 * Returns the Claude Code flag that makes `claude` create its own worktree (`-w`, `--worktree`,
 * `--worktree=<name>`, `-w<name>` or a short-flag cluster such as `-cw`), or `undefined`.
 * Tokens after `--` are positional (the prompt) and never count.
 */
export function findClaudeWorktreeFlag(extraArgs?: string): string | undefined {
  for (const token of splitExtraArgs(extraArgs)) {
    if (token === '--') return undefined
    if (token === '--worktree' || token.startsWith('--worktree=')) return token
    if (/^-[A-Za-z]*w/.test(token)) return token
  }
  return undefined
}

/**
 * Returns the `--append-system-prompt-file` token in `extraArgs`, or `undefined`. Claude Code keeps
 * only the last occurrence, silently, so the user's file wins and Fofoca does not inject a role.
 * The other system prompt flags add to the role and are not conflicts.
 */
export function findClaudeRolePromptFileFlag(extraArgs?: string): string | undefined {
  for (const token of splitExtraArgs(extraArgs)) {
    if (token === '--') return undefined
    if (
      token === '--append-system-prompt-file' ||
      token.startsWith('--append-system-prompt-file=')
    ) {
      return token
    }
  }
  return undefined
}
