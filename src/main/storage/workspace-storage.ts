import { existsSync, readFileSync } from 'node:fs'
import { normalizeRoleSnapshot } from '../../shared/role-profile'
import type {
  AgentEdge,
  CanvasViewport,
  ExecutionTarget,
  SessionWorktree,
  TerminalSessionConfig,
  WorkspaceSnapshot,
  WorktreeRootOverride
} from '../../shared/types'
import { log } from '../logging'
import { writeJsonAtomic } from './atomic-json'

export function createDefaultWorkspaceSnapshot(): WorkspaceSnapshot {
  return {
    version: 1,
    locale: 'en-US',
    viewMode: 'tabs',
    sessions: [],
    edges: [],
    recentCwds: [],
    mcpAutoWake: true
  }
}

function normalizeViewport(vp: unknown): CanvasViewport | undefined {
  if (!vp || typeof vp !== 'object') {
    return undefined
  }
  const candidate = vp as Partial<CanvasViewport>
  if (
    typeof candidate.x === 'number' &&
    Number.isFinite(candidate.x) &&
    typeof candidate.y === 'number' &&
    Number.isFinite(candidate.y) &&
    typeof candidate.zoom === 'number' &&
    Number.isFinite(candidate.zoom) &&
    candidate.zoom > 0
  ) {
    return {
      x: candidate.x,
      y: candidate.y,
      zoom: candidate.zoom
    }
  }
  return undefined
}

function normalizeEdges(edges: unknown): AgentEdge[] {
  if (!Array.isArray(edges)) {
    return []
  }
  const normalized: AgentEdge[] = []
  for (const item of edges) {
    if (!item || typeof item !== 'object') continue
    const candidate = item as Partial<AgentEdge>
    if (
      typeof candidate.id !== 'string' ||
      !candidate.id ||
      typeof candidate.sourceId !== 'string' ||
      !candidate.sourceId ||
      typeof candidate.targetId !== 'string' ||
      !candidate.targetId ||
      candidate.sourceId === candidate.targetId
    ) {
      continue
    }

    const edge: AgentEdge = {
      id: candidate.id,
      sourceId: candidate.sourceId,
      targetId: candidate.targetId,
      direction: candidate.direction === 'bidirectional' ? 'bidirectional' : 'unidirectional'
    }
    if (typeof candidate.sourceHandle === 'string' && candidate.sourceHandle) {
      edge.sourceHandle = candidate.sourceHandle
    }
    if (typeof candidate.targetHandle === 'string' && candidate.targetHandle) {
      edge.targetHandle = candidate.targetHandle
    }
    if (typeof candidate.label === 'string' && candidate.label.trim()) {
      edge.label = candidate.label.trim()
    }
    normalized.push(edge)
  }
  return normalized
}

function normalizeTarget(target: unknown): ExecutionTarget | undefined {
  if (!target || typeof target !== 'object') return undefined
  const candidate = target as { kind?: unknown; distro?: unknown }
  if (candidate.kind === 'native') return { kind: 'native' }
  if (candidate.kind === 'wsl' && typeof candidate.distro === 'string' && candidate.distro) {
    return { kind: 'wsl', distro: candidate.distro }
  }
  return undefined
}

function normalizeWorktree(value: unknown): SessionWorktree | undefined {
  if (!value || typeof value !== 'object') return undefined
  const c = value as Partial<SessionWorktree>
  if (
    typeof c.path !== 'string' ||
    !c.path ||
    typeof c.branch !== 'string' ||
    !c.branch ||
    typeof c.baseRef !== 'string' ||
    typeof c.repoId !== 'string' ||
    !c.repoId
  ) {
    return undefined
  }
  const state = c.state === 'provisioning' || c.state === 'failed' ? c.state : 'ready'
  const normalized: SessionWorktree = {
    path: c.path,
    branch: c.branch,
    baseRef: c.baseRef,
    repoId: c.repoId,
    createdByFofoca: c.createdByFofoca === true,
    state,
    createdAt: typeof c.createdAt === 'number' && Number.isFinite(c.createdAt) ? c.createdAt : 0
  }
  if (typeof c.repoToplevel === 'string' && c.repoToplevel) {
    normalized.repoToplevel = c.repoToplevel
  }
  return normalized
}

/**
 * Boot recovery (P12): a session persisted mid-provisioning was interrupted by an app exit.
 * Its worktree is cleaned up by the provisioner's journal; the session is marked `failed`.
 */
export function markInterruptedProvisioning(snapshot: WorkspaceSnapshot): {
  snapshot: WorkspaceSnapshot
  interruptedSessionIds: string[]
} {
  const interruptedSessionIds: string[] = []
  const sessions = snapshot.sessions.map((session) => {
    if (session.worktree?.state !== 'provisioning') return session
    interruptedSessionIds.push(session.id)
    return { ...session, worktree: { ...session.worktree, state: 'failed' as const } }
  })
  return { snapshot: { ...snapshot, sessions }, interruptedSessionIds }
}

function normalizeSessions(sessions: unknown): TerminalSessionConfig[] {
  if (!Array.isArray(sessions)) return []
  return sessions.map((item) => {
    const session = item as TerminalSessionConfig
    if (!session || typeof session !== 'object') return session
    return withNormalizedRole(withNormalizedWorktree(session))
  })
}

function withNormalizedWorktree(session: TerminalSessionConfig): TerminalSessionConfig {
  if (!('worktree' in session)) return session
  const { worktree, ...rest } = session
  const normalized = normalizeWorktree(worktree)
  return normalized ? { ...rest, worktree: normalized } : rest
}

/** An invalid snapshot is dropped while the plain `role` label is kept. */
function withNormalizedRole(session: TerminalSessionConfig): TerminalSessionConfig {
  if (!('roleSnapshot' in session)) return session
  const { roleSnapshot, ...rest } = session
  const normalized = normalizeRoleSnapshot(roleSnapshot)
  return normalized ? { ...rest, role: normalized.name, roleSnapshot: normalized } : rest
}

function normalizeRootOverrides(value: unknown): WorktreeRootOverride[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result: WorktreeRootOverride[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const c = item as Partial<WorktreeRootOverride>
    const target = normalizeTarget(c.target)
    if (!target || typeof c.repoId !== 'string' || !c.repoId) continue
    if (typeof c.root !== 'string' || !c.root) continue
    result.push({ target, repoId: c.repoId, root: c.root })
  }
  return result.length > 0 ? result : undefined
}

export class WorkspaceStorage {
  constructor(private readonly filePath: string) {}

  load(): WorkspaceSnapshot {
    if (!existsSync(this.filePath)) {
      return createDefaultWorkspaceSnapshot()
    }

    try {
      const raw = readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<WorkspaceSnapshot>
      if (!parsed || typeof parsed !== 'object') {
        return createDefaultWorkspaceSnapshot()
      }

      const canvasViewport = normalizeViewport(parsed.canvasViewport)
      const snapshot: WorkspaceSnapshot = {
        version: 1,
        locale: parsed.locale === 'pt-BR' ? 'pt-BR' : 'en-US',
        viewMode: parsed.viewMode === 'canvas' ? 'canvas' : 'tabs',
        sessions: normalizeSessions(parsed.sessions),
        edges: normalizeEdges(parsed.edges),
        recentCwds: Array.isArray(parsed.recentCwds)
          ? parsed.recentCwds.filter((cwd): cwd is string => typeof cwd === 'string')
          : [],
        activeSessionId:
          typeof parsed.activeSessionId === 'string' ? parsed.activeSessionId : undefined,
        mcpAutoWake: typeof parsed.mcpAutoWake === 'boolean' ? parsed.mcpAutoWake : true
      }
      if (canvasViewport) {
        snapshot.canvasViewport = canvasViewport
      }
      const overrides = normalizeRootOverrides(parsed.worktreeRootOverrides)
      if (overrides) {
        snapshot.worktreeRootOverrides = overrides
      }
      return snapshot
    } catch (err) {
      log.warn('storage', 'workspace unreadable, using defaults', undefined, err)
      return createDefaultWorkspaceSnapshot()
    }
  }

  save(snapshot: WorkspaceSnapshot): void {
    const canvasViewport = normalizeViewport(snapshot.canvasViewport)
    const normalized: WorkspaceSnapshot = {
      version: 1,
      locale: snapshot.locale === 'pt-BR' ? 'pt-BR' : 'en-US',
      viewMode: snapshot.viewMode === 'canvas' ? 'canvas' : 'tabs',
      sessions: normalizeSessions(snapshot.sessions),
      edges: normalizeEdges(snapshot.edges),
      recentCwds: Array.isArray(snapshot.recentCwds) ? snapshot.recentCwds.slice(0, 12) : [],
      activeSessionId: snapshot.activeSessionId,
      mcpAutoWake: typeof snapshot.mcpAutoWake === 'boolean' ? snapshot.mcpAutoWake : true
    }
    if (canvasViewport) {
      normalized.canvasViewport = canvasViewport
    }
    const overrides = normalizeRootOverrides(snapshot.worktreeRootOverrides)
    if (overrides) {
      normalized.worktreeRootOverrides = overrides
    }

    try {
      writeJsonAtomic(this.filePath, normalized)
    } catch (err) {
      log.error('storage', 'workspace save failed', undefined, err)
      throw err
    }
  }
}
