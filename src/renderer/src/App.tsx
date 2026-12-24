import { Bot, Plus, Sparkles, Terminal as TerminalIcon } from 'lucide-react'
import type React from 'react'
import { useEffect } from 'react'
import { CanvasView } from './components/Canvas/CanvasView'
import { CloseSessionDialog } from './components/Dialogs/CloseSessionDialog'
import { RemoveFromCanvasDialog } from './components/Dialogs/RemoveFromCanvasDialog'
import { WindowCloseDialog } from './components/Dialogs/WindowCloseDialog'
import { NewInstanceModal } from './components/Launcher/NewInstanceModal'
import { SettingsDialog } from './components/Settings/SettingsDialog'
import { VerticalTabsSidebar } from './components/Sidebar/VerticalTabsSidebar'
import { StatusBar } from './components/StatusBar/StatusBar'
import { TerminalPane } from './components/Terminal/TerminalPane'
import { TitleBar } from './components/TitleBar/TitleBar'
import { UpdateBanner } from './components/UpdateBanner/UpdateBanner'
import { useT } from './i18n'
import { IS_MAC } from './platform'
import { useWorkspaceStore } from './store/useWorkspaceStore'

/** Ctrl/Cmd+W, which Electron's default menu would otherwise turn into "close window". */
function isCloseShortcut(e: KeyboardEvent): boolean {
  const mod = IS_MAC ? e.metaKey : e.ctrlKey
  return mod && !e.shiftKey && e.key.toLowerCase() === 'w'
}

export function App(): React.JSX.Element {
  const { t } = useT()
  const hydrated = useWorkspaceStore((s) => s.hydrated)
  const sessions = useWorkspaceStore((s) => s.sessions)
  const viewMode = useWorkspaceStore((s) => s.viewMode)
  const activeSessionId = useWorkspaceStore((s) => s.activeSessionId)
  const launcherOpen = useWorkspaceStore((s) => s.launcherOpen)
  const settingsOpen = useWorkspaceStore((s) => s.settingsOpen)
  // Checks that the session still exists, so a stale request id never blocks shortcuts.
  const promptOpen = useWorkspaceStore(
    (s) =>
      s.windowCloseRequest !== null ||
      s.sessions.some(
        (x) => x.id === s.closeRequestSessionId || x.id === s.canvasRemoveRequestSessionId
      )
  )
  const requestWindowClose = useWorkspaceStore((s) => s.requestWindowClose)
  const hydrate = useWorkspaceStore((s) => s.hydrate)
  const openLauncher = useWorkspaceStore((s) => s.openLauncher)
  const requestCloseSession = useWorkspaceStore((s) => s.requestCloseSession)
  const cycleActiveSession = useWorkspaceStore((s) => s.cycleActiveSession)
  const activateSessionByIndex = useWorkspaceStore((s) => s.activateSessionByIndex)
  const requestCanvasFocus = useWorkspaceStore((s) => s.requestCanvasFocus)
  const applyPtyStatus = useWorkspaceStore((s) => s.applyPtyStatus)
  const applyPtyExit = useWorkspaceStore((s) => s.applyPtyExit)
  const applyMcpState = useWorkspaceStore((s) => s.applyMcpState)
  const triggerEdgeActivity = useWorkspaceStore((s) => s.triggerEdgeActivity)
  const applyWorktreeProgress = useWorkspaceStore((s) => s.applyWorktreeProgress)
  const applyGitMetadata = useWorkspaceStore((s) => s.applyGitMetadata)
  const applyUpdateAvailable = useWorkspaceStore((s) => s.applyUpdateAvailable)

  // Hydrate capabilities + workspace & subscribe to Main Process PTY & MCP lifecycle events
  useEffect(() => {
    void hydrate()

    const unsubStatus = window.fofoca.pty.onStatus((ev) => {
      applyPtyStatus(ev.sessionId, ev.status, ev.pid, ev.lastActivityAt, ev.errorMessage)
    })

    const unsubWindowClose = window.fofoca.window.onCloseRequested(requestWindowClose)

    const unsubExit = window.fofoca.pty.onExit((ev) => {
      applyPtyExit(ev.sessionId, ev.exitCode, ev.signal)
    })

    const unsubMcpState = window.fofoca.mcp.onStateChanged((state) => {
      applyMcpState(state)
    })

    const unsubEdgeActivity = window.fofoca.mcp.onEdgeActivity((ev) => {
      triggerEdgeActivity(ev.edgeId)
    })

    const unsubGitMetadata = window.fofoca.mcp.onGitMetadata((ev) => {
      applyGitMetadata(ev)
    })

    let disposed = false
    const unsubUpdateAvailable = window.fofoca.update.onAvailable(applyUpdateAvailable)
    void window.fofoca.update.getState().then((u) => {
      if (!disposed && u) applyUpdateAvailable(u)
    })

    const unsubWorktreeProgress = window.fofoca.worktree.onProgress((ev) => {
      applyWorktreeProgress(ev)
    })

    return () => {
      disposed = true
      unsubStatus()
      unsubExit()
      unsubWindowClose()
      unsubMcpState()
      unsubEdgeActivity()
      unsubGitMetadata()
      unsubUpdateAvailable()
      unsubWorktreeProgress()
    }
  }, [
    hydrate,
    applyPtyStatus,
    applyPtyExit,
    applyMcpState,
    triggerEdgeActivity,
    applyGitMetadata,
    applyUpdateAvailable,
    applyWorktreeProgress,
    requestWindowClose
  ])

  // Capture phase: rename and label inputs stop propagation, which would let the window close.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!isCloseShortcut(e)) return
      if (promptOpen || (viewMode === 'canvas' && !launcherOpen && !settingsOpen)) {
        e.preventDefault()
      }
    }

    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [promptOpen, viewMode, launcherOpen, settingsOpen])

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      // A shortcut must not retarget the prompt or move focus behind it.
      if (promptOpen) return

      const mod = IS_MAC ? e.metaKey : e.ctrlKey
      const key = e.key.toLowerCase()

      if (mod && !e.shiftKey && key === 'n') {
        e.preventDefault()
        openLauncher('antigravity', { addToCanvas: viewMode === 'canvas' })
        return
      }

      if (launcherOpen || settingsOpen) return

      if (isCloseShortcut(e)) {
        if (viewMode === 'tabs' && activeSessionId) {
          e.preventDefault()
          void requestCloseSession(activeSessionId)
        }
        return
      }

      if (mod && !e.shiftKey && /^[1-9]$/.test(key)) {
        e.preventDefault()
        const idx = Number(key) - 1
        activateSessionByIndex(idx)
        const target = sessions[idx]
        if (viewMode === 'canvas' && target?.inCanvas) {
          requestCanvasFocus(target.id)
        }
        return
      }

      if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault()
        cycleActiveSession(e.shiftKey ? -1 : 1)
        const nextActive = useWorkspaceStore.getState().activeSessionId
        const target = sessions.find((s) => s.id === nextActive)
        if (viewMode === 'canvas' && target?.inCanvas) {
          requestCanvasFocus(target.id)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    promptOpen,
    launcherOpen,
    settingsOpen,
    viewMode,
    sessions,
    activeSessionId,
    openLauncher,
    requestCloseSession,
    activateSessionByIndex,
    cycleActiveSession,
    requestCanvasFocus
  ])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0b0e14] text-slate-100">
      <TitleBar />
      <UpdateBanner />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <VerticalTabsSidebar />

        <main className="relative min-w-0 flex-1 bg-[#0b0e14]">
          {!hydrated ? (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">
              {t('app.loading')}
            </div>
          ) : viewMode === 'canvas' ? (
            <CanvasView />
          ) : sessions.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-6 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
                <Bot className="h-7 w-7" />
              </div>
              <h1 className="text-xl font-semibold tracking-tight text-slate-100">
                {t('app.heroTitle')}
              </h1>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-400">
                {t('app.heroDescription')}
              </p>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => openLauncher('antigravity')}
                  className="flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
                >
                  <Plus className="h-4 w-4" />
                  <span>{t('app.newAntigravity')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openLauncher('claude-code')}
                  className="flex items-center gap-2 rounded-lg border border-orange-500/50 bg-orange-500/15 px-4 py-2.5 text-xs font-semibold text-orange-200 transition hover:bg-orange-500/25"
                >
                  <Sparkles className="h-4 w-4 text-orange-400" />
                  <span>{t('app.newClaudeCode')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openLauncher('shell')}
                  className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/70 px-4 py-2.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
                >
                  <TerminalIcon className="h-4 w-4" />
                  <span>{t('app.newTerminal')}</span>
                </button>
              </div>
            </div>
          ) : (
            sessions.map((session) => (
              <TerminalPane
                key={session.id}
                session={session}
                isActive={viewMode === 'tabs' && session.id === activeSessionId}
              />
            ))
          )}
        </main>
      </div>

      <StatusBar />
      <NewInstanceModal />
      <CloseSessionDialog />
      <RemoveFromCanvasDialog />
      <SettingsDialog />
      <WindowCloseDialog />
    </div>
  )
}

export default App
