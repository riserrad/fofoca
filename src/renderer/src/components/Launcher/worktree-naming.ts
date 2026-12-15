import type { TerminalSessionConfig, WorktreePlanResult } from '@shared/types'
import { withNameSuffix } from '@shared/worktree-names'
import { normalizeDirKey, targetKey } from './repo-collision'

type GitTakenReason = 'branch-exists' | 'branch-in-use' | 'path-exists'

/** Plan failures that only mean "this name is taken": the next suffix may be free (E6). */
function isNameTakenReason(reason: string): reason is GitTakenReason {
  return reason === 'branch-exists' || reason === 'branch-in-use' || reason === 'path-exists'
}

export type NameTakenReason = GitTakenReason | 'session'

export type NameCheck =
  | { status: 'free'; plan: WorktreePlanResult & { ok: true } }
  | { status: 'taken'; reason: NameTakenReason }
  | { status: 'error'; result: WorktreePlanResult & { ok: false } }

/**
 * Classifies a `worktree.plan` result. Besides what git reports, a name is taken when another
 * Fofoca session of the same repository already owns that branch or folder: its `git worktree
 * add` may still be running, so the branch does not exist yet.
 */
export function classifyPlan(
  result: WorktreePlanResult,
  sessions: Pick<TerminalSessionConfig, 'target' | 'worktree'>[],
  platform: NodeJS.Platform
): NameCheck {
  if (!result.ok) {
    if (isNameTakenReason(result.reason)) return { status: 'taken', reason: result.reason }
    return { status: 'error', result }
  }
  const { plan } = result
  const pathKey = normalizeDirKey(plan.target, plan.path, platform)
  const owned = sessions.some((s) => {
    const wt = s.worktree
    if (!wt || targetKey(s.target) !== targetKey(plan.target)) return false
    if (wt.repoId === plan.repoId && wt.branch === plan.branch) return true
    return normalizeDirKey(s.target, wt.path, platform) === pathKey
  })
  return owned ? { status: 'taken', reason: 'session' } : { status: 'free', plan: result }
}

export const MAX_SUFFIX_ATTEMPTS = 20

/**
 * P9 (a): tries `base`, `base-2`, `base-3`… until a name is free. Stops on any non-collision
 * error (e.g. missing base ref) or when `isStale()` reports a newer request superseded this one.
 */
export async function resolveAvailableName(
  base: string,
  check: (candidate: string) => Promise<NameCheck>,
  isStale: () => boolean = () => false,
  maxAttempts = MAX_SUFFIX_ATTEMPTS
): Promise<{ name: string; check: NameCheck } | null> {
  let last: { name: string; check: NameCheck } | null = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const name = withNameSuffix(base, attempt)
    const result = await check(name)
    if (isStale()) return null
    last = { name, check: result }
    if (result.status !== 'taken') return last
  }
  return last
}
