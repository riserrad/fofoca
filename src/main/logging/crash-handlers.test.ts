import { EventEmitter } from 'node:events'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { initTestLog, readLogs } from '../test-utils/diagnostic-log'
import { removeTempDirBestEffort } from '../test-utils/temp-dir'
import { captureRendererErrors, installCrashHandlers } from './crash-handlers'

describe('crash handlers', () => {
  const app = new EventEmitter()
  const proc = new EventEmitter()
  const webContents = new EventEmitter()
  let dir = ''

  beforeAll(() => {
    dir = initTestLog({ MY_TOKEN: 'crash-canary-token' })
    installCrashHandlers(app as never, proc)
    captureRendererErrors(webContents as never)
  })
  afterAll(() => removeTempDirBestEffort(dir))

  it('writes an uncaught exception before emit returns, scrubbed', () => {
    proc.emit('uncaughtExceptionMonitor', new Error('bad crash-canary-token'))
    expect(readLogs(dir)).toContain('[ERROR] [app] uncaught exception\n    Error: bad [REDACTED]')
  })

  it('writes an unhandled rejection and keeps the console output', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    proc.emit('unhandledRejection', 'rejected crash-canary-token')
    expect(readLogs(dir)).toContain('unhandled rejection\n    rejected [REDACTED]')
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })

  it('writes renderer crashes but not clean exits', () => {
    app.emit('render-process-gone', {}, {}, { reason: 'clean-exit', exitCode: 0 })
    expect(readLogs(dir)).not.toContain('renderer process gone')
    app.emit('render-process-gone', {}, {}, { reason: 'crashed', exitCode: 5 })
    expect(readLogs(dir)).toContain('renderer process gone {"reason":"crashed","exitCode":5}')
  })

  it('logs renderer errors only, scrubbed, size-limited and with the source base name', () => {
    for (const level of ['info', 'warning', 'debug']) {
      webContents.emit('console-message', {
        level,
        message: `ignored-${level}`,
        lineNumber: 1,
        sourceId: 'x'
      })
    }
    webContents.emit('console-message', {
      level: 'error',
      message: `render crash-canary-token ${'z'.repeat(5000)}`,
      lineNumber: 12,
      sourceId: 'file:///C:/somewhere/assets/index.js?v=1'
    })
    const logs = readLogs(dir)
    expect(logs).not.toContain('ignored-')
    expect(logs).toContain('[ERROR] [renderer] render [REDACTED] zzz')
    expect(logs).toContain('{"line":12,"source":"index.js"}')
    expect(logs).not.toContain('z'.repeat(2100))
  })
})
