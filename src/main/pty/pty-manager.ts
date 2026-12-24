import { execFileSync } from 'node:child_process'
import * as pty from 'node-pty'
import { normalizeRoleSnapshot } from '../../shared/role-profile'
import type {
  PtyDataEvent,
  PtyExitEvent,
  PtyStatusEvent,
  SessionStatus,
  SystemCapabilities,
  TerminalSessionConfig
} from '../../shared/types'
import type { HarnessRegistry } from '../harnesses/registry'
import type { McpLaunchContext } from '../harnesses/types'
import { log } from '../logging'
import { assertNativeCwdExists } from './cwd-validation'

const FLUSH_INTERVAL_MS = 16
const MAX_PENDING_BYTES = 32 * 1024
const MAX_RING_BUFFER_CHARS = 64 * 1024
const IDLE_TIMEOUT_MS = 1500
const MAX_OSC_CARRY_CHARS = 64
const MAX_ESC_CARRY_CHARS = 256
const DEBUG_ACTIVITY = process.env.FOFOCA_DEBUG_ACTIVITY === '1'
const KILL_EXIT_TIMEOUT_MS = 10_000

export type PtyWriteSource = 'user' | 'system'

export interface PtyUserInputEvent {
  sessionId: string
  userInputDirty: boolean
  lastUserWriteAt: number
}

interface ManagedPty {
  sessionId: string
  process: pty.IPty
  pid: number
  status: SessionStatus
  needsInput: boolean
  oscCarry: string
  visibleCarry: string
  lastUserWriteAt: number
  userInputDirty: boolean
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
  onUserInput?: (event: PtyUserInputEvent) => void
}

/**
 * Parses OSC 9;4 sequences (`\x1b]9;4;<code...>\x07` or `\x1b\\`) across chunk boundaries.
 * Codes 2 (error), 3 (voice/indeterminate), and 4 (warning / Needs Input) set `needsInput = true`;
 * code 0 resets `needsInput = false`.
 */
export function parseOsc94NeedsInput(
  chunk: string,
  carry = ''
): { nextNeedsInput?: boolean; carry: string } {
  const combined = carry + chunk
  // biome-ignore lint/suspicious/noControlCharactersInRegex: OSC 9;4 sequences intentionally start with ESC and end with BEL or ST
  const oscRegex = /\x1b\]9;4;(\d+)(?:;[^\x07\x1b]*)?(?:\x07|\x1b\\)/g
  let nextNeedsInput: boolean | undefined

  let match: RegExpExecArray | null = oscRegex.exec(combined)
  while (match !== null) {
    const code = match[1]
    if (code === '4' || code === '2' || code === '3') {
      nextNeedsInput = true
    } else if (code === '0') {
      nextNeedsInput = false
    }
    match = oscRegex.exec(combined)
  }

  // Preserve an incomplete trailing ESC ] 9;4... sequence for the next chunk
  let nextCarry = ''
  const lastEsc = combined.lastIndexOf('\x1b')
  if (lastEsc !== -1) {
    const tail = combined.slice(lastEsc)
    if (
      tail.length <= MAX_OSC_CARRY_CHARS &&
      !tail.includes('\x07') &&
      !tail.slice(1).includes('\x1b\\') &&
      ('\x1b]9;4;'.startsWith(tail) || tail.startsWith('\x1b]9;4;'))
    ) {
      nextCarry = tail
    }
  }

  return { nextNeedsInput, carry: nextCarry }
}

export function computeNextUserInputDirty(currentDirty: boolean, data: string): boolean {
  let dirty = currentDirty
  for (let i = 0; i < data.length; i++) {
    const code = data.charCodeAt(i)
    const ch = data[i]
    if (code === 0x1b) {
      if (i + 1 >= data.length) {
        // Standalone Escape cancels/clears the current prompt
        dirty = false
        continue
      }
      const next = data[i + 1]
      if (next === '[') {
        // CSI sequence (focus \x1b[I, arrows \x1b[A, mouse \x1b[<...M, bracketed paste \x1b[200~)
        i += 2
        while (i < data.length) {
          const c = data.charCodeAt(i)
          if (c >= 0x40 && c <= 0x7e) {
            break
          }
          i++
        }
        continue
      }
      if (next === 'O') {
        // SS3 sequence (\x1bOA, \x1bOP, etc.)
        i += 2
        continue
      }
      if (next === ']') {
        // OSC sequence terminated by BEL (\x07) or ST (\x1b\\)
        i += 2
        while (i < data.length) {
          if (data.charCodeAt(i) === 0x07) {
            break
          }
          if (data.charCodeAt(i) === 0x1b && data[i + 1] === '\\') {
            i++
            break
          }
          i++
        }
        continue
      }
      // Other 2-byte ESC sequence (e.g., Alt+key)
      i++
      continue
    }
    if (ch === '\r' || ch === '\n' || code === 0x03) {
      dirty = false
    } else if (code === 0x08 || code === 0x7f || (code >= 0x20 && code !== 0x7f)) {
      dirty = true
    }
  }
  return dirty
}

/**
 * Detects whether PTY output would change what is drawn on screen. Escape sequences (cursor
 * show/hide, terminal queries, title OSCs, SGR-only repaints) and whitespace/control bytes are
 * ignored, so an idle TUI that keeps emitting them is not considered busy. An incomplete trailing
 * escape sequence is returned as `carry` and prepended to the next chunk.
 */
export function hasVisibleOutput(chunk: string, carry = ''): { visible: boolean; carry: string } {
  let rest = (carry + chunk)
    // OSC terminated by BEL or ST
    // biome-ignore lint/suspicious/noControlCharactersInRegex: matching terminal escape sequences
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    // DCS / APC / PM / SOS terminated by ST
    // biome-ignore lint/suspicious/noControlCharactersInRegex: matching terminal escape sequences
    .replace(/\x1b[P_^X][\s\S]*?\x1b\\/g, '')
    // CSI
    // biome-ignore lint/suspicious/noControlCharactersInRegex: matching terminal escape sequences
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    // SS3
    // biome-ignore lint/suspicious/noControlCharactersInRegex: matching terminal escape sequences
    .replace(/\x1bO[\s\S]/g, '')
    // Charset designation (ESC ( B)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: matching terminal escape sequences
    .replace(/\x1b[()*+][0-9A-Za-z]/g, '')
    // Other 2-byte escapes (ESC 7, ESC 8, ESC =, ESC >, ESC M, ...)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: matching terminal escape sequences
    .replace(/\x1b[^[\]P_^XO()*+]/g, '')

  let nextCarry = ''
  const lastEsc = rest.lastIndexOf('\x1b')
  if (lastEsc !== -1 && rest.length - lastEsc <= MAX_ESC_CARRY_CHARS) {
    nextCarry = rest.slice(lastEsc)
    rest = rest.slice(0, lastEsc)
  }

  // biome-ignore lint/suspicious/noControlCharactersInRegex: strip C0 controls and DEL
  const printable = rest.replace(/[\x00-\x1f\x7f]/g, '')
  return { visible: /\S/.test(printable), carry: nextCarry }
}

/**
 * True when `data` consists only of automatic terminal replies (colour/cursor-position/device
 * attribute reports, focus events) that xterm.js emits through `onData` without user action.
 */
export function isTerminalAutoResponse(data: string): boolean {
  if (data.length === 0) {
    return false
  }
  const remaining = data.replace(
    // biome-ignore lint/suspicious/noControlCharactersInRegex: matching terminal escape sequences
    /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1bP[\s\S]*?\x1b\\|\x1b\[\d+;\d+R|\x1b\[[?>][\d;]*c|\x1b\[\??[\d;]*\$y|\x1b\[\??\d+n|\x1b\[\?\d+u|\x1b\[[IO]/g,
    ''
  )
  return remaining.length === 0
}

const HOST_TERMINAL_ENV_KEYS = new Set([
  'TERM_PROGRAM',
  'TERM_PROGRAM_VERSION',
  'LC_TERMINAL',
  'LC_TERMINAL_VERSION',
  'ITERM_SESSION_ID',
  'TERM_SESSION_ID',
  'KITTY_WINDOW_ID',
  'VTE_VERSION'
])
const HOST_TERMINAL_ENV_PREFIXES = ['GHOSTTY_', 'WEZTERM_']

function isHostTerminalEnvKey(key: string): boolean {
  return (
    HOST_TERMINAL_ENV_KEYS.has(key) || HOST_TERMINAL_ENV_PREFIXES.some((p) => key.startsWith(p))
  )
}

export function buildSanitizedEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(process.env)) {
    // The PTY is rendered by xterm.js: do not leak the identity of the terminal that launched Fofoca
    if (typeof v === 'string' && !isHostTerminalEnvKey(k)) {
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

/**
 * Formats a `.cmd` / `.bat` invocation for `cmd.exe /d /s /c "..."` so Windows ConPTY
 * `CreateProcessW` can spawn npm global batch shims (e.g. `claude.cmd`) safely even when
 * paths or arguments contain spaces.
 */
export function buildCmdExeBatchCommandLine(file: string, args: string[]): string {
  const quoteWinArg = (arg: string): string => {
    if (arg.length > 0 && !/[\s"&|<>^()%!]/.test(arg)) {
      return arg
    }
    let escaped = '"'
    let backslashes = 0
    for (const ch of arg) {
      if (ch === '\\') {
        backslashes++
      } else if (ch === '"') {
        escaped += `${'\\'.repeat(backslashes * 2 + 1)}"`
        backslashes = 0
      } else {
        escaped += '\\'.repeat(backslashes) + ch
        backslashes = 0
      }
    }
    escaped += `${'\\'.repeat(backslashes * 2)}"`
    return escaped
  }

  const inner = [quoteWinArg(file), ...args.map(quoteWinArg)].join(' ')
  return `/d /s /c "${inner}"`
}

function countExtraArgs(extraArgs: string | undefined): number {
  return extraArgs?.trim() ? extraArgs.trim().split(/\s+/).length : 0
}

export class PtyManager {
  private readonly sessions = new Map<string, ManagedPty>()
  /** Resolves when the OS process of a session really exits; outlives `kill()` removing the entry. */
  private readonly exitSignals = new Map<string, Promise<void>>()

  constructor(
    private readonly registry: HarnessRegistry,
    private readonly callbacks: PtyManagerCallbacks
  ) {}

  spawn(
    config: TerminalSessionConfig,
    cols: number,
    rows: number,
    capabilities?: SystemCapabilities,
    mcpContext?: McpLaunchContext
  ): { pid: number } {
    // Ensure any previous process for the same sessionId is cleaned up first
    this.kill(config.id)

    const safeCols = Math.max(2, Math.floor(cols || 80))
    const safeRows = Math.max(1, Math.floor(rows || 24))

    const spec = this.registry.buildLaunchSpec(config, process.platform, capabilities, mcpContext)
    const effectiveCwd = spec.cwd

    this.emitStatus({
      sessionId: config.id,
      status: 'starting'
    })

    // Before the attempt, so a failed launch still shows its binary and role.
    log.info('pty', 'spawn', {
      sessionId: config.id,
      harnessId: config.harnessId,
      role: normalizeRoleSnapshot(config.roleSnapshot)?.name,
      target: config.target.kind,
      distro: config.target.kind === 'wsl' ? config.target.distro : undefined,
      binary: spec.file,
      cwd: '~/<workspace>',
      hasInitialPrompt: Boolean(
        (config.antigravity?.initialPrompt ?? config.claudeCode?.initialPrompt)?.trim()
      ),
      extraArgsCount: countExtraArgs(config.antigravity?.extraArgs ?? config.claudeCode?.extraArgs)
    })

    if (config.target.kind === 'native') {
      try {
        assertNativeCwdExists(effectiveCwd)
      } catch (err) {
        this.reportSpawnError(config, err)
        throw err
      }
    }

    let ptyProcess: pty.IPty
    try {
      const isWinBatch =
        process.platform === 'win32' &&
        config.target.kind === 'native' &&
        /\.(cmd|bat)$/i.test(spec.file)
      const spawnFile = isWinBatch ? process.env.ComSpec || 'cmd.exe' : spec.file
      const spawnArgs: string[] | string = isWinBatch
        ? buildCmdExeBatchCommandLine(spec.file, spec.args)
        : spec.args

      ptyProcess = pty.spawn(spawnFile, spawnArgs, {
        name: 'xterm-256color',
        cols: safeCols,
        rows: safeRows,
        cwd: effectiveCwd,
        env: buildSanitizedEnv(spec.env),
        useConpty: process.platform === 'win32'
      })
    } catch (err) {
      this.reportSpawnError(config, err)
      throw err
    }

    const exitSignal = new Promise<void>((resolve) => {
      ptyProcess.onExit(() => resolve())
    })
    this.exitSignals.set(config.id, exitSignal)
    void exitSignal.then(() => {
      if (this.exitSignals.get(config.id) === exitSignal) this.exitSignals.delete(config.id)
    })

    const managed: ManagedPty = {
      sessionId: config.id,
      process: ptyProcess,
      pid: ptyProcess.pid,
      status: 'idle',
      needsInput: false,
      oscCarry: '',
      visibleCarry: '',
      lastUserWriteAt: 0,
      userInputDirty: false,
      pendingChunks: [],
      pendingLength: 0,
      flushTimer: null,
      idleTimer: null,
      ringBuffer: '',
      disposed: false
    }

    this.sessions.set(config.id, managed)
    log.info('pty', 'spawned', { sessionId: config.id, pid: ptyProcess.pid })

    this.emitStatus({
      sessionId: config.id,
      status: 'idle',
      needsInput: false,
      pid: ptyProcess.pid,
      lastActivityAt: Date.now()
    })

    ptyProcess.onData((chunk) => {
      if (managed.disposed) return

      const osc = parseOsc94NeedsInput(chunk, managed.oscCarry)
      managed.oscCarry = osc.carry
      const needsInputChanged =
        osc.nextNeedsInput !== undefined && osc.nextNeedsInput !== managed.needsInput
      if (osc.nextNeedsInput !== undefined) {
        managed.needsInput = osc.nextNeedsInput
      }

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

      // Only output that changes the screen counts as activity; invisible control traffic
      // (queries, cursor toggles, title OSCs) from an idle TUI must not keep it `busy`.
      const output = hasVisibleOutput(chunk, managed.visibleCarry)
      managed.visibleCarry = output.carry
      if (DEBUG_ACTIVITY) {
        console.log(
          `[fofoca:activity] ${config.id} visible=${output.visible} ${JSON.stringify(chunk.slice(0, 200))}`
        )
      }
      if (output.visible || needsInputChanged) {
        this.markActivity(managed, needsInputChanged)
      }
    })

    ptyProcess.onExit(({ exitCode, signal }) => {
      if (managed.disposed) return
      const level = exitCode === 0 && !signal ? 'info' : 'warn'
      log[level]('pty', 'exit', { sessionId: config.id, exitCode, signal })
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

  /** Surfaces a failure that happened before the PTY was created (e.g. missing cwd). */
  reportSpawnError(session: Pick<TerminalSessionConfig, 'id' | 'harnessId'>, err: unknown): void {
    log.error('pty', 'spawn failed', { sessionId: session.id, harnessId: session.harnessId }, err)
    this.emitStatus({
      sessionId: session.id,
      status: 'error',
      errorMessage: err instanceof Error ? err.message : String(err)
    })
  }

  write(sessionId: string, data: string, source: PtyWriteSource = 'user'): void {
    const managed = this.sessions.get(sessionId)
    if (!managed || managed.disposed) {
      return
    }
    // Automatic xterm.js replies (colour/cursor reports, focus events) are not user typing
    if (source === 'user' && !isTerminalAutoResponse(data)) {
      managed.lastUserWriteAt = Date.now()
      managed.userInputDirty = computeNextUserInputDirty(managed.userInputDirty, data)
      this.callbacks.onUserInput?.({
        sessionId,
        userInputDirty: managed.userInputDirty,
        lastUserWriteAt: managed.lastUserWriteAt
      })
    }
    managed.process.write(data)
  }

  writeSystem(sessionId: string, data: string): void {
    this.write(sessionId, data, 'system')
  }

  /** Live input state, or `null` when there is no PTY (never spawned, exited or disposed). */
  getInputState(sessionId: string): { userInputDirty: boolean; lastUserWriteAt: number } | null {
    const managed = this.sessions.get(sessionId)
    if (!managed || managed.disposed) {
      return null
    }
    return { userInputDirty: managed.userInputDirty, lastUserWriteAt: managed.lastUserWriteAt }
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

  /**
   * Kills the session's process tree and resolves `true` once the PTY has really exited (or there
   * is nothing running), `false` if it is still alive after `timeoutMs`. Callers that are about to
   * delete the PTY's working directory must wait for this (ConPTY holds it, `EBUSY`).
   */
  async killAndWait(sessionId: string, timeoutMs = KILL_EXIT_TIMEOUT_MS): Promise<boolean> {
    const exitSignal = this.exitSignals.get(sessionId)
    if (!exitSignal) return true
    this.kill(sessionId)
    let timer: NodeJS.Timeout | undefined
    const timedOut = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs)
    })
    try {
      return await Promise.race([exitSignal.then(() => true), timedOut])
    } finally {
      clearTimeout(timer)
    }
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

  private markActivity(managed: ManagedPty, forceEmit = false): void {
    const now = Date.now()
    if (managed.status !== 'busy' || forceEmit) {
      managed.status = 'busy'
      this.emitStatus({
        sessionId: managed.sessionId,
        status: 'busy',
        needsInput: managed.needsInput,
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
        needsInput: managed.needsInput,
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
      } catch (err) {
        // 128 is "process not found": the normal case, since process.kill() ran first.
        const status = (err as { status?: number | null }).status
        if (status !== 128) {
          log.warn('pty', 'process tree kill failed', {
            sessionId: managed.sessionId,
            pid: managed.pid,
            status: status ?? undefined
          })
        }
      }
    }
  }

  private emitStatus(event: PtyStatusEvent): void {
    this.callbacks.onStatus(event)
  }
}
