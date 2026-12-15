import { useT } from '@renderer/i18n'
import type { SessionStatus } from '@shared/types'
import type React from 'react'

export function StatusDot({
  status,
  exitCode
}: {
  status: SessionStatus
  exitCode?: number
}): React.JSX.Element {
  const { t } = useT()

  if (status === 'busy') {
    return (
      <span className="relative flex h-2.5 w-2.5 shrink-0" title={t('status.busy')}>
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-400" />
      </span>
    )
  }
  if (status === 'idle') {
    return (
      <span
        className="inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.45)]"
        title={t('status.idle')}
      />
    )
  }
  if (status === 'provisioning') {
    return (
      <span
        className="inline-flex h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-violet-400"
        title={t('status.provisioning')}
      />
    )
  }
  if (status === 'starting') {
    return (
      <span
        className="inline-flex h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-sky-400"
        title={t('status.starting')}
      />
    )
  }
  if (status === 'error' || (exitCode !== undefined && exitCode !== 0)) {
    return (
      <span
        className="inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500"
        title={
          status === 'error' ? t('status.error') : t('status.exitedCode', { code: exitCode ?? 1 })
        }
      />
    )
  }
  return (
    <span
      className="inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-slate-600"
      title={t('status.stopped')}
    />
  )
}
