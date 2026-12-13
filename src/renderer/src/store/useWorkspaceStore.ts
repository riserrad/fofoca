import type {
  AgentEdge,
  AppLocale,
  HarnessId,
  RuntimeSessionState,
  SystemCapabilities,
  TerminalSessionConfig,
  WorkspaceSnapshot
} from '@shared/types'
import { create } from 'zustand'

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
}

interface WorkspaceStoreState {
  hydrated: boolean
  locale: AppLocale
  capabilities: SystemCapabilities | null
  sessions: TerminalSessionConfig[]
  edges: AgentEdge[]
  viewMode: 'tabs' | 'canvas'
  activeSessionId: string | null
  recentCwds: string[]
  runtimeById: Record<string, SessionRuntime>
  launcherOpen: boolean
  launcherDefaultHarness: HarnessId

  hydrate: () => Promise<void>
  setLocale: (locale: AppLocale) => void
  openLauncher: (defaultHarness?: HarnessId) => void
  closeLauncher: () => void
  setActiveSession: (sessionId: string) => void
  cycleActiveSession: (direction: 1 | -1) => void
  activateSessionByIndex: (zeroBasedIndex: number) => void

  createAndStartSession: (
    draft: Omit<TerminalSessionConfig, 'id' | 'order' | 'canvasRect' | 'createdAt'>
  ) => Promise<void>
  startSession: (sessionId: string, cols?: number, rows?: number) => Promise<void>
  startAllStoppedSessions: () => Promise<void>
  restartSession: (sessionId: string, cols?: number, rows?: number) => Promise<void>
  killSession: (sessionId: string) => Promise<void>
  removeSession: (sessionId: string) => Promise<void>
  renameSession: (sessionId: string, name: string, role?: string) => void
  reorderSessions: (fromIndex: number, toIndex: number) => void
  addRecentCwd: (cwd: string) => void

  applyPtyStatus: (
    sessionId: string,
    status: RuntimeSessionState['status'],
    pid?: number,
    lastActivityAt?: number,
    errorMessage?: string
  ) => void
  applyPtyExit: (sessionId: string, exitCode: number, signal?: number) => void
}

let saveTimer: ReturnType<typeof setTimeout> | null = null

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
      recentCwds: state.recentCwds,
      activeSessionId: state.activeSessionId ?? undefined
    }
    void window.fofoca.workspace.save(snapshot)
  }, 400)
}

function nextCanvasRect(index: number): TerminalSessionConfig['canvasRect'] {
  const col = index % 3
  const row = Math.floor(index / 3)
  return {
    x: 48 + col * 520,
    y: 48 + row * 400,
    width: 480,
    height: 360
  }
}

export const useWorkspaceStore = create<WorkspaceStoreState>((set, get) => ({
  hydrated: false,
  locale: 'en-US',
  capabilities: null,
  sessions: [],
  edges: [],
  viewMode: 'tabs',
  activeSessionId: null,
  recentCwds: [],
  runtimeById: {},
  launcherOpen: false,
  launcherDefaultHarness: 'antigravity',

  hydrate: async () => {
    const [capabilities, snapshot] = await Promise.all([
      window.fofoca.system.getCapabilities(),
      window.fofoca.workspace.load()
    ])

    const sortedSessions = [...snapshot.sessions].sort((a, b) => a.order - b.order)
    const runtimeById: Record<string, SessionRuntime> = {}
    for (const s of sortedSessions) {
      runtimeById[s.id] = {
        sessionId: s.id,
        status: 'exited',
        hasEverStarted: false,
        runNonce: 0
      }
    }

    const activeId =
      snapshot.activeSessionId && sortedSessions.some((s) => s.id === snapshot.activeSessionId)
        ? snapshot.activeSessionId
        : (sortedSessions[0]?.id ?? null)

    const recentCwds =
      snapshot.recentCwds.length > 0 ? snapshot.recentCwds : [capabilities.defaultCwd]

    set({
      hydrated: true,
      locale: snapshot.locale === 'pt-BR' ? 'pt-BR' : 'en-US',
      capabilities,
      sessions: sortedSessions,
      edges: snapshot.edges,
      viewMode: 'tabs',
      activeSessionId: activeId,
      recentCwds,
      runtimeById
    })
  },

  setLocale: (locale) => {
    set({ locale })
    scheduleWorkspaceSave(get())
  },

  openLauncher: (defaultHarness = 'antigravity') => {
    set({ launcherOpen: true, launcherDefaultHarness: defaultHarness })
  },

  closeLauncher: () => {
    set({ launcherOpen: false })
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

  createAndStartSession: async (draft) => {
    const state = get()
    const id = crypto.randomUUID()
    const order = state.sessions.length
    const session: TerminalSessionConfig = {
      ...draft,
      id,
      order,
      canvasRect: nextCanvasRect(order),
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
      runtimeById: {
        ...prev.runtimeById,
        [session.id]: {
          sessionId: session.id,
          status: 'starting',
          hasEverStarted: true,
          runNonce: 0
        }
      }
    }))

    scheduleWorkspaceSave(get())
    await get().startSession(session.id)
  },

  startSession: async (sessionId, cols = 120, rows = 32) => {
    const session = get().sessions.find((s) => s.id === sessionId)
    if (!session) return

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

  startAllStoppedSessions: async () => {
    const { sessions, runtimeById, startSession } = get()
    for (const s of sessions) {
      const rt = runtimeById[s.id]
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

    scheduleWorkspaceSave(get())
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
  }
}))
