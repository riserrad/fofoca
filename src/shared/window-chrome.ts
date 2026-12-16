/**
 * Height (px) of the custom macOS title bar strip. Shared by the Main process
 * (traffic-light placement) and the Renderer (`<TitleBar />`).
 */
export const TITLEBAR_HEIGHT = 36

/** Darwin kernel major version of macOS 26 (Tahoe), whose window buttons are smaller. */
const DARWIN_TAHOE_MAJOR = 25

export interface TrafficLightPosition {
  x: number
  y: number
}

/**
 * Vertically centers the macOS traffic lights inside a title bar of `height` px.
 * Mirrors VS Code's `getMacOSWindowControlsPosition`: buttons are 16 px tall,
 * or 14 px on macOS 26 (Tahoe) and newer.
 */
export function macTrafficLightPosition(height: number, darwinMajor: number): TrafficLightPosition {
  const buttonHeight = darwinMajor >= DARWIN_TAHOE_MAJOR ? 14 : 16
  const offset = Math.floor((height - buttonHeight) / 2)
  return { x: offset + 1, y: offset }
}

/** Parses the major version out of `os.release()` (e.g. `"24.6.0"` → `24`); `0` when unknown. */
export function parseDarwinMajor(release: string): number {
  const major = Number.parseInt(release.split('.')[0] ?? '', 10)
  return Number.isFinite(major) ? major : 0
}
