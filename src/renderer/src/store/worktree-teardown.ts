import type {
  ExecutionTarget,
  RuntimeSessionState,
  TerminalSessionConfig,
  WorktreeRemoveFailureReason
} from '@shared/types'
import { executionTargetKey } from '@shared/types'

/** Why a session's close dialog could not offer (or complete) worktree removal. */
export type WorktreeTeardownFailure =
  | { ok: false; reason: 'in-use'; sessions: Array<{ id: string; name: string }> }
  | { ok: false; reason: WorktreeRemoveFailureReason | 'not-removable'; message?: string }

/** P6: only the session that created the worktree, once it is ready, may offer its removal. */
export function canOfferWorktreeRemoval(session: TerminalSessionConfig | undefined): boolean {
  return session?.worktree?.createdByFofoca === true && session.worktree.state === 'ready'
}

function comparablePath(target: ExecutionTarget, p: string): string {
  const slashed = p.replace(/\\/g, '/').replace(/\/+$/, '')
  // Native Windows paths are case-insensitive; WSL and POSIX paths are not.
  return target.kind === 'native' && /^([a-z]:|\/\/)/i.test(slashed)
    ? slashed.toLowerCase()
    : slashed
}

function isInside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}/`)
}

/**
 * P6-bis: the other live Fofoca sessions whose directory is the worktree (or inside it), i.e.
 * sessions that share its `toplevel`. Removing it under them would leave a zombie worktree on
 * Windows. Processes outside Fofoca are invisible here; git's own error covers them.
 */
export function findLiveSessionsSharingWorktree(
  sessions: TerminalSessionConfig[],
  runtimeById: Record<string, Pick<RuntimeSessionState, 'status'> | undefined>,
  sessionId: string
): TerminalSessionConfig[] {
  const owner = sessions.find((s) => s.id === sessionId)
  if (!owner?.worktree) return []
  const targetKey = executionTargetKey(owner.target)
  const root = comparablePath(owner.target, owner.worktree.path)

  return sessions.filter((other) => {
    if (other.id === sessionId || executionTargetKey(other.target) !== targetKey) return false
    const status = runtimeById[other.id]?.status
    if (!status || status === 'exited' || status === 'error') return false
    const dirs = [other.cwd, other.worktree?.path].filter((d): d is string => Boolean(d))
    return dirs.some((d) => isInside(root, comparablePath(other.target, d)))
  })
}
