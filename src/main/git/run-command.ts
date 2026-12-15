import { spawn } from 'node:child_process'

export type RunFailure = 'spawn-failed' | 'timeout' | 'cancelled' | 'exit' | 'output-too-large'

export type RunResult =
  { ok: true; stdout: string } | { ok: false; failure: RunFailure; exitCode?: number }

export interface RunOptions {
  /** Kill the process tree after this many ms. `0` disables the timeout (long-running jobs). */
  timeoutMs: number
  signal?: AbortSignal
  maxOutputBytes?: number
  env?: NodeJS.ProcessEnv
  /** When set, stderr is piped and forwarded (decoded as UTF-8) as it arrives. */
  onStderr?: (chunk: string) => void
  /**
   * When the run is cancelled or times out, resolve only after the killed process has exited
   * (bounded by `KILL_EXIT_WAIT_MS`), so callers can safely touch files it was writing.
   */
  awaitExitOnKill?: boolean
}

const DEFAULT_MAX_OUTPUT = 4 * 1024 * 1024
export const KILL_EXIT_WAIT_MS = 10_000

function killTree(pid: number | undefined, child: { kill: (s?: NodeJS.Signals) => boolean }): void {
  if (pid === undefined) return
  if (process.platform === 'win32') {
    const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true
    })
    killer.on('error', () => child.kill('SIGKILL'))
    return
  }
  try {
    // Spawned detached, so the negative pid addresses the whole process group.
    process.kill(-pid, 'SIGKILL')
  } catch {
    child.kill('SIGKILL')
  }
}

/** Runs an executable (never through a shell) with timeout, cancellation and tree-kill. */
export function runCommand(file: string, args: string[], options: RunOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    if (options.signal?.aborted) {
      resolve({ ok: false, failure: 'cancelled' })
      return
    }

    let settled = false
    let exited = false
    let timer: NodeJS.Timeout | undefined
    let pendingKillResult: RunResult | undefined
    let killWaitTimer: NodeJS.Timeout | undefined
    const chunks: Buffer[] = []
    let size = 0
    const maxOutput = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT

    const child = spawn(file, args, {
      stdio: ['ignore', 'pipe', options.onStderr ? 'pipe' : 'ignore'],
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: options.env ?? process.env
    })

    const onAbort = (): void => finish({ ok: false, failure: 'cancelled' }, true)

    function settle(result: RunResult): void {
      if (killWaitTimer) clearTimeout(killWaitTimer)
      resolve(result)
    }

    function finish(result: RunResult, kill: boolean): void {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      if (kill) killTree(child.pid, child)
      if (kill && options.awaitExitOnKill && !exited && child.pid !== undefined) {
        pendingKillResult = result
        killWaitTimer = setTimeout(() => settle(result), KILL_EXIT_WAIT_MS)
        return
      }
      settle(result)
    }

    if (options.timeoutMs > 0) {
      timer = setTimeout(() => finish({ ok: false, failure: 'timeout' }, true), options.timeoutMs)
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout?.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > maxOutput) {
        finish({ ok: false, failure: 'output-too-large' }, true)
        return
      }
      chunks.push(chunk)
    })
    if (options.onStderr) {
      const onStderr = options.onStderr
      child.stderr?.setEncoding('utf8')
      child.stderr?.on('data', (chunk: string) => {
        if (!settled) onStderr(chunk)
      })
    }
    child.on('error', () => finish({ ok: false, failure: 'spawn-failed' }, false))
    child.on('close', (code) => {
      exited = true
      if (pendingKillResult) {
        settle(pendingKillResult)
        return
      }
      if (code === 0) {
        finish({ ok: true, stdout: Buffer.concat(chunks).toString('utf8') }, false)
      } else {
        finish({ ok: false, failure: 'exit', exitCode: code ?? undefined }, false)
      }
    })
  })
}
