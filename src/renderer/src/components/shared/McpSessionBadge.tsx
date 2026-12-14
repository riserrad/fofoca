import { type TranslationKey, useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import type { WakeupBlockedReason } from '@shared/types'
import { BellRing, Mail } from 'lucide-react'
import type React from 'react'

const REASON_KEY_MAP: Record<WakeupBlockedReason, TranslationKey> = {
  'auto-wake-disabled': 'mcp.reason.autoWakeDisabled',
  busy: 'mcp.reason.busy',
  'needs-input': 'mcp.reason.needsInput',
  'user-typing': 'mcp.reason.userTyping',
  cooldown: 'mcp.reason.cooldown',
  'session-unavailable': 'mcp.reason.sessionUnavailable'
}

interface McpSessionBadgeProps {
  sessionId: string
  compact?: boolean
}

export function McpSessionBadge({
  sessionId,
  compact = false
}: McpSessionBadgeProps): React.JSX.Element | null {
  const { t } = useT()
  const summary = useWorkspaceStore((s) => s.mcpState.sessions[sessionId])
  const wakeMcpSession = useWorkspaceStore((s) => s.wakeMcpSession)

  if (!summary || (summary.unreadCount === 0 && !summary.pendingWakeup)) {
    return null
  }

  const reasonText = summary.wakeupBlockedReason
    ? t(REASON_KEY_MAP[summary.wakeupBlockedReason])
    : t('mcp.reason.cooldown')

  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {summary.unreadCount > 0 && (
        <span
          title={t('mcp.unreadBadgeTooltip', { count: summary.unreadCount })}
          className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 ring-1 ring-sky-500/35"
        >
          <Mail className="h-2.5 w-2.5" />
          <span>{summary.unreadCount}</span>
        </span>
      )}

      {summary.pendingWakeup && summary.wakeupBlockedReason && (
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            void wakeMcpSession(sessionId)
          }}
          title={t('mcp.wakeTooltip', { reason: reasonText })}
          className="nodrag inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-amber-500/40 transition hover:bg-amber-500/30"
        >
          <BellRing className="h-2.5 w-2.5" />
          {!compact && <span>{t('mcp.wakeButton')}</span>}
        </button>
      )}
    </span>
  )
}
