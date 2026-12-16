import { IS_MAC } from '@renderer/platform'
import { TITLEBAR_HEIGHT } from '@shared/window-chrome'
import type React from 'react'

/**
 * macOS-only draggable title strip. The window uses `titleBarStyle: 'hidden'`,
 * so this strip hosts the native traffic lights and is the window drag handle
 * (double-click zooms natively). Windows/Linux keep the native frame.
 */
export function TitleBar(): React.JSX.Element | null {
  if (!IS_MAC) return null

  return (
    <div
      style={{ height: TITLEBAR_HEIGHT }}
      className="flex shrink-0 items-center justify-center border-b border-slate-800/80 bg-[#0b0e14] select-none [-webkit-app-region:drag]"
    >
      <span className="text-xs font-medium text-slate-400">Fofoca</span>
    </div>
  )
}
