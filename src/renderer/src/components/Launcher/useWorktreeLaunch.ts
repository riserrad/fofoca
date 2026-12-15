import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import type {
  ExecutionTarget,
  GitRefInfo,
  TerminalSessionConfig,
  WorktreeFailureReason,
  WorktreePlan
} from '@shared/types'
import {
  isAbsoluteTargetPath,
  isValidWorktreeBranchName,
  worktreeSlugForBranch
} from '@shared/worktree-names'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  isLiveStatus,
  type LiveSessionRepo,
  type RepoProbeState,
  targetKey,
  toRepoProbeState
} from './repo-collision'
import {
  classifyPlan,
  type NameCheck,
  type NameTakenReason,
  resolveAvailableName
} from './worktree-naming'

/** Typing pauses this long before git is asked anything. */
export const LAUNCHER_DEBOUNCE_MS = 300

const CWD_PROBE_SCOPE = 'launcher-cwd'

/**
 * Probes the Launcher's `cwd` on its target, debounced. Main cancels the previous probe of the
 * same scope, and results of superseded requests are dropped, so typing never queues git runs.
 */
export function useRepoProbe(
  open: boolean,
  target: ExecutionTarget,
  cwd: string
): { repo: RepoProbeState | null; probing: boolean } {
  const [repo, setRepo] = useState<RepoProbeState | null>(null)
  const [probing, setProbing] = useState(false)
  const tKey = targetKey(target)

  useEffect(() => {
    const dir = cwd.trim()
    if (!open || !dir) {
      setRepo(null)
      setProbing(false)
      return
    }
    let active = true
    setProbing(true)
    const timer = setTimeout(() => {
      window.fofoca.git
        .probeRepo(target, dir, CWD_PROBE_SCOPE)
        .then((result) => {
          const next = toRepoProbeState(result)
          if (!active || next === 'superseded') return
          setRepo(next)
          setProbing(false)
        })
        .catch(() => {
          if (!active) return
          setRepo({ kind: 'unknown' })
          setProbing(false)
        })
    }, LAUNCHER_DEBOUNCE_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [open, tKey, cwd])

  return { repo, probing }
}

/**
 * Repository of every live session, for B2. A worktree session's checkout is its worktree, known
 * without probing (it may still be provisioning); other sessions are probed once per opening.
 */
export function useLiveSessionRepos(
  open: boolean,
  sessions: TerminalSessionConfig[]
): LiveSessionRepo[] {
  const [probed, setProbed] = useState<Record<string, RepoProbeState>>({})
  const requested = useRef(new Set<string>())

  // A string selector: busy/idle flips of a running session do not re-render the Launcher.
  const liveIds = useWorkspaceStore((s) =>
    s.sessions
      .filter((session) => isLiveStatus(s.runtimeById[session.id]?.status))
      .map((session) => session.id)
      .join('\n')
  )
  const live = useMemo(() => {
    const ids = new Set(liveIds.split('\n'))
    return sessions.filter((s) => ids.has(s.id))
  }, [sessions, liveIds])

  useEffect(() => {
    if (!open) return
    requested.current = new Set()
    setProbed({})
  }, [open])

  useEffect(() => {
    if (!open) return
    for (const s of live) {
      if (s.worktree) continue
      const key = `${targetKey(s.target)}\n${s.cwd}`
      if (requested.current.has(key)) continue
      requested.current.add(key)
      void window.fofoca.git
        .probeRepo(s.target, s.cwd, `session:${s.id}`)
        .then((result) => toRepoProbeState(result))
        .catch((): RepoProbeState => ({ kind: 'unknown' }))
        .then((state) => {
          if (state === 'superseded') return
          setProbed((prev) => ({ ...prev, [key]: state }))
        })
    }
  }, [open, live])

  return useMemo(
    () =>
      live.map((s): LiveSessionRepo => {
        if (s.worktree) {
          return {
            id: s.id,
            name: s.name,
            target: s.target,
            cwd: s.worktree.path,
            repo: { kind: 'repo', toplevel: s.worktree.path, repoId: s.worktree.repoId }
          }
        }
        return {
          id: s.id,
          name: s.name,
          target: s.target,
          cwd: s.cwd,
          repo: probed[`${targetKey(s.target)}\n${s.cwd}`]
        }
      }),
    [live, probed]
  )
}

/** Local and remote refs offered by the base-ref selector (P7). Never fetches. */
export function useBaseRefs(
  enabled: boolean,
  target: ExecutionTarget,
  repoToplevel: string | undefined
): GitRefInfo[] {
  const [refs, setRefs] = useState<GitRefInfo[]>([])
  const tKey = targetKey(target)

  useEffect(() => {
    if (!enabled || !repoToplevel) {
      setRefs([])
      return
    }
    let active = true
    void window.fofoca.git
      .listRefs(target, repoToplevel)
      .then((result) => {
        if (active) setRefs(result.ok ? result.refs : [])
      })
      .catch(() => {
        if (active) setRefs([])
      })
    return () => {
      active = false
    }
  }, [enabled, tKey, repoToplevel])

  return refs
}

export type WorktreePlanState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'invalid-name' }
  | { status: 'invalid-root' }
  | { status: 'missing-base-ref' }
  | { status: 'ready'; name: string; plan: WorktreePlan }
  | { status: 'taken'; name: string; reason: NameTakenReason }
  | { status: 'error'; name: string; reason: WorktreeFailureReason }

export interface WorktreePlanInput {
  enabled: boolean
  target: ExecutionTarget
  repo: RepoProbeState | null
  /** Name suggested from the session's role/name; auto-suffixed on collision. */
  suggestedName: string
  /** Name typed by the user (`null` = follow the suggestion). Never auto-suffixed. */
  editedName: string | null
  baseRef: string
  rootOverride: string
  platform: NodeJS.Platform
  sessions: TerminalSessionConfig[]
}

function toPlanState(name: string, check: NameCheck): WorktreePlanState {
  if (check.status === 'free') return { status: 'ready', name, plan: check.plan.plan }
  if (check.status === 'taken') return { status: 'taken', name, reason: check.reason }
  return { status: 'error', name, reason: check.result.reason }
}

/**
 * Resolves the worktree's branch name and final path (P8/P9) through `worktree.plan`, debounced
 * and with stale results dropped. `resolveNow` runs the same resolution immediately, for the
 * final revalidation right before the session is created.
 */
export function useWorktreePlan(input: WorktreePlanInput): {
  state: WorktreePlanState
  resolveNow: () => Promise<WorktreePlanState>
} {
  const [state, setState] = useState<WorktreePlanState>({ status: 'idle' })
  const inputRef = useRef(input)
  inputRef.current = input
  const generation = useRef(0)

  const repoToplevel = input.repo?.kind === 'repo' ? input.repo.toplevel : undefined
  const tKey = targetKey(input.target)
  const name = input.editedName ?? input.suggestedName
  const root = input.rootOverride.trim()
  const baseRef = input.baseRef.trim()

  const resolve = useCallback(async (isStale: () => boolean): Promise<WorktreePlanState> => {
    const current = inputRef.current
    const { target, platform } = current
    const toplevel = current.repo?.kind === 'repo' ? current.repo.toplevel : undefined
    if (!current.enabled || !toplevel) return { status: 'idle' }

    const wanted = current.editedName ?? current.suggestedName
    const rootOverride = current.rootOverride.trim() || undefined
    const ref = current.baseRef.trim()
    if (!isValidWorktreeBranchName(wanted)) return { status: 'invalid-name' }
    if (rootOverride && !isAbsoluteTargetPath(target, rootOverride, platform)) {
      return { status: 'invalid-root' }
    }
    if (!ref) return { status: 'missing-base-ref' }

    const check = async (candidate: string): Promise<NameCheck> => {
      const result = await window.fofoca.worktree.plan({
        target,
        cwd: toplevel,
        slug: worktreeSlugForBranch(candidate),
        branch: candidate,
        baseRef: ref,
        rootOverride
      })
      return classifyPlan(result, inputRef.current.sessions, platform)
    }

    if (current.editedName !== null) return toPlanState(wanted, await check(wanted))
    const outcome = await resolveAvailableName(wanted, check, isStale)
    return outcome ? toPlanState(outcome.name, outcome.check) : { status: 'checking' }
  }, [])

  useEffect(() => {
    const gen = ++generation.current
    const isStale = (): boolean => generation.current !== gen
    if (!input.enabled || !repoToplevel) {
      setState({ status: 'idle' })
      return
    }
    setState({ status: 'checking' })
    const timer = setTimeout(() => {
      void resolve(isStale)
        .catch((): WorktreePlanState => ({ status: 'error', name, reason: 'error' }))
        .then((next) => {
          if (!isStale()) setState(next)
        })
    }, LAUNCHER_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [input.enabled, repoToplevel, tKey, name, input.editedName === null, baseRef, root, resolve])

  const resolveNow = useCallback(async (): Promise<WorktreePlanState> => {
    const gen = ++generation.current
    const isStale = (): boolean => generation.current !== gen
    setState({ status: 'checking' })
    const next = await resolve(isStale).catch(
      (): WorktreePlanState => ({ status: 'error', name: '', reason: 'error' })
    )
    if (!isStale()) setState(next)
    return next
  }, [resolve])

  return { state, resolveNow }
}
