import type { App, WebContents } from 'electron'
import { log } from '.'

export function installCrashHandlers(
  app: Pick<App, 'on'>,
  proc: NodeJS.EventEmitter = process
): void {
  // The monitor observes only: Electron's error dialog and process lifetime stay as they were.
  proc.on('uncaughtExceptionMonitor', (err: unknown) => {
    log.writeFatalSync('app', 'uncaught exception', err)
  })
  proc.on('unhandledRejection', (reason: unknown) => {
    log.writeFatalSync('app', 'unhandled rejection', reason)
    // A listener replaces Electron's stderr warning, so keep the dev output.
    console.error('Unhandled rejection:', reason)
  })
  app.on('render-process-gone', (_event, _webContents, details) => {
    if (details.reason === 'clean-exit') return
    log.writeFatalSync('app', 'renderer process gone', undefined, {
      reason: details.reason,
      exitCode: details.exitCode
    })
  })
}

/** Covers a render error that leaves a blank window without killing the renderer. */
export function captureRendererErrors(webContents: Pick<WebContents, 'on'>): void {
  webContents.on('console-message', (details) => {
    if (details.level !== 'error') return
    const source = details.sourceId.split(/[?#]/)[0].split(/[\\/]/).pop()
    log.error('renderer', details.message, { line: details.lineNumber, source })
  })
}
