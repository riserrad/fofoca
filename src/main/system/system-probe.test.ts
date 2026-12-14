import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { execFileMock, existsSyncMock } = vi.hoisted(() => ({
  execFileMock: vi.fn(),
  existsSyncMock: vi.fn<(p: string) => boolean>()
}))

vi.mock('node:child_process', () => ({
  execFile: execFileMock
}))

vi.mock('node:fs', () => ({
  existsSync: existsSyncMock
}))

import { detectClaudeCode, probeSystemCapabilities } from './system-probe'

type ExecCallback = (
  err: Error | null,
  result?: { stdout: string | Buffer; stderr: string }
) => void

function mockExecFileImpl(
  handler: (file: string, args: string[]) => { stdout: string | Buffer; stderr?: string } | Error
): void {
  execFileMock.mockImplementation(
    (file: string, args: string[], _options: unknown, cb: ExecCallback) => {
      const outcome = handler(file, args)
      if (outcome instanceof Error) {
        cb(outcome)
      } else {
        cb(null, { stdout: outcome.stdout, stderr: outcome.stderr ?? '' })
      }
    }
  )
}

describe('detectClaudeCode', () => {
  const originalAppData = process.env.APPDATA

  beforeEach(() => {
    vi.clearAllMocks()
    existsSyncMock.mockReturnValue(false)
    mockExecFileImpl(() => new Error('not found'))
  })

  afterEach(() => {
    if (originalAppData === undefined) {
      delete process.env.APPDATA
    } else {
      process.env.APPDATA = originalAppData
    }
  })

  it('detects claude on Windows via where.exe', async () => {
    const expectedPath = 'C:\\Users\\dev\\.local\\bin\\claude.exe'
    mockExecFileImpl((file, args) => {
      if (file === 'where.exe' && args[0] === 'claude') {
        return { stdout: `${expectedPath}\r\n` }
      }
      return new Error('not found')
    })
    existsSyncMock.mockImplementation((p) => p === expectedPath)

    const result = await detectClaudeCode('win32')

    expect(result).toEqual({ available: true, binaryPath: expectedPath })
    expect(execFileMock).toHaveBeenCalledWith(
      'where.exe',
      ['claude'],
      expect.objectContaining({ timeout: 3000 }),
      expect.any(Function)
    )
  })

  it('detects claude on POSIX via which', async () => {
    const expectedPath = '/usr/local/bin/claude'
    mockExecFileImpl((file, args) => {
      if (file === 'which' && args[0] === 'claude') {
        return { stdout: `${expectedPath}\n` }
      }
      return new Error('not found')
    })
    existsSyncMock.mockImplementation((p) => p === expectedPath)

    const result = await detectClaudeCode('linux')

    expect(result).toEqual({ available: true, binaryPath: expectedPath })
    expect(execFileMock).toHaveBeenCalledWith(
      'which',
      ['claude'],
      expect.objectContaining({ timeout: 3000 }),
      expect.any(Function)
    )
  })

  it('falls back to ~/.local/bin/claude.exe and %APPDATA%\\npm\\claude.cmd on Windows', async () => {
    const homeDir = os.homedir()
    const localBin = path.join(homeDir, '.local', 'bin', 'claude.exe')
    existsSyncMock.mockImplementation((p) => p === localBin)

    expect(await detectClaudeCode('win32')).toEqual({
      available: true,
      binaryPath: localBin
    })

    process.env.APPDATA = 'C:\\Users\\dev\\AppData\\Roaming'
    const npmCmd = path.join('C:\\Users\\dev\\AppData\\Roaming', 'npm', 'claude.cmd')
    existsSyncMock.mockImplementation((p) => p === npmCmd)

    expect(await detectClaudeCode('win32')).toEqual({
      available: true,
      binaryPath: npmCmd
    })
  })

  it('falls back to ~/.local/bin/claude and ~/.claude/local/claude on POSIX', async () => {
    const homeDir = os.homedir()
    const localBin = path.join(homeDir, '.local', 'bin', 'claude')
    existsSyncMock.mockImplementation((p) => p === localBin)

    expect(await detectClaudeCode('darwin')).toEqual({
      available: true,
      binaryPath: localBin
    })

    const claudeLocal = path.join(homeDir, '.claude', 'local', 'claude')
    existsSyncMock.mockImplementation((p) => p === claudeLocal)

    expect(await detectClaudeCode('linux')).toEqual({
      available: true,
      binaryPath: claudeLocal
    })
  })

  it('returns unavailable cleanly without throwing when binary is missing', async () => {
    const result = await detectClaudeCode('win32')
    expect(result).toEqual({ available: false })
  })

  it('skips extensionless POSIX npm shims returned by where.exe on Windows in favor of .cmd/.exe', async () => {
    const posixShim = 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude'
    const cmdShim = 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd'
    mockExecFileImpl((file, args) => {
      if (file === 'where.exe' && args[0] === 'claude') {
        return { stdout: `${posixShim}\r\n${cmdShim}\r\n` }
      }
      return new Error('not found')
    })
    existsSyncMock.mockImplementation((p) => p === posixShim || p === cmdShim)

    const result = await detectClaudeCode('win32')
    expect(result).toEqual({ available: true, binaryPath: cmdShim })
  })
})

describe('probeSystemCapabilities', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    existsSyncMock.mockReturnValue(false)
    mockExecFileImpl(() => new Error('not found'))
  })

  it('populates claudeCode availability and never invokes wsl.exe to probe claude', async () => {
    const claudePath =
      process.platform === 'win32'
        ? 'C:\\Users\\dev\\.local\\bin\\claude.exe'
        : '/home/dev/.local/bin/claude'

    mockExecFileImpl((file, args) => {
      if ((file === 'where.exe' || file === 'which') && args[0] === 'claude') {
        return { stdout: `${claudePath}\n` }
      }
      if (file === 'wsl.exe' && args[0] === '--list') {
        return { stdout: Buffer.from('Ubuntu-24.04\r\n', 'utf16le') }
      }
      return new Error('not found')
    })
    existsSyncMock.mockImplementation((p) => p === claudePath)

    const capabilities = await probeSystemCapabilities(true)

    expect(capabilities.claudeCode).toEqual({
      available: true,
      binaryPath: claudePath
    })

    const wslCalls = execFileMock.mock.calls.filter(([file]) => file === 'wsl.exe')
    for (const [, args] of wslCalls) {
      expect(args).toEqual(['--list', '--quiet'])
    }
  })
})
