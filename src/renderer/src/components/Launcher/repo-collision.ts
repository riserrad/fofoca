import {
  type ExecutionTarget,
  executionTargetKey,
  type GitProbeResult,
  type SessionStatus
} from '@shared/types'

/** What the Launcher knows about the repository behind a directory. */
export type RepoProbeState =
  | {
      kind: 'repo'
      toplevel: string
      repoId: string
      /** P7 default (`origin/HEAD` target, else `HEAD`); absent when not probed. */
      defaultBaseRef?: string
      isLocalRef?: boolean
    }
  | { kind: 'not-repo' }
  /** The probe timed out or failed: fall back to comparing directories (low confidence). */
  | { kind: 'unknown' }

/** `cancelled` means a newer probe superseded this one: the caller must ignore it. */
export function toRepoProbeState(result: GitProbeResult): RepoProbeState | 'superseded' {
  if (result.isRepo) {
    return {
      kind: 'repo',
      toplevel: result.toplevel,
      repoId: result.repoId,
      defaultBaseRef: result.defaultBaseRef,
      isLocalRef: result.isLocalRef
    }
  }
  switch (result.reason) {
    case 'cancelled':
      return 'superseded'
    case 'timeout':
    case 'error':
      return { kind: 'unknown' }
    default:
      return { kind: 'not-repo' }
  }
}

export const targetKey = executionTargetKey

/**
 * Comparison key for a directory on a target: trimmed, forward slashes, no trailing slash, and
 * case-folded on native Windows (case-insensitive filesystem). WSL paths are case-sensitive.
 */
export function normalizeDirKey(
  target: ExecutionTarget,
  dir: string,
  platform: NodeJS.Platform
): string {
  let key = dir.trim().replace(/\\/g, '/')
  const unc = key.startsWith('//')
  key = key.replace(/\/{2,}/g, '/')
  if (unc) key = `/${key}`
  if (key.length > 1 && !/^[A-Za-z]:\/$/.test(key)) key = key.replace(/\/+$/, '')
  return target.kind === 'native' && platform === 'win32' ? key.toLowerCase() : key
}

function isSameOrInside(dir: string, ancestor: string): boolean {
  if (dir === ancestor) return true
  const prefix = ancestor.endsWith('/') ? ancestor : `${ancestor}/`
  return dir.startsWith(prefix)
}

const LIVE_STATUSES: ReadonlySet<SessionStatus> = new Set([
  'provisioning',
  'starting',
  'idle',
  'busy'
])

export function isLiveStatus(status: SessionStatus | undefined): boolean {
  return status !== undefined && LIVE_STATUSES.has(status)
}

export interface LiveSessionRepo {
  id: string
  name: string
  target: ExecutionTarget
  cwd: string
  /** `undefined` while that session's directory has not been probed yet. */
  repo?: RepoProbeState
}

export interface RepoCollision {
  sessionId: string
  name: string
  /** `low` when a probe timed out and only the directories could be compared. */
  confidence: 'high' | 'low'
}

/**
 * B2: live sessions that would share a checkout with a new session at `cwd` on `target`.
 * Two sessions collide when they resolve to the same `(target, toplevel)`; when either probe
 * timed out, they collide (with low confidence) when one directory contains the other.
 */
export function findRepoCollisions(
  draft: { target: ExecutionTarget; cwd: string; repo: RepoProbeState },
  sessions: LiveSessionRepo[],
  platform: NodeJS.Platform
): RepoCollision[] {
  if (!draft.cwd.trim() || draft.repo.kind === 'not-repo') return []
  const draftTarget = targetKey(draft.target)
  const draftCwd = normalizeDirKey(draft.target, draft.cwd, platform)
  const collisions: RepoCollision[] = []

  for (const session of sessions) {
    if (targetKey(session.target) !== draftTarget || !session.repo) continue
    if (session.repo.kind === 'not-repo') continue

    if (draft.repo.kind === 'repo' && session.repo.kind === 'repo') {
      const same =
        normalizeDirKey(draft.target, draft.repo.toplevel, platform) ===
        normalizeDirKey(session.target, session.repo.toplevel, platform)
      if (same) collisions.push({ sessionId: session.id, name: session.name, confidence: 'high' })
      continue
    }

    const other = normalizeDirKey(session.target, session.cwd, platform)
    if (isSameOrInside(draftCwd, other) || isSameOrInside(other, draftCwd)) {
      collisions.push({ sessionId: session.id, name: session.name, confidence: 'low' })
    }
  }
  return collisions
}
