import type { HarnessId } from '@shared/types'
import { Bot, Sparkles, Terminal as TerminalIcon } from 'lucide-react'
import type React from 'react'

export function getHarnessShortLabel(harnessId: HarnessId): string {
  if (harnessId === 'antigravity') return 'agy'
  if (harnessId === 'claude-code') return 'claude'
  return 'shell'
}

export function getHarnessDisplayName(harnessId: HarnessId): string {
  if (harnessId === 'antigravity') return 'Antigravity'
  if (harnessId === 'claude-code') return 'Claude Code'
  return 'Shell'
}

export function HarnessIcon({
  harnessId,
  className = 'h-2.5 w-2.5'
}: {
  harnessId: HarnessId
  className?: string
}): React.JSX.Element {
  if (harnessId === 'antigravity') {
    return <Bot className={className} />
  }
  if (harnessId === 'claude-code') {
    return <Sparkles className={className} />
  }
  return <TerminalIcon className={className} />
}

export function HarnessBadge({
  harnessId,
  shrink = false
}: {
  harnessId: HarnessId
  shrink?: boolean
}): React.JSX.Element {
  const colorClasses =
    harnessId === 'antigravity'
      ? 'bg-sky-500/15 text-sky-300'
      : harnessId === 'claude-code'
        ? 'bg-orange-500/15 text-orange-300'
        : 'bg-slate-700/60 text-slate-300'

  return (
    <span
      className={`inline-flex ${shrink ? 'shrink-0 ' : ''}items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${colorClasses}`}
    >
      <HarnessIcon harnessId={harnessId} className="h-2.5 w-2.5" />
      <span>{getHarnessShortLabel(harnessId)}</span>
    </span>
  )
}
