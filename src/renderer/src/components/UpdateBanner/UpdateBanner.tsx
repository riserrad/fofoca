import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import { ExternalLink, X } from 'lucide-react'
import type React from 'react'

export function UpdateBanner(): React.JSX.Element | null {
  const { t } = useT()
  const updateAvailable = useWorkspaceStore((s) => s.updateAvailable)
  const dismissUpdate = useWorkspaceStore((s) => s.dismissUpdate)

  if (!updateAvailable) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex h-8 shrink-0 items-center justify-between gap-3 border-b border-sky-500/30 bg-sky-500/10 px-4 text-xs text-sky-200"
    >
      <span className="truncate">
        {t('update.banner.message', {
          version: updateAvailable.latestVersion,
          current: updateAvailable.currentVersion
        })}
      </span>

      <div className="flex shrink-0 items-center gap-2 [-webkit-app-region:no-drag]">
        <button
          type="button"
          onClick={() => void window.fofoca.update.openRelease(updateAvailable.releaseUrl)}
          className="inline-flex items-center gap-1 rounded bg-sky-500 px-2 py-0.5 text-[11px] font-medium text-slate-950 transition hover:bg-sky-400"
        >
          <span>{t('update.banner.viewRelease')}</span>
          <ExternalLink className="h-3 w-3" />
        </button>

        <button
          type="button"
          onClick={() => void dismissUpdate()}
          aria-label={t('update.banner.dismiss')}
          title={t('update.banner.dismiss')}
          className="rounded p-1 text-sky-300/80 transition hover:bg-sky-500/20 hover:text-sky-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}
