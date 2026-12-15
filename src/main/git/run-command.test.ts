import { describe, expect, it } from 'vitest'
import { runCommand } from './run-command'

const node = process.execPath

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('runCommand long-running options', () => {
  it('streams stderr and runs without a timeout when timeoutMs is 0', async () => {
    const chunks: string[] = []
    const result = await runCommand(
      node,
      [
        '-e',
        "process.stderr.write('step 1\\n'); setTimeout(() => process.stderr.write('step 2\\n'), 50)"
      ],
      { timeoutMs: 0, onStderr: (c) => chunks.push(c) }
    )
    expect(result.ok).toBe(true)
    expect(chunks.join('')).toBe('step 1\nstep 2\n')
  })

  it('with awaitExitOnKill, resolves a cancellation only after the process tree has exited', async () => {
    const controller = new AbortController()
    let pid: number | undefined
    const pending = runCommand(
      node,
      ['-e', "process.stderr.write(String(process.pid) + '\\n'); setInterval(() => {}, 1000)"],
      {
        timeoutMs: 0,
        signal: controller.signal,
        awaitExitOnKill: true,
        onStderr: (c) => {
          pid = Number.parseInt(c, 10)
          controller.abort()
        }
      }
    )
    expect(await pending).toEqual({ ok: false, failure: 'cancelled' })
    expect(pid).toBeGreaterThan(0)
    expect(isAlive(pid as number)).toBe(false)
  })
})
