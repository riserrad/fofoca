import type {
  ExecutionTarget,
  SessionWorktree,
  WorktreeFailureReason,
  WorktreePlanResult
} from '@shared/types'
import { describe, expect, it } from 'vitest'
import { classifyPlan, type NameCheck, resolveAvailableName } from './worktree-naming'

const native: ExecutionTarget = { kind: 'native' }

function planOk(branch: string): WorktreePlanResult {
  return {
    ok: true,
    plan: {
      target: native,
      repoToplevel: '/w/repo',
      repoId: '/w/repo/.git',
      path: `/w/repo-worktrees/${branch}`,
      branch,
      baseRef: 'origin/main'
    }
  }
}

const planFail = (reason: WorktreeFailureReason): WorktreePlanResult => ({ ok: false, reason })

function worktree(branch: string, path = `/w/repo-worktrees/${branch}`): SessionWorktree {
  return {
    path,
    branch,
    baseRef: 'HEAD',
    repoId: '/w/repo/.git',
    createdByFofoca: true,
    state: 'provisioning',
    createdAt: 0
  }
}

describe('classifyPlan', () => {
  it('treats the three git name collisions as "taken" (E6)', () => {
    for (const reason of ['branch-exists', 'branch-in-use', 'path-exists'] as const) {
      expect(classifyPlan(planFail(reason), [], 'linux')).toEqual({ status: 'taken', reason })
    }
  })

  it('reports other failures as errors, not as a reason to try another name', () => {
    expect(classifyPlan(planFail('base-ref-missing'), [], 'linux').status).toBe('error')
    expect(classifyPlan(planFail('timeout'), [], 'linux').status).toBe('error')
  })

  it('counts a branch or folder owned by another Fofoca session as taken', () => {
    const byBranch = [{ target: native, worktree: worktree('reviewer', '/elsewhere') }]
    expect(classifyPlan(planOk('reviewer'), byBranch, 'linux')).toEqual({
      status: 'taken',
      reason: 'session'
    })
    const byPath = [
      { target: native, worktree: { ...worktree('x'), path: '/w/repo-worktrees/reviewer/' } }
    ]
    expect(classifyPlan(planOk('reviewer'), byPath, 'linux').status).toBe('taken')
  })

  it('ignores sessions of other targets or repositories', () => {
    const sessions = [
      {
        target: { kind: 'wsl', distro: 'Ubuntu' } as ExecutionTarget,
        worktree: worktree('reviewer')
      },
      { target: native, worktree: { ...worktree('reviewer', '/other'), repoId: '/other/.git' } },
      { target: native, worktree: undefined }
    ]
    expect(classifyPlan(planOk('reviewer'), sessions, 'linux').status).toBe('free')
  })
})

describe('resolveAvailableName (P9)', () => {
  const checker =
    (taken: Record<string, WorktreeFailureReason | 'session'>, seen: string[] = []) =>
    async (candidate: string): Promise<NameCheck> => {
      seen.push(candidate)
      const reason = taken[candidate]
      if (reason === 'session')
        return classifyPlan(
          planOk(candidate),
          [{ target: native, worktree: worktree(candidate) }],
          'linux'
        )
      return classifyPlan(reason ? planFail(reason) : planOk(candidate), [], 'linux')
    }

  it('suffixes past every kind of collision', async () => {
    const seen: string[] = []
    const result = await resolveAvailableName(
      'reviewer',
      checker(
        {
          reviewer: 'branch-exists',
          'reviewer-2': 'path-exists',
          'reviewer-3': 'branch-in-use',
          'reviewer-4': 'session'
        },
        seen
      )
    )
    expect(seen).toEqual(['reviewer', 'reviewer-2', 'reviewer-3', 'reviewer-4', 'reviewer-5'])
    expect(result?.name).toBe('reviewer-5')
    expect(result?.check.status).toBe('free')
  })

  it('stops at the first non-collision error', async () => {
    const result = await resolveAvailableName('reviewer', async () =>
      classifyPlan(planFail('base-ref-missing'), [], 'linux')
    )
    expect(result?.name).toBe('reviewer')
    expect(result?.check.status).toBe('error')
  })

  it('gives up after the attempt limit, reporting the last name as taken', async () => {
    const result = await resolveAvailableName(
      'r',
      async () => ({ status: 'taken', reason: 'branch-exists' }),
      () => false,
      3
    )
    expect(result).toEqual({ name: 'r-3', check: { status: 'taken', reason: 'branch-exists' } })
  })

  it('abandons a superseded resolution', async () => {
    let stale = false
    const result = await resolveAvailableName(
      'reviewer',
      async () => {
        stale = true
        return { status: 'taken', reason: 'branch-exists' }
      },
      () => stale
    )
    expect(result).toBeNull()
  })
})
