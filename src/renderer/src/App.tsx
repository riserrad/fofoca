import { Bot, Plus, Terminal as TerminalIcon } from 'lucide-react'
import type React from 'react'
import { useEffect } from 'react'
import { NewInstanceModal } from './components/Launcher/NewInstanceModal'
import { VerticalTabsSidebar } from './components/Sidebar/VerticalTabsSidebar'
import { StatusBar } from './components/StatusBar/StatusBar'
import { TerminalPane } from './components/Terminal/TerminalPane'
import { useT } from './i18n'
import { useWorkspaceStore } from './store/useWorkspaceStore'

export function App(): React.JSX.Element {
  const { t } = useT()
  const hydrated = useWorkspaceStore((s) => s.hydrated)
  const sessions = useWorkspaceStore((s) => s.sessions)
  const activeSessionId = useWorkspaceStore((s) => s.activeSessionId)
  const launcherOpen = useWorkspaceStore((s) => s.launcherOpen)
  const hydrate = useWorkspaceStore((s) => s.hydrate)
  const openLauncher = useWorkspaceStore((s) => s.openLauncher)
  const removeSession = useWorkspaceStore((s) => s.removeSession)
  const cycleActiveSession = useWorkspaceStore((s) => s.cycleActiveSession)
  const activateSessionByIndex = useWorkspaceStore((s) => s.activateSessionByIndex)
  const applyPtyStatus = useWorkspaceStore((s) => s.applyPtyStatus)
  const applyPtyExit = useWorkspaceStore((s) => s.applyPtyExit)

  // Hydrate capabilities + workspace & subscribe to Main Process PTY lifecycle events
  useEffect(() => {
    void hydrate()

    const unsubStatus = window.fofoca.pty.onStatus((ev) => {
      applyPtyStatus(ev.sessionId, ev.status, ev.pid, ev.lastActivityAt, ev.errorMessage)
    })

    const unsubExit = window.fofoca.pty.onExit((ev) => {
      applyPtyExit(ev.sessionId, ev.exitCode, ev.signal)
    })

    return () => {
      unsubStatus()
      unsubExit()
    }
  }, [hydrate, applyPtyStatus, applyPtyExit])

  // Global keyboard shortcuts
  useEffect(() => {
    const isMac = navigator.platform.toUpperCase().includes('MAC')

    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = isMac ? e.metaKey : e.ctrlKey
      const key = e.key.toLowerCase()

      if (mod && !e.shiftKey && key === 'n') {
        e.preventDefault()
        openLauncher('antigravity')
        return
      }

      if (launcherOpen) return

      if (mod && !e.shiftKey && key === 'w') {
        if (activeSessionId) {
          e.preventDefault()
          void removeSession(activeSessionId)
        }
        return
      }

      if (mod && !e.shiftKey && /^[1-9]$/.test(key)) {
        e.preventDefault()
        activateSessionByIndex(Number(key) - 1)
        return
      }

      if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault()
        cycleActiveSession(e.shiftKey ? -1 : 1)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    launcherOpen,
    activeSessionId,
    openLauncher,
    removeSession,
    activateSessionByIndex,
    cycleActiveSession
  ])

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0b0e14] text-slate-100">
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <VerticalTabsSidebar />

        <main className="relative min-w-0 flex-1 bg-[#0b0e14]">
          {!hydrated ? (
            <div className="flex h-full items-center justify-center text-xs text-slate-500">
              {t('app.loading')}
            </div>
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
                isActive={session.id === activeSessionId}
              />
            ))
          )}
        </main>
      </div>

      <StatusBar />
      <NewInstanceModal />
    </div>
  )
}

export default App
