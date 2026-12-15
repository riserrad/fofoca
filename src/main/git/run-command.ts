import { spawn } from 'node:child_process'

export type RunFailure = 'spawn-failed' | 'timeout' | 'cancelled' | 'exit' | 'output-too-large'

export type RunResult =
  { ok: true; stdout: string } | { ok: false; failure: RunFailure; exitCode?: number }

export interface RunOptions {
  timeoutMs: number
  signal?: AbortSignal
  maxOutputBytes?: number
  env?: NodeJS.ProcessEnv
}

const DEFAULT_MAX_OUTPUT = 4 * 1024 * 1024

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
    let timer: NodeJS.Timeout | undefined
    const chunks: Buffer[] = []
    let size = 0
    const maxOutput = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT

    const child = spawn(file, args, {
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: options.env ?? process.env
    })

    const onAbort = (): void => finish({ ok: false, failure: 'cancelled' }, true)

    function finish(result: RunResult, kill: boolean): void {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      if (kill) killTree(child.pid, child)
      resolve(result)
    }

    timer = setTimeout(() => finish({ ok: false, failure: 'timeout' }, true), options.timeoutMs)
    options.signal?.addEventListener('abort', onAbort, { once: true })

    child.stdout?.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > maxOutput) {
        finish({ ok: false, failure: 'output-too-large' }, true)
        return
      }
      chunks.push(chunk)
    })
    child.on('error', () => finish({ ok: false, failure: 'spawn-failed' }, false))
    child.on('close', (code) => {
      if (code === 0) {
        finish({ ok: true, stdout: Buffer.concat(chunks).toString('utf8') }, false)
      } else {
        finish({ ok: false, failure: 'exit', exitCode: code ?? undefined }, false)
      }
    })
  })
}
