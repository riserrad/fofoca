import { useT } from '@renderer/i18n'
import { useWorkspaceStore } from '@renderer/store/useWorkspaceStore'
import type { TerminalSessionConfig } from '@shared/types'
import type React from 'react'
import { useEffect, useRef } from 'react'
import { attachTerminal, clearTerminal, detachTerminal, focusTerminal } from './terminal-registry'

interface TerminalViewportProps {
  session: TerminalSessionConfig
  active: boolean
  autoFocus?: boolean
  className?: string
  onToggleSearch?: () => void
  onFocus?: () => void
}

export function TerminalViewport({
  session,
  active,
  autoFocus = false,
  className = 'h-full w-full',
  onToggleSearch,
  onFocus
}: TerminalViewportProps): React.JSX.Element {
  const { t } = useT()
  const runtime = useWorkspaceStore((s) => s.runtimeById[session.id])
  const slotRef = useRef<HTMLDivElement | null>(null)
  const prevNonceRef = useRef<number>(runtime?.runNonce ?? 0)
  const onToggleSearchRef = useRef(onToggleSearch)
  const onFocusRef = useRef(onFocus)

  onToggleSearchRef.current = onToggleSearch
  onFocusRef.current = onFocus

  useEffect(() => {
    const slot = slotRef.current
    if (!slot || !active) return

    attachTerminal({
      sessionId: session.id,
      harnessId: session.harnessId,
      targetKind: session.target.kind,
      hasEverStarted: Boolean(runtime?.hasEverStarted),
      restoredMessage: t('terminal.restoredMessage', { name: session.name }),
      slotEl: slot,
      focus: autoFocus,
      onToggleSearch: () => onToggleSearchRef.current?.(),
      onFocus: () => onFocusRef.current?.()
    })

    return () => {
      detachTerminal(session.id, slot)
    }
    // autoFocus is read on attach only: re-running on it would re-parent the
    // terminal whenever the active Canvas card changes
  }, [session.id, active])

  // Clear terminal cleanly when a session restarts
  useEffect(() => {
    const currentNonce = runtime?.runNonce ?? 0
    if (currentNonce > prevNonceRef.current && prevNonceRef.current > 0) {
      clearTerminal(session.id)
    }
    prevNonceRef.current = currentNonce
  }, [session.id, runtime?.runNonce])

  return (
    <div
      ref={slotRef}
      onMouseDown={() => {
        onFocusRef.current?.()
        focusTerminal(session.id)
      }}
      className={className}
    />
  )
}
