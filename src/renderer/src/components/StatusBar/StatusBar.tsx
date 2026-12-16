import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import { Settings } from 'lucide-react'
import type React from 'react'
import { useMemo } from 'react'

export function StatusBar(): React.JSX.Element {
  const { t, locale } = useT()
  const capabilities = useWorkspaceStore((s) => s.capabilities)
  const sessions = useWorkspaceStore((s) => s.sessions)
  const edges = useWorkspaceStore((s) => s.edges)
  const viewMode = useWorkspaceStore((s) => s.viewMode)
  const runtimeById = useWorkspaceStore((s) => s.runtimeById)
  const mcpState = useWorkspaceStore((s) => s.mcpState)
  const setLocale = useWorkspaceStore((s) => s.setLocale)
  const setMcpAutoWake = useWorkspaceStore((s) => s.setMcpAutoWake)
  const openSettings = useWorkspaceStore((s) => s.openSettings)

  const counts = useMemo(() => {
    let running = 0
    let busy = 0
    let inCanvas = 0
    const canvasIds = new Set<string>()
    for (const s of sessions) {
      if (s.inCanvas) {
        inCanvas++
        canvasIds.add(s.id)
      }
      const st = runtimeById[s.id]?.status
      if (st === 'busy') {
        running++
        busy++
      } else if (st === 'idle' || st === 'starting') {
        running++
      }
    }
    const canvasEdges = edges.filter(
      (e) => canvasIds.has(e.sourceId) && canvasIds.has(e.targetId)
    ).length
    return { total: sessions.length, running, busy, inCanvas, canvasEdges }
  }, [sessions, edges, runtimeById])

  const modKey = capabilities?.platform === 'darwin' ? 'Cmd' : 'Ctrl'

  return (
    <footer className="flex h-7 shrink-0 items-center justify-between border-t border-slate-800/90 bg-[#0d111a] px-3 text-[11px] text-slate-400 select-none">
      <div className="flex items-center gap-3">
        <span>
          {t('statusbar.instances')} <strong className="text-slate-200">{counts.running}</strong>/
          {counts.total}
        </span>
        {counts.busy > 0 && (
          <span className="flex items-center gap-1 text-amber-300">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
            {t('statusbar.runningCount', { count: counts.busy })}
          </span>
        )}
        {viewMode === 'canvas' && (
          <>
            <span className="hidden text-slate-600 sm:inline">|</span>
            <span className="hidden text-sky-300 sm:inline">
              {t('canvas.statsSummary', {
                nodes: counts.inCanvas,
                edges: counts.canvasEdges
              })}
            </span>
          </>
        )}
        <span className="hidden text-slate-600 sm:inline">|</span>
        <span className="hidden sm:inline">
          agy:{' '}
          {capabilities?.antigravity.available ? (
            <span className="text-emerald-400">{t('statusbar.agyDetected')}</span>
          ) : (
            <span className="text-amber-400">{t('statusbar.agyMissing')}</span>
          )}
        </span>
        <span className="hidden text-slate-600 lg:inline">|</span>
        <span className="hidden lg:inline">
          claude:{' '}
          {capabilities?.claudeCode.available ? (
            <span className="text-emerald-400">{t('statusbar.agyDetected')}</span>
          ) : (
            <span className="text-amber-400">{t('statusbar.agyMissing')}</span>
          )}
        </span>

        <span className="hidden text-slate-600 sm:inline">|</span>

        <span
          title={
            mcpState.status === 'running' && mcpState.port
              ? t('statusbar.mcpTooltipRunning', { port: mcpState.port })
              : mcpState.status === 'error'
                ? t('statusbar.mcpTooltipError', { message: mcpState.errorMessage || '' })
                : t('statusbar.mcpStopped')
          }
          className="inline-flex items-center gap-1.5"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              mcpState.status === 'running'
                ? 'bg-emerald-400'
                : mcpState.status === 'error'
                  ? 'bg-rose-400'
                  : 'bg-slate-600'
            }`}
          />
          <span
            className={
              mcpState.status === 'running'
                ? 'font-mono text-emerald-300'
                : mcpState.status === 'error'
                  ? 'text-rose-300'
                  : 'text-slate-500'
            }
          >
            {mcpState.status === 'running' && mcpState.port
              ? t('statusbar.mcpRunning', { port: mcpState.port })
              : mcpState.status === 'error'
                ? t('statusbar.mcpError')
                : t('statusbar.mcpStopped')}
          </span>
        </span>

        <button
          type="button"
          onClick={() => void setMcpAutoWake(!mcpState.autoWakeEnabled)}
          title={t('statusbar.autoWakeTooltip')}
          className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
            mcpState.autoWakeEnabled
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
              : 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
          }`}
        >
          {mcpState.autoWakeEnabled ? t('statusbar.autoWakeOn') : t('statusbar.autoWakePaused')}
        </button>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden items-center gap-3 text-slate-500 md:flex">
          <span>{t('statusbar.shortcutNew', { mod: modKey })}</span>
          <span>{t('statusbar.shortcutSwitch', { mod: modKey })}</span>
          <span>{t('statusbar.shortcutClose', { mod: modKey })}</span>
          <span>{t('statusbar.shortcutSearch', { mod: modKey })}</span>
        </div>

        <button
          type="button"
          onClick={() => setLocale(locale === 'en-US' ? 'pt-BR' : 'en-US')}
          title={t('statusbar.languageTooltip')}
          className="rounded border border-slate-800 bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 transition hover:border-slate-700 hover:text-white"
        >
          {locale === 'en-US' ? 'EN' : 'PT-BR'}
        </button>

        <button
          type="button"
          onClick={openSettings}
          title={t('settings.open')}
          aria-label={t('settings.open')}
          className="rounded border border-slate-800 bg-slate-900/80 p-1 text-slate-300 transition hover:border-slate-700 hover:text-white"
        >
          <Settings className="h-3 w-3" />
        </button>
      </div>
    </footer>
  )
}
