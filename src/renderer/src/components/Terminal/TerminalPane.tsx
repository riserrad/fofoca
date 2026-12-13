import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import type { TerminalSessionConfig } from '@shared/types'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal } from '@xterm/xterm'
import { ArrowDown, ArrowUp, Play, RotateCw, Trash2, X } from 'lucide-react'
import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { SessionHeader } from './SessionHeader'

interface TerminalPaneProps {
  session: TerminalSessionConfig
  isActive: boolean
}

const TERMINAL_THEME = {
  background: '#0b0e14',
  foreground: '#e2e8f0',
  cursor: '#38bdf8',
  cursorAccent: '#0b0e14',
  selectionBackground: 'rgba(56, 189, 248, 0.28)',
  black: '#1e293b',
  red: '#f87171',
  green: '#34d399',
  yellow: '#fbbf24',
  blue: '#60a5fa',
  magenta: '#c084fc',
  cyan: '#22d3ee',
  white: '#e2e8f0',
  brightBlack: '#64748b',
  brightRed: '#fca5a5',
  brightGreen: '#6ee7b7',
  brightYellow: '#fde68a',
  brightBlue: '#93c5fd',
  brightMagenta: '#d8b4fe',
  brightCyan: '#67e8f9',
  brightWhite: '#f8fafc'
}

export function TerminalPane({ session, isActive }: TerminalPaneProps): React.JSX.Element {
  const { t } = useT()
  const runtime = useWorkspaceStore((s) => s.runtimeById[session.id])
  const startSession = useWorkspaceStore((s) => s.startSession)
  const restartSession = useWorkspaceStore((s) => s.restartSession)
  const killSession = useWorkspaceStore((s) => s.killSession)
  const removeSession = useWorkspaceStore((s) => s.removeSession)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const searchAddonRef = useRef<SearchAddon | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const prevNonceRef = useRef<number>(runtime?.runNonce ?? 0)

  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const status = runtime?.status ?? 'exited'
  const isStopped = status === 'exited' || status === 'error'
  const isMac = navigator.platform.toUpperCase().includes('MAC')

  const fitAndSyncSize = (): { cols: number; rows: number } => {
    const term = termRef.current
    const fitAddon = fitAddonRef.current
    if (!term || !fitAddon) {
      return { cols: 120, rows: 32 }
    }
    try {
      fitAddon.fit()
      window.fofoca.pty.resize(session.id, term.cols, term.rows)
      return { cols: term.cols, rows: term.rows }
    } catch {
      return { cols: 120, rows: 32 }
    }
  }

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const term = new Terminal({
      allowProposedApi: true,
      cursorBlink: true,
      cursorStyle: 'block',
      fontFamily:
        '"Cascadia Code", "JetBrains Mono", "Fira Code", Menlo, Monaco, Consolas, monospace',
      fontSize: 13.5,
      lineHeight: 1.25,
      scrollback: 10000,
      theme: TERMINAL_THEME
    })

    const fitAddon = new FitAddon()
    const searchAddon = new SearchAddon()
    const unicodeAddon = new Unicode11Addon()
    const webLinksAddon = new WebLinksAddon((_event, uri) => {
      void window.fofoca.system.openExternal(uri)
    })

    term.loadAddon(fitAddon)
    term.loadAddon(searchAddon)
    term.loadAddon(unicodeAddon)
    term.loadAddon(webLinksAddon)
    term.unicode.activeVersion = '11'

    term.open(container)

    try {
      const webglAddon = new WebglAddon()
      webglAddon.onContextLoss(() => {
        webglAddon.dispose()
      })
      term.loadAddon(webglAddon)
    } catch {
      // Fallback to default canvas renderer if WebGL is unavailable
    }

    termRef.current = term
    fitAddonRef.current = fitAddon
    searchAddonRef.current = searchAddon

    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') return true

      const mod = isMac ? ev.metaKey : ev.ctrlKey
      const key = ev.key.toLowerCase()

      // App-level shortcuts should bubble to window instead of being swallowed by xterm
      if (mod && !ev.shiftKey && (key === 'n' || key === 'w' || /^[1-9]$/.test(key))) {
        return false
      }
      if (ev.ctrlKey && ev.key === 'Tab') {
        return false
      }
      if (mod && ev.shiftKey && key === 'f') {
        ev.preventDefault()
        setSearchOpen((prev) => !prev)
        return false
      }

      // Copy & Paste
      if (
        (isMac && ev.metaKey && !ev.shiftKey && key === 'c' && term.hasSelection()) ||
        (!isMac && ev.ctrlKey && ev.shiftKey && key === 'c')
      ) {
        const selection = term.getSelection()
        if (selection) {
          void navigator.clipboard.writeText(selection)
        }
        return false
      }

      if (
        (isMac && ev.metaKey && !ev.shiftKey && key === 'v') ||
        (!isMac && ev.ctrlKey && ev.shiftKey && key === 'v')
      ) {
        void navigator.clipboard.readText().then((text) => {
          if (text) {
            window.fofoca.pty.write(session.id, text)
          }
        })
        return false
      }

      return true
    })

    const dataDisposable = term.onData((data) => {
      window.fofoca.pty.write(session.id, data)
    })

    const unsubPtyData = window.fofoca.pty.onData((event) => {
      if (event.sessionId === session.id) {
        term.write(event.data)
      }
    })

    // Replay ring buffer if already running
    void window.fofoca.pty.getBuffer(session.id).then((buf) => {
      if (buf) {
        term.write(buf)
      } else if (!runtime?.hasEverStarted) {
        term.writeln(`\x1b[90m${t('terminal.restoredMessage', { name: session.name })}\x1b[0m`)
      }
    })

    let resizeTimer: ReturnType<typeof setTimeout> | null = null
    const observer = new ResizeObserver(() => {
      if (resizeTimer) clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        if (container.offsetWidth > 0 && container.offsetHeight > 0) {
          fitAndSyncSize()
        }
      }, 50)
    })
    observer.observe(container)

    requestAnimationFrame(() => {
      if (container.offsetWidth > 0 && container.offsetHeight > 0) {
        fitAndSyncSize()
      }
    })

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer)
      observer.disconnect()
      unsubPtyData()
      dataDisposable.dispose()
      term.dispose()
      termRef.current = null
      fitAddonRef.current = null
      searchAddonRef.current = null
    }
  }, [session.id])

  // Clear terminal cleanly when a session restarts
  useEffect(() => {
    const currentNonce = runtime?.runNonce ?? 0
    if (currentNonce > prevNonceRef.current && prevNonceRef.current > 0) {
      termRef.current?.clear()
    }
    prevNonceRef.current = currentNonce
  }, [runtime?.runNonce])

  // Re-fit and focus when this tab becomes active
  useEffect(() => {
    if (!isActive) return
    const raf = requestAnimationFrame(() => {
      fitAndSyncSize()
      termRef.current?.focus()
    })
    return () => cancelAnimationFrame(raf)
  }, [isActive])

  // Focus search input when opened
  useEffect(() => {
    if (searchOpen) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      })
    } else {
      termRef.current?.focus()
    }
  }, [searchOpen])

  const handleStartOrRestart = (): void => {
    const dims = fitAndSyncSize()
    if (isStopped) {
      void startSession(session.id, dims.cols, dims.rows)
    } else {
      void restartSession(session.id, dims.cols, dims.rows)
    }
  }

  return (
    <div
      className={`absolute inset-0 flex flex-col bg-[#0b0e14] ${
        isActive ? 'visible z-10 opacity-100' : 'pointer-events-none invisible z-0 opacity-0'
      }`}
    >
      <SessionHeader
        session={session}
        runtime={runtime}
        onToggleSearch={() => setSearchOpen((prev) => !prev)}
        onClearTerminal={() => termRef.current?.clear()}
        onStartOrRestart={handleStartOrRestart}
        onKill={() => void killSession(session.id)}
      />

      {/* Search bar */}
      {searchOpen && (
        <div className="flex items-center gap-2 border-b border-slate-800 bg-[#111622] px-3 py-1.5">
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            placeholder={t('terminal.searchPlaceholder')}
            onChange={(e) => {
              const q = e.target.value
              setSearchQuery(q)
              if (q) {
                searchAddonRef.current?.findNext(q, { incremental: true })
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (e.shiftKey) {
                  searchAddonRef.current?.findPrevious(searchQuery)
                } else {
                  searchAddonRef.current?.findNext(searchQuery)
                }
              }
              if (e.key === 'Escape') {
                setSearchOpen(false)
              }
            }}
            className="w-64 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-sky-500"
          />
          <button
            type="button"
            onClick={() => searchAddonRef.current?.findPrevious(searchQuery)}
            title={t('terminal.prevMatchTooltip')}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => searchAddonRef.current?.findNext(searchQuery)}
            title={t('terminal.nextMatchTooltip')}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(false)}
            title={t('terminal.closeSearchTooltip')}
            className="ml-auto rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* xterm.js container */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={containerRef} className="h-full w-full" />
      </div>

      {/* Exit / Error / Stopped Banner */}
      {isStopped && (
        <div className="flex shrink-0 items-center justify-between border-t border-slate-800 bg-[#111622] px-4 py-2 text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            <span
              className={`h-2 w-2 rounded-full ${
                status === 'error' || (runtime?.exitCode ?? 0) !== 0
                  ? 'bg-rose-500'
                  : 'bg-slate-500'
              }`}
            />
            {status === 'error' ? (
              <span className="text-rose-300">
                {t('terminal.startFailed', {
                  message: runtime?.errorMessage || t('terminal.unknownError')
                })}
              </span>
            ) : runtime?.hasEverStarted ? (
              <span>
                {t('terminal.processExited')}
                {runtime.exitCode !== undefined
                  ? t('terminal.exitCodeSuffix', { code: runtime.exitCode })
                  : ''}
                .
              </span>
            ) : (
              <span>{t('terminal.restoredBanner')}</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleStartOrRestart}
              className="flex items-center gap-1.5 rounded-md bg-sky-500 px-2.5 py-1 text-xs font-medium text-slate-950 transition hover:bg-sky-400"
            >
              {runtime?.hasEverStarted ? (
                <RotateCw className="h-3 w-3" />
              ) : (
                <Play className="h-3 w-3" />
              )}
              <span>{runtime?.hasEverStarted ? t('header.restart') : t('header.start')}</span>
            </button>
            <button
              type="button"
              onClick={() => void removeSession(session.id)}
              className="flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 transition hover:bg-slate-800 hover:text-white"
            >
              <Trash2 className="h-3 w-3" />
              <span>{t('sidebar.closeTab')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
