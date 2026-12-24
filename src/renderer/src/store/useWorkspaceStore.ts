import {
  connectOrPromoteEdge,
  DEFAULT_CANVAS_NODE_HEIGHT,
  DEFAULT_CANVAS_NODE_WIDTH,
  type EdgeDirectionMode,
  findAvailableCanvasRect,
  MIN_CANVAS_NODE_HEIGHT,
  MIN_CANVAS_NODE_WIDTH,
  reconnectEdgeById,
  removeEdgeById,
  setEdgeDirectionMode,
  updateEdgeLabelById
} from '@renderer/components/Canvas/edge-logic'
import { disposeTerminal } from '@renderer/components/Terminal/terminal-registry'
import type {
  AgentEdge,
  AppLocale,
  CanvasRect,
  CanvasViewport,
  ExecutionTarget,
  HarnessId,
  McpBrokerState,
  RuntimeSessionState,
  SessionGitMetadata,
  SessionGitMetadataEvent,
  SystemCapabilities,
  TerminalSessionConfig,
  UpdateAvailable,
  WindowCloseRequest,
  WorkspaceSnapshot,
  WorktreeProgressEvent,
  WorktreeProvisionResult,
  WorktreeRootOverride
} from '@shared/types'
import { executionTargetKey, WORKTREE_FAILED_ERROR_PREFIX } from '@shared/types'
import { create } from 'zustand'
import { countConnections, needsClosePrompt } from './removal-prompt'
import { afterDismiss } from './update-banner'
import {
  canOfferWorktreeRemoval,
  findLiveSessionsSharingWorktree,
  type WorktreeTeardownFailure
} from './worktree-teardown'

export const AGENT_COLORS = [
  '#38bdf8', // sky
  '#a78bfa', // violet
  '#34d399', // emerald
  '#fbbf24', // amber
  '#fb7185', // rose
  '#22d3ee', // cyan
  '#f97316', // orange
  '#e879f9' // fuchsia
]

export interface SessionRuntime extends RuntimeSessionState {
  hasEverStarted: boolean
  runNonce: number
  /** Latest lines of git's output while the session's worktree is provisioning. */
  provisioningLines?: string[]
}

const PROVISIONING_LINES_KEPT = 5

interface WorkspaceStoreState {
  hydrated: boolean
  locale: AppLocale
  capabilities: SystemCapabilities | null
  sessions: TerminalSessionConfig[]
  edges: AgentEdge[]
  viewMode: 'tabs' | 'canvas'
  canvasViewport: CanvasViewport | null
  sidebarCollapsed: boolean
  activeSessionId: string | null
  recentCwds: string[]
  runtimeById: Record<string, SessionRuntime>
  launcherOpen: boolean
  launcherDefaultHarness: HarnessId
  launcherAddToCanvas: boolean
  launcherCanvasPosition: { x: number; y: number } | null
  settingsOpen: boolean
  canvasFocusRequest: { sessionId: string; nonce: number } | null
  mcpAutoWake: boolean
  worktreeRootOverrides: WorktreeRootOverride[]
  mcpState: McpBrokerState
  /** Latest git snapshot per session, pushed by Main's `GitMetadataCache` (never probed here). */
  gitBySession: Record<string, SessionGitMetadata>
  pulsingEdgeIds: Record<string, number>
  /** Session whose close awaits confirmation: live agent, connections, or worktree choice (B4). */
  closeRequestSessionId: string | null
  /** Connected session whose removal from the Canvas awaits confirmation. Never persisted. */
  canvasRemoveRequestSessionId: string | null
  /** Window close that Main blocked and that awaits confirmation. Never persisted. */
  windowCloseRequest: WindowCloseRequest | null
  updateAvailable: UpdateAvailable | null

  hydrate: () => Promise<void>
  setLocale: (locale: AppLocale) => void
  setViewMode: (viewMode: 'tabs' | 'canvas') => void
  toggleSidebar: () => void
  openLauncher: (
    defaultHarness?: HarnessId,
    options?: { addToCanvas?: boolean; canvasPosition?: { x: number; y: number } }
  ) => void
  closeLauncher: () => void
  openSettings: () => void
  closeSettings: () => void
  setActiveSession: (sessionId: string) => void
  cycleActiveSession: (direction: 1 | -1) => void
  activateSessionByIndex: (zeroBasedIndex: number) => void

  createAndStartSession: (
    draft: Omit<TerminalSessionConfig, 'id' | 'order' | 'canvasRect' | 'createdAt'>,
    options?: { addToCanvas?: boolean; canvasPosition?: { x: number; y: number } }
  ) => Promise<void>
  startSession: (sessionId: string, cols?: number, rows?: number) => Promise<void>
  provisionWorktree: (sessionId: string) => Promise<void>
  cancelWorktreeProvisioning: (sessionId: string) => Promise<void>
  applyWorktreeProgress: (event: WorktreeProgressEvent) => void
  startAllStoppedSessions: () => Promise<void>
  restartSession: (sessionId: string, cols?: number, rows?: number) => Promise<void>
  killSession: (sessionId: string) => Promise<void>
  removeSession: (sessionId: string) => Promise<void>
  /**
   * Closes the session, first asking when its process would be lost (live agent), when it has
   * connections, or when Fofoca created its worktree (removal is never automatic).
   */
  requestCloseSession: (sessionId: string) => Promise<void>
  dismissCloseRequest: () => void
  /** Opt-in: waits for the PTY to exit, removes the worktree (no `--force`, branch kept), then the session. */
  removeSessionAndWorktree: (sessionId: string) => Promise<{ ok: true } | WorktreeTeardownFailure>
  renameSession: (sessionId: string, name: string, role?: string) => void
  reorderSessions: (fromIndex: number, toIndex: number) => void
  addRecentCwd: (cwd: string) => void
  /** P8: remembers (or, with no `root`, forgets) where worktrees of one repository are created. */
  setWorktreeRootOverride: (target: ExecutionTarget, repoId: string, root?: string) => void

  addSessionToCanvas: (sessionId: string, position?: { x: number; y: number }) => void
  removeSessionFromCanvas: (sessionId: string) => void
  /** Removes the node right away, unless it has connections: then asks first. */
  requestRemoveFromCanvas: (sessionId: string) => void
  dismissCanvasRemoveRequest: () => void
  requestWindowClose: (request: WindowCloseRequest) => void
  dismissWindowClose: () => void
  updateSessionCanvasRect: (sessionId: string, patch: Partial<CanvasRect>) => void
  toggleSessionCanvasCollapsed: (sessionId: string) => void
  openSessionInTabs: (sessionId: string) => void
  requestCanvasFocus: (sessionId: string) => void
  setCanvasViewport: (viewport: CanvasViewport) => void
  connectEdge: (
    sourceId: string,
    targetId: string,
    sourceHandle?: string,
    targetHandle?: string
  ) => void
  reconnectEdge: (
    edgeId: string,
    sourceId: string,
    targetId: string,
    sourceHandle?: string,
    targetHandle?: string
  ) => void
  setEdgeDirection: (edgeId: string, mode: EdgeDirectionMode) => void
  updateEdgeLabel: (edgeId: string, label: string) => void
  removeEdge: (edgeId: string) => void

  applyPtyStatus: (
    sessionId: string,
    status: RuntimeSessionState['status'],
    pid?: number,
    lastActivityAt?: number,
    errorMessage?: string
  ) => void
  applyPtyExit: (sessionId: string, exitCode: number, signal?: number) => void
  setMcpAutoWake: (enabled: boolean) => Promise<void>
  /** Soft-resets the given agent sessions (Main re-validates); fire-and-forget, no feedback surface. */
  resetAgentContexts: (sessionIds: string[]) => Promise<void>
  wakeMcpSession: (sessionId: string) => Promise<void>
  applyMcpState: (state: McpBrokerState) => void
  applyGitMetadata: (event: SessionGitMetadataEvent) => void
  triggerEdgeActivity: (edgeId: string) => void
  applyUpdateAvailable: (update: UpdateAvailable | null) => void
  dismissUpdate: () => Promise<void>
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
const edgePulseTimers = new Map<string, ReturnType<typeof setTimeout>>()

function syncMcpTopology(state: WorkspaceStoreState): void {
  if (!state.hydrated) return
  void window.fofoca.mcp.syncTopology(state.sessions, state.edges)
}

function scheduleWorkspaceSave(state: WorkspaceStoreState): void {
  if (!state.hydrated) return
  if (saveTimer) {
    clearTimeout(saveTimer)
  }
  saveTimer = setTimeout(() => {
    const snapshot: WorkspaceSnapshot = {
      version: 1,
      locale: state.locale,
      viewMode: state.viewMode,
      sessions: state.sessions,
      edges: state.edges,
      canvasViewport: state.canvasViewport ?? undefined,
      recentCwds: state.recentCwds,
      activeSessionId: state.activeSessionId ?? undefined,
      mcpAutoWake: state.mcpAutoWake,
      worktreeRootOverrides: state.worktreeRootOverrides
    }
    void window.fofoca.workspace.save(snapshot)
  }, 400)
}

export const useWorkspaceStore = create<WorkspaceStoreState>((set, get) => ({
  hydrated: false,
  locale: 'en-US',
  capabilities: null,
  sessions: [],
  edges: [],
  viewMode: 'tabs',
  canvasViewport: null,
  sidebarCollapsed: false,
  activeSessionId: null,
  recentCwds: [],
  runtimeById: {},
  launcherOpen: false,
  launcherDefaultHarness: 'antigravity',
  launcherAddToCanvas: false,
  launcherCanvasPosition: null,
  settingsOpen: false,
  canvasFocusRequest: null,
  mcpAutoWake: true,
  worktreeRootOverrides: [],
  mcpState: {
    status: 'stopped',
    autoWakeEnabled: true,
    sessions: {}
  },
  gitBySession: {},
  pulsingEdgeIds: {},
  closeRequestSessionId: null,
  canvasRemoveRequestSessionId: null,
  windowCloseRequest: null,
  updateAvailable: null,

  hydrate: async () => {
    const [capabilities, snapshot, mcpState] = await Promise.all([
      window.fofoca.system.getCapabilities(),
      window.fofoca.workspace.load(),
      window.fofoca.mcp.getState()
    ])

    const sortedSessions = [...snapshot.sessions].sort((a, b) => a.order - b.order)
    const sessionIds = new Set(sortedSessions.map((s) => s.id))
    const validEdges = snapshot.edges.filter(
      (e) => e.sourceId !== e.targetId && sessionIds.has(e.sourceId) && sessionIds.has(e.targetId)
    )

    const runtimeById: Record<string, SessionRuntime> = {}
    const stillProvisioning: string[] = []
    for (const s of sortedSessions) {
      runtimeById[s.id] = {
        sessionId: s.id,
        status: 'exited',
        hasEverStarted: false,
        runNonce: 0
      }
      if (s.worktree?.state === 'failed') {
        // Interrupted or failed provisioning: offer "retry" (P12), which provisions again.
        runtimeById[s.id].status = 'error'
        runtimeById[s.id].errorMessage = `${WORKTREE_FAILED_ERROR_PREFIX}interrupted`
      } else if (s.worktree?.state === 'provisioning') {
        // Only after a renderer reload: Main is still provisioning, so join that attempt.
        runtimeById[s.id].status = 'provisioning'
        stillProvisioning.push(s.id)
      }
    }

    const activeId =
      snapshot.activeSessionId && sortedSessions.some((s) => s.id === snapshot.activeSessionId)
        ? snapshot.activeSessionId
        : (sortedSessions[0]?.id ?? null)

    const recentCwds =
      snapshot.recentCwds.length > 0 ? snapshot.recentCwds : [capabilities.defaultCwd]

    const mcpAutoWake = typeof snapshot.mcpAutoWake === 'boolean' ? snapshot.mcpAutoWake : true

    set({
      hydrated: true,
      locale: snapshot.locale === 'pt-BR' ? 'pt-BR' : 'en-US',
      capabilities,
      sessions: sortedSessions,
      edges: validEdges,
      viewMode: snapshot.viewMode === 'canvas' ? 'canvas' : 'tabs',
      canvasViewport: snapshot.canvasViewport ?? null,
      activeSessionId: activeId,
      recentCwds,
      runtimeById,
      mcpAutoWake,
      worktreeRootOverrides: snapshot.worktreeRootOverrides ?? [],
      mcpState
    })

    syncMcpTopology(get())
    for (const sessionId of stillProvisioning) {
      void get().provisionWorktree(sessionId)
    }
  },

  setLocale: (locale) => {
    set({ locale })
    scheduleWorkspaceSave(get())
  },

  setViewMode: (viewMode) => {
    set({ viewMode })
    scheduleWorkspaceSave(get())
  },

  toggleSidebar: () => {
    set((prev) => ({ sidebarCollapsed: !prev.sidebarCollapsed }))
  },

  openLauncher: (defaultHarness = 'antigravity', options) => {
    set({
      launcherOpen: true,
      launcherDefaultHarness: defaultHarness,
      launcherAddToCanvas: options?.addToCanvas ?? false,
      launcherCanvasPosition: options?.canvasPosition ?? null
    })
  },

  closeLauncher: () => {
    set({
      launcherOpen: false,
      launcherAddToCanvas: false,
      launcherCanvasPosition: null
    })
  },

  openSettings: () => {
    set({ settingsOpen: true })
  },

  closeSettings: () => {
    set({ settingsOpen: false })
  },

  setActiveSession: (sessionId) => {
    set({ activeSessionId: sessionId })
    scheduleWorkspaceSave(get())
  },

  cycleActiveSession: (direction) => {
    const { sessions, activeSessionId } = get()
    if (sessions.length <= 1) return
    const currentIndex = sessions.findIndex((s) => s.id === activeSessionId)
    const baseIndex = currentIndex === -1 ? 0 : currentIndex
    const nextIndex = (baseIndex + direction + sessions.length) % sessions.length
    set({ activeSessionId: sessions[nextIndex].id })
    scheduleWorkspaceSave(get())
  },

  activateSessionByIndex: (zeroBasedIndex) => {
    const { sessions } = get()
    const target = sessions[zeroBasedIndex]
    if (!target) return
    set({ activeSessionId: target.id })
    scheduleWorkspaceSave(get())
  },

  createAndStartSession: async (draft, options) => {
    const state = get()
    const id = crypto.randomUUID()
    const order = state.sessions.length
    const addToCanvas = options?.addToCanvas ?? false
    const canvasSessions = state.sessions.filter((s) => s.inCanvas)
    const canvasRect = findAvailableCanvasRect(canvasSessions, options?.canvasPosition)

    const session: TerminalSessionConfig = {
      ...draft,
      id,
      order,
      canvasRect,
      inCanvas: addToCanvas,
      canvasCollapsed: false,
      createdAt: Date.now()
    }

    const updatedRecent = [
      session.cwd,
      ...state.recentCwds.filter((item) => item !== session.cwd)
    ].slice(0, 12)

    set((prev) => ({
      sessions: [...prev.sessions, session],
      activeSessionId: session.id,
      recentCwds: updatedRecent,
      launcherOpen: false,
      launcherAddToCanvas: false,
      launcherCanvasPosition: null,
      canvasFocusRequest: addToCanvas
        ? { sessionId: session.id, nonce: Date.now() }
        : prev.canvasFocusRequest,
      runtimeById: {
        ...prev.runtimeById,
        [session.id]: {
          sessionId: session.id,
          status: session.worktree?.state === 'provisioning' ? 'provisioning' : 'starting',
          hasEverStarted: true,
          runNonce: 0
        }
      }
    }))

    syncMcpTopology(get())
    scheduleWorkspaceSave(get())
    if (session.worktree?.state === 'provisioning') {
      // P3: the node exists right away; the PTY is spawned only once the worktree is ready.
      await get().provisionWorktree(session.id)
      return
    }
    await get().startSession(session.id)
  },

  startSession: async (sessionId, cols = 120, rows = 32) => {
    const session = get().sessions.find((s) => s.id === sessionId)
    if (!session) return
    if (session.worktree && session.worktree.state !== 'ready') {
      // A PTY never starts in a worktree that is not ready; "start" on a failed one is "retry".
      if (session.worktree.state === 'failed') await get().provisionWorktree(sessionId)
      return
    }

    set((prev) => {
      const existing = prev.runtimeById[sessionId]
      return {
        runtimeById: {
          ...prev.runtimeById,
          [sessionId]: {
            sessionId,
            status: 'starting',
            hasEverStarted: true,
            runNonce: (existing?.runNonce ?? 0) + 1
          }
        }
      }
    })

    try {
      const { pid } = await window.fofoca.pty.spawn(session, cols, rows)
      set((prev) => ({
        runtimeById: {
          ...prev.runtimeById,
          [sessionId]: {
            ...(prev.runtimeById[sessionId] ?? {
              sessionId,
              hasEverStarted: true,
              runNonce: 1
            }),
            status: 'idle',
            pid,
            lastActivityAt: Date.now()
          }
        }
      }))
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      set((prev) => ({
        runtimeById: {
          ...prev.runtimeById,
          [sessionId]: {
            ...(prev.runtimeById[sessionId] ?? {
              sessionId,
              hasEverStarted: true,
              runNonce: 1
            }),
            status: 'error',
            errorMessage: message
          }
        }
      }))
    }
  },

  provisionWorktree: async (sessionId) => {
    const session = get().sessions.find((s) => s.id === sessionId)
    const worktree = session?.worktree
    if (!session || !worktree || worktree.state === 'ready') return
    const repoToplevel = worktree.repoToplevel
    const isRetry = worktree.state === 'failed'

    const setRuntime = (patch: Partial<SessionRuntime>): void => {
      set((prev) => {
        const current = prev.runtimeById[sessionId]
        if (!current) return prev
        return { runtimeById: { ...prev.runtimeById, [sessionId]: { ...current, ...patch } } }
      })
    }
    const setWorktreeState = (next: TerminalSessionConfig['worktree']): void => {
      set((prev) => ({
        sessions: prev.sessions.map((s) => (s.id === sessionId ? { ...s, worktree: next } : s))
      }))
      scheduleWorkspaceSave(get())
    }

    if (isRetry) setWorktreeState({ ...worktree, state: 'provisioning' })
    setRuntime({
      status: 'provisioning',
      hasEverStarted: true,
      errorMessage: undefined,
      provisioningLines: []
    })

    const result: WorktreeProvisionResult = repoToplevel
      ? await window.fofoca.worktree.provision({
          sessionId,
          target: session.target,
          repoToplevel,
          path: worktree.path,
          branch: worktree.branch,
          baseRef: worktree.baseRef,
          reuseExistingBranch: isRetry
        })
      : { ok: false, reason: 'invalid-request' }

    // The session may have been removed (and its provisioning cancelled) meanwhile.
    const current = get().sessions.find((s) => s.id === sessionId)
    if (!current?.worktree) return

    if (result.ok) {
      set((prev) => ({
        sessions: prev.sessions.map((s) =>
          s.id === sessionId ? { ...s, cwd: result.worktree.path, worktree: result.worktree } : s
        )
      }))
      scheduleWorkspaceSave(get())
      setRuntime({ provisioningLines: undefined })
      await get().startSession(sessionId)
      return
    }

    setWorktreeState({ ...current.worktree, state: 'failed' })
    setRuntime({
      status: 'error',
      errorMessage: `${WORKTREE_FAILED_ERROR_PREFIX}${result.reason}${
        result.message ? `\n${result.message}` : ''
      }`
    })
  },

  cancelWorktreeProvisioning: async (sessionId) => {
    await window.fofoca.worktree.cancel(sessionId)
  },

  applyWorktreeProgress: (event) => {
    if (!event.line) return
    const line = event.line
    set((prev) => {
      const current = prev.runtimeById[event.sessionId]
      if (current?.status !== 'provisioning') return prev
      const lines = [...(current.provisioningLines ?? []), line].slice(-PROVISIONING_LINES_KEPT)
      return {
        runtimeById: {
          ...prev.runtimeById,
          [event.sessionId]: { ...current, provisioningLines: lines }
        }
      }
    })
  },

  startAllStoppedSessions: async () => {
    const { sessions, runtimeById, startSession } = get()
    for (const s of sessions) {
      const rt = runtimeById[s.id]
      // Retrying a worktree provisioning is an explicit per-session action, not "start all".
      if (s.worktree && s.worktree.state !== 'ready') continue
      if (!rt || rt.status === 'exited' || rt.status === 'error') {
        await startSession(s.id)
      }
    }
  },

  restartSession: async (sessionId, cols = 120, rows = 32) => {
    await window.fofoca.pty.kill(sessionId)
    await get().startSession(sessionId, cols, rows)
  },

  killSession: async (sessionId) => {
    await window.fofoca.pty.kill(sessionId)
    set((prev) => ({
      runtimeById: {
        ...prev.runtimeById,
        [sessionId]: {
          ...(prev.runtimeById[sessionId] ?? {
            sessionId,
            hasEverStarted: true,
            runNonce: 1
          }),
          status: 'exited',
          exitCode: 0
        }
      }
    }))
  },

  removeSession: async (sessionId) => {
    const worktree = get().sessions.find((s) => s.id === sessionId)?.worktree
    if (worktree?.state === 'provisioning') {
      // Kills `git worktree add` and runs the P5 cleanup before the node disappears.
      await window.fofoca.worktree.cancel(sessionId)
    }
    disposeTerminal(sessionId)
    await window.fofoca.pty.kill(sessionId)

    set((prev) => {
      const idx = prev.sessions.findIndex((s) => s.id === sessionId)
      const remaining = prev.sessions
        .filter((s) => s.id !== sessionId)
        .map((s, order) => ({ ...s, order }))

      let nextActive = prev.activeSessionId
      if (prev.activeSessionId === sessionId) {
        const fallback = remaining[Math.min(idx, remaining.length - 1)]
        nextActive = fallback?.id ?? null
      }

      const nextRuntime = { ...prev.runtimeById }
      delete nextRuntime[sessionId]

      return {
        sessions: remaining,
        edges: prev.edges.filter((e) => e.sourceId !== sessionId && e.targetId !== sessionId),
        activeSessionId: nextActive,
        runtimeById: nextRuntime
      }
    })

    syncMcpTopology(get())
    scheduleWorkspaceSave(get())
  },

  requestCloseSession: async (sessionId) => {
    const session = get().sessions.find((s) => s.id === sessionId)
    const status = get().runtimeById[sessionId]?.status
    if (needsClosePrompt(session, status, countConnections(get().edges, sessionId))) {
      set({ closeRequestSessionId: sessionId })
      return
    }
    await get().removeSession(sessionId)
  },

  dismissCloseRequest: () => set({ closeRequestSessionId: null }),

  removeSessionAndWorktree: async (sessionId) => {
    const { sessions, runtimeById } = get()
    const session = sessions.find((s) => s.id === sessionId)
    const worktree = session?.worktree
    if (!session || !worktree || !canOfferWorktreeRemoval(session)) {
      return { ok: false, reason: 'not-removable' }
    }

    const sharing = findLiveSessionsSharingWorktree(sessions, runtimeById, sessionId)
    if (sharing.length > 0) {
      return {
        ok: false,
        reason: 'in-use',
        sessions: sharing.map((s) => ({ id: s.id, name: s.name }))
      }
    }

    const result = await window.fofoca.worktree.remove({
      sessionId,
      target: session.target,
      repoToplevel: worktree.repoToplevel ?? '',
      path: worktree.path
    })
    if (result.ok) {
      set({ closeRequestSessionId: null })
      await get().removeSession(sessionId)
      return { ok: true }
    }

    // Main killed the PTY before git refused: reflect it, but keep the session and the worktree.
    const ptyWasStopped =
      result.reason !== 'session-not-exited' &&
      result.reason !== 'invalid-request' &&
      result.reason !== 'provisioning'
    if (ptyWasStopped) {
      set((prev) => ({
        runtimeById: {
          ...prev.runtimeById,
          [sessionId]: {
            ...(prev.runtimeById[sessionId] ?? { sessionId, hasEverStarted: true, runNonce: 1 }),
            status: 'exited',
            exitCode: 0
          }
        }
      }))
    }
    return result
  },

  renameSession: (sessionId, name, role) => {
    const trimmed = name.trim()
    if (!trimmed) return
    set((prev) => ({
      sessions: prev.sessions.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              name: trimmed,
              role: role !== undefined ? role.trim() || undefined : s.role
            }
          : s
      )
    }))
    syncMcpTopology(get())
    scheduleWorkspaceSave(get())
  },

  reorderSessions: (fromIndex, toIndex) => {
    if (fromIndex === toIndex) return
    set((prev) => {
      const next = [...prev.sessions]
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= next.length || toIndex >= next.length) {
        return prev
      }
      const [moved] = next.splice(fromIndex, 1)
      next.splice(toIndex, 0, moved)
      return {
        sessions: next.map((s, order) => ({ ...s, order }))
      }
    })
    syncMcpTopology(get())
    scheduleWorkspaceSave(get())
  },

  addRecentCwd: (cwd) => {
    const trimmed = cwd.trim()
    if (!trimmed) return
    set((prev) => ({
      recentCwds: [trimmed, ...prev.recentCwds.filter((item) => item !== trimmed)].slice(0, 12)
    }))
    scheduleWorkspaceSave(get())
  },

  setWorktreeRootOverride: (target, repoId, root) => {
    const trimmed = root?.trim()
    set((prev) => {
      const others = prev.worktreeRootOverrides.filter(
        (o) => !(o.repoId === repoId && executionTargetKey(o.target) === executionTargetKey(target))
      )
      return {
        worktreeRootOverrides: trimmed ? [...others, { target, repoId, root: trimmed }] : others
      }
    })
    scheduleWorkspaceSave(get())
  },

  addSessionToCanvas: (sessionId, position) => {
    const state = get()
    const target = state.sessions.find((s) => s.id === sessionId)
    if (!target) return

    if (target.inCanvas) {
      if (position) {
        set((prev) => ({
          activeSessionId: sessionId,
          sessions: prev.sessions.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  canvasRect: {
                    ...s.canvasRect,
                    x: Math.round(position.x),
                    y: Math.round(position.y)
                  }
                }
              : s
          )
        }))
        scheduleWorkspaceSave(get())
      } else {
        get().requestCanvasFocus(sessionId)
      }
      return
    }

    const existingCanvasSessions = state.sessions.filter((s) => s.inCanvas)
    const width =
      target.canvasRect?.width && target.canvasRect.width >= MIN_CANVAS_NODE_WIDTH
        ? target.canvasRect.width
        : DEFAULT_CANVAS_NODE_WIDTH
    const height =
      target.canvasRect?.height && target.canvasRect.height >= MIN_CANVAS_NODE_HEIGHT
        ? target.canvasRect.height
        : DEFAULT_CANVAS_NODE_HEIGHT
    const nextRect = findAvailableCanvasRect(existingCanvasSessions, position, width, height)

    set((prev) => ({
      activeSessionId: sessionId,
      canvasFocusRequest: { sessionId, nonce: Date.now() },
      sessions: prev.sessions.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              inCanvas: true,
              canvasCollapsed: false,
              canvasRect: nextRect
            }
          : s
      )
    }))
    scheduleWorkspaceSave(get())
  },

  removeSessionFromCanvas: (sessionId) => {
    set((prev) => ({
      sessions: prev.sessions.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              inCanvas: false
            }
          : s
      ),
      edges: prev.edges.filter((e) => e.sourceId !== sessionId && e.targetId !== sessionId)
    }))
    syncMcpTopology(get())
    scheduleWorkspaceSave(get())
  },

  requestRemoveFromCanvas: (sessionId) => {
    if (countConnections(get().edges, sessionId) > 0) {
      set({ canvasRemoveRequestSessionId: sessionId })
      return
    }
    get().removeSessionFromCanvas(sessionId)
  },

  dismissCanvasRemoveRequest: () => set({ canvasRemoveRequestSessionId: null }),

  requestWindowClose: (windowCloseRequest) => set({ windowCloseRequest }),

  dismissWindowClose: () => set({ windowCloseRequest: null }),

  updateSessionCanvasRect: (sessionId, patch) => {
    set((prev) => ({
      sessions: prev.sessions.map((s) => {
        if (s.id !== sessionId) return s
        return {
          ...s,
          canvasRect: {
            x: patch.x !== undefined ? Math.round(patch.x) : s.canvasRect.x,
            y: patch.y !== undefined ? Math.round(patch.y) : s.canvasRect.y,
            width:
              patch.width !== undefined
                ? Math.max(MIN_CANVAS_NODE_WIDTH, Math.round(patch.width))
                : s.canvasRect.width,
            height:
              patch.height !== undefined
                ? Math.max(MIN_CANVAS_NODE_HEIGHT, Math.round(patch.height))
                : s.canvasRect.height
          }
        }
      })
    }))
    scheduleWorkspaceSave(get())
  },

  toggleSessionCanvasCollapsed: (sessionId) => {
    set((prev) => ({
      sessions: prev.sessions.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              canvasCollapsed: !s.canvasCollapsed
            }
          : s
      )
    }))
    scheduleWorkspaceSave(get())
  },

  openSessionInTabs: (sessionId) => {
    set({
      activeSessionId: sessionId,
      viewMode: 'tabs'
    })
    scheduleWorkspaceSave(get())
  },

  requestCanvasFocus: (sessionId) => {
    set({
      activeSessionId: sessionId,
      canvasFocusRequest: { sessionId, nonce: Date.now() }
    })
  },

  setCanvasViewport: (canvasViewport) => {
    set({ canvasViewport })
    scheduleWorkspaceSave(get())
  },

  connectEdge: (sourceId, targetId, sourceHandle, targetHandle) => {
    set((prev) => ({
      edges: connectOrPromoteEdge(prev.edges, { sourceId, targetId, sourceHandle, targetHandle })
    }))
    syncMcpTopology(get())
    scheduleWorkspaceSave(get())
  },

  reconnectEdge: (edgeId, sourceId, targetId, sourceHandle, targetHandle) => {
    set((prev) => ({
      edges: reconnectEdgeById(prev.edges, edgeId, {
        sourceId,
        targetId,
        sourceHandle,
        targetHandle
      })
    }))
    syncMcpTopology(get())
    scheduleWorkspaceSave(get())
  },

  setEdgeDirection: (edgeId, mode) => {
    set((prev) => ({
      edges: setEdgeDirectionMode(prev.edges, edgeId, mode)
    }))
    syncMcpTopology(get())
    scheduleWorkspaceSave(get())
  },

  updateEdgeLabel: (edgeId, label) => {
    set((prev) => ({
      edges: updateEdgeLabelById(prev.edges, edgeId, label)
    }))
    syncMcpTopology(get())
    scheduleWorkspaceSave(get())
  },

  removeEdge: (edgeId) => {
    set((prev) => ({
      edges: removeEdgeById(prev.edges, edgeId)
    }))
    syncMcpTopology(get())
    scheduleWorkspaceSave(get())
  },

  applyPtyStatus: (sessionId, status, pid, lastActivityAt, errorMessage) => {
    set((prev) => {
      const current = prev.runtimeById[sessionId]
      if (!current) return prev
      return {
        runtimeById: {
          ...prev.runtimeById,
          [sessionId]: {
            ...current,
            status,
            pid: pid ?? current.pid,
            lastActivityAt: lastActivityAt ?? current.lastActivityAt,
            errorMessage
          }
        }
      }
    })
  },

  applyPtyExit: (sessionId, exitCode, signal) => {
    set((prev) => {
      const current = prev.runtimeById[sessionId]
      if (!current) return prev
      return {
        runtimeById: {
          ...prev.runtimeById,
          [sessionId]: {
            ...current,
            status: 'exited',
            exitCode,
            signal,
            lastActivityAt: Date.now()
          }
        }
      }
    })
  },

  setMcpAutoWake: async (enabled) => {
    const nextState = await window.fofoca.mcp.setAutoWake(enabled)
    set({
      mcpAutoWake: nextState.autoWakeEnabled,
      mcpState: nextState
    })
    scheduleWorkspaceSave(get())
  },

  wakeMcpSession: async (sessionId) => {
    await window.fofoca.mcp.wakeSession(sessionId)
  },

  resetAgentContexts: async (sessionIds) => {
    try {
      await window.fofoca.mcp.resetContext(sessionIds)
    } catch (err) {
      console.error('[Fofoca] Context reset failed:', err)
    }
  },

  applyMcpState: (mcpState) => {
    set({
      mcpState,
      mcpAutoWake: mcpState.autoWakeEnabled
    })
  },

  applyUpdateAvailable: (update) => {
    set({ updateAvailable: update })
  },

  dismissUpdate: async () => {
    const current = get().updateAvailable
    if (!current) return
    const version = current.latestVersion
    set((prev) => ({ updateAvailable: afterDismiss(prev.updateAvailable, version) }))
    try {
      await window.fofoca.update.dismiss(version)
    } catch (err) {
      console.warn('Failed to persist dismissed update version:', err)
    }
  },

  applyGitMetadata: ({ sessionId, metadata }) => {
    set((prev) => {
      if (!metadata) {
        if (!(sessionId in prev.gitBySession)) return prev
        const { [sessionId]: _removed, ...rest } = prev.gitBySession
        return { gitBySession: rest }
      }
      return { gitBySession: { ...prev.gitBySession, [sessionId]: metadata } }
    })
  },

  triggerEdgeActivity: (edgeId) => {
    const existingTimer = edgePulseTimers.get(edgeId)
    if (existingTimer) {
      clearTimeout(existingTimer)
    }

    const pulseToken = Date.now() + Math.random()
    set((prev) => ({
      pulsingEdgeIds: {
        ...prev.pulsingEdgeIds,
        [edgeId]: pulseToken
      }
    }))

    const timer = setTimeout(() => {
      edgePulseTimers.delete(edgeId)
      set((prev) => {
        if (prev.pulsingEdgeIds[edgeId] !== pulseToken) {
          return prev
        }
        const next = { ...prev.pulsingEdgeIds }
        delete next[edgeId]
        return { pulsingEdgeIds: next }
      })
    }, 1500)

    edgePulseTimers.set(edgeId, timer)
  }
}))
