import { execFileSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import os from 'node:os'
import * as pty from 'node-pty'
import type {
  PtyDataEvent,
  PtyExitEvent,
  PtyStatusEvent,
  SessionStatus,
  SystemCapabilities,
  TerminalSessionConfig
} from '../../shared/types'
import type { HarnessRegistry } from '../harnesses/registry'

const FLUSH_INTERVAL_MS = 16
const MAX_PENDING_BYTES = 32 * 1024
const MAX_RING_BUFFER_CHARS = 64 * 1024
const IDLE_TIMEOUT_MS = 1500

interface ManagedPty {
  sessionId: string
  process: pty.IPty
  pid: number
  status: SessionStatus
  pendingChunks: string[]
  pendingLength: number
  flushTimer: NodeJS.Timeout | null
  idleTimer: NodeJS.Timeout | null
  ringBuffer: string
  disposed: boolean
}

export interface PtyManagerCallbacks {
  onData: (event: PtyDataEvent) => void
  onStatus: (event: PtyStatusEvent) => void
  onExit: (event: PtyExitEvent) => void
}

function buildSanitizedEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') {
      env[k] = v
    }
  }
  env.TERM = 'xterm-256color'
  env.COLORTERM = 'truecolor'
  for (const [k, v] of Object.entries(extra)) {
    env[k] = v
  }
  return env
}

function resolveSafeNativeCwd(requestedCwd: string): string {
  try {
    if (requestedCwd && existsSync(requestedCwd) && statSync(requestedCwd).isDirectory()) {
      return requestedCwd
    }
  } catch {
    // Fall back below
  }
  return os.homedir()
}

export class PtyManager {
  private readonly sessions = new Map<string, ManagedPty>()

  constructor(
    private readonly registry: HarnessRegistry,
    private readonly callbacks: PtyManagerCallbacks
  ) {}

  spawn(
    config: TerminalSessionConfig,
    cols: number,
    rows: number,
    capabilities?: SystemCapabilities
  ): { pid: number } {
    // Ensure any previous process for the same sessionId is cleaned up first
    this.kill(config.id)

    const safeCols = Math.max(2, Math.floor(cols || 80))
    const safeRows = Math.max(1, Math.floor(rows || 24))

    const spec = this.registry.buildLaunchSpec(config, process.platform, capabilities)
    const effectiveCwd = config.target.kind === 'native' ? resolveSafeNativeCwd(spec.cwd) : spec.cwd

    this.emitStatus({
      sessionId: config.id,
      status: 'starting'
    })

    let ptyProcess: pty.IPty
    try {
      ptyProcess = pty.spawn(spec.file, spec.args, {
        name: 'xterm-256color',
        cols: safeCols,
        rows: safeRows,
        cwd: effectiveCwd,
        env: buildSanitizedEnv(spec.env),
        useConpty: process.platform === 'win32'
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.emitStatus({
        sessionId: config.id,
        status: 'error',
        errorMessage: message
      })
      throw err
    }

    const managed: ManagedPty = {
      sessionId: config.id,
      process: ptyProcess,
      pid: ptyProcess.pid,
      status: 'idle',
      pendingChunks: [],
      pendingLength: 0,
      flushTimer: null,
      idleTimer: null,
      ringBuffer: '',
      disposed: false
    }

    this.sessions.set(config.id, managed)

    this.emitStatus({
      sessionId: config.id,
      status: 'idle',
      pid: ptyProcess.pid,
      lastActivityAt: Date.now()
    })

    ptyProcess.onData((chunk) => {
      if (managed.disposed) return

      managed.ringBuffer += chunk
      if (managed.ringBuffer.length > MAX_RING_BUFFER_CHARS) {
        managed.ringBuffer = managed.ringBuffer.slice(
          managed.ringBuffer.length - MAX_RING_BUFFER_CHARS
        )
      }

      managed.pendingChunks.push(chunk)
      managed.pendingLength += chunk.length

      if (managed.pendingLength >= MAX_PENDING_BYTES) {
        this.flushPending(managed)
      } else if (!managed.flushTimer) {
        managed.flushTimer = setTimeout(() => {
          this.flushPending(managed)
        }, FLUSH_INTERVAL_MS)
      }

      this.markActivity(managed)
    })

    ptyProcess.onExit(({ exitCode, signal }) => {
      this.cleanupSession(managed, true)
      this.emitStatus({
        sessionId: config.id,
        status: 'exited',
        pid: managed.pid,
        lastActivityAt: Date.now()
      })
      this.callbacks.onExit({
        sessionId: config.id,
        exitCode,
        signal
      })
    })

    return { pid: ptyProcess.pid }
  }

  write(sessionId: string, data: string): void {
    const managed = this.sessions.get(sessionId)
    if (!managed || managed.disposed) {
      return
    }
    managed.process.write(data)
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const managed = this.sessions.get(sessionId)
    if (!managed || managed.disposed) {
      return
    }
    const safeCols = Math.max(2, Math.floor(cols))
    const safeRows = Math.max(1, Math.floor(rows))
    try {
      managed.process.resize(safeCols, safeRows)
    } catch {
      // Process may have just exited
    }
  }

  getBuffer(sessionId: string): string {
    return this.sessions.get(sessionId)?.ringBuffer ?? ''
  }

  kill(sessionId: string): void {
    const managed = this.sessions.get(sessionId)
    if (!managed) {
      return
    }
    this.cleanupSession(managed, false)
    this.terminateProcessTree(managed)
    this.sessions.delete(sessionId)
  }

  killAll(): void {
    for (const sessionId of Array.from(this.sessions.keys())) {
      this.kill(sessionId)
    }
  }

  private flushPending(managed: ManagedPty): void {
    if (managed.flushTimer) {
      clearTimeout(managed.flushTimer)
      managed.flushTimer = null
    }
    if (managed.pendingChunks.length === 0) {
      return
    }
    const combined = managed.pendingChunks.join('')
    managed.pendingChunks = []
    managed.pendingLength = 0
    this.callbacks.onData({
      sessionId: managed.sessionId,
      data: combined
    })
  }

  private markActivity(managed: ManagedPty): void {
    const now = Date.now()
    if (managed.status !== 'busy') {
      managed.status = 'busy'
      this.emitStatus({
        sessionId: managed.sessionId,
        status: 'busy',
        pid: managed.pid,
        lastActivityAt: now
      })
    }

    if (managed.idleTimer) {
      clearTimeout(managed.idleTimer)
    }
    managed.idleTimer = setTimeout(() => {
      if (managed.disposed || managed.status === 'exited') {
        return
      }
      managed.status = 'idle'
      this.emitStatus({
        sessionId: managed.sessionId,
        status: 'idle',
        pid: managed.pid,
        lastActivityAt: Date.now()
      })
    }, IDLE_TIMEOUT_MS)
  }

  private cleanupSession(managed: ManagedPty, keepInMapForBuffer: boolean): void {
    managed.disposed = true
    if (managed.flushTimer) {
      clearTimeout(managed.flushTimer)
      managed.flushTimer = null
    }
    if (managed.idleTimer) {
      clearTimeout(managed.idleTimer)
      managed.idleTimer = null
    }
    this.flushPending(managed)
    managed.status = 'exited'
    if (!keepInMapForBuffer) {
      this.sessions.delete(managed.sessionId)
    }
  }

  private terminateProcessTree(managed: ManagedPty): void {
    try {
      managed.process.kill()
    } catch {
      // Ignore if already exited
    }

    if (process.platform === 'win32' && managed.pid > 0) {
      try {
        execFileSync('taskkill.exe', ['/PID', String(managed.pid), '/T', '/F'], {
          stdio: 'ignore',
          timeout: 2000
        })
      } catch {
        // Process already terminated
      }
    }
  }

  private emitStatus(event: PtyStatusEvent): void {
    this.callbacks.onStatus(event)
  }
}
