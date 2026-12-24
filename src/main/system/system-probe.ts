import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { AgyModelInfo, ShellOption, SystemCapabilities } from '../../shared/types'
import { log } from '../logging'
import { parseAgyModelsOutput, parseWslListOutput } from './wsl-parser'

const execFileAsync = promisify(execFile)

const FALLBACK_AGY_MODELS: AgyModelInfo[] = [
  { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
  { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
  { id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)' },
  { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
  { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' }
]

let cachedCapabilities: SystemCapabilities | null = null
let loginPathResolved = false

/**
 * Resolves login shell PATH on macOS/Linux so Electron apps launched from Finder/desktop
 * can discover CLI tools installed in ~/.local/bin, Homebrew, nvm, etc.
 */
export async function resolveLoginPath(): Promise<void> {
  if (loginPathResolved || process.platform === 'win32') {
    loginPathResolved = true
    return
  }
  loginPathResolved = true

  const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash')
  try {
    const { stdout } = await execFileAsync(shell, ['-ilc', 'printf "%s" "$PATH"'], {
      timeout: 3000,
      encoding: 'utf8'
    })
    const resolved = stdout.trim()
    if (resolved) {
      const existing = (process.env.PATH || '').split(path.delimiter).filter(Boolean)
      const incoming = resolved.split(path.delimiter).filter(Boolean)
      const merged = Array.from(new Set([...incoming, ...existing]))
      process.env.PATH = merged.join(path.delimiter)
    }
  } catch (err) {
    // Non-fatal: keep inherited PATH
    log.warn('probe', 'login PATH failed', undefined, err)
  }
}

async function whichBinary(name: string, platform: NodeJS.Platform): Promise<string | undefined> {
  const cmd = platform === 'win32' ? 'where.exe' : 'which'
  try {
    const { stdout } = await execFileAsync(cmd, [name], {
      timeout: 3000,
      encoding: 'utf8'
    })
    const matches = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && existsSync(line))
    if (platform === 'win32') {
      const winExecutables = matches.filter((line) => /\.(exe|cmd|bat|com)$/i.test(line))
      return winExecutables.find((line) => /\.exe$/i.test(line)) ?? winExecutables[0]
    }
    return matches[0]
  } catch {
    return undefined
  }
}

export async function detectAntigravity(
  platform: NodeJS.Platform = process.platform
): Promise<{ available: boolean; path?: string }> {
  const fromPath = await whichBinary(platform === 'win32' ? 'agy.exe' : 'agy', platform)
  if (fromPath) {
    return { available: true, path: fromPath }
  }

  const fallbacks: string[] =
    platform === 'win32'
      ? [
          path.join(process.env.LOCALAPPDATA || '', 'agy', 'bin', 'agy.exe'),
          path.join(os.homedir(), 'AppData', 'Local', 'agy', 'bin', 'agy.exe')
        ]
      : [
          path.join(os.homedir(), '.local', 'bin', 'agy'),
          '/opt/homebrew/bin/agy',
          '/usr/local/bin/agy'
        ]

  for (const candidate of fallbacks) {
    if (candidate && existsSync(candidate)) {
      return { available: true, path: candidate }
    }
  }

  return { available: false }
}

export async function detectClaudeCode(
  platform: NodeJS.Platform = process.platform
): Promise<{ available: boolean; binaryPath?: string }> {
  const fromPath = await whichBinary('claude', platform)
  if (fromPath) {
    return { available: true, binaryPath: fromPath }
  }

  const homeDir = os.homedir()
  const appDataDir = process.env.APPDATA || path.join(homeDir, 'AppData', 'Roaming')
  const fallbacks: string[] =
    platform === 'win32'
      ? [
          path.join(homeDir, '.local', 'bin', 'claude.exe'),
          path.join(appDataDir, 'npm', 'claude.cmd')
        ]
      : [
          path.join(homeDir, '.local', 'bin', 'claude'),
          path.join(homeDir, '.claude', 'local', 'claude')
        ]

  for (const candidate of fallbacks) {
    if (candidate && existsSync(candidate)) {
      return { available: true, binaryPath: candidate }
    }
  }

  return { available: false }
}

export async function fetchAgyModels(agyPath: string): Promise<AgyModelInfo[]> {
  try {
    const { stdout } = await execFileAsync(agyPath, ['models'], {
      timeout: 6000,
      encoding: 'utf8'
    })
    const parsed = parseAgyModelsOutput(stdout)
    return parsed.length > 0 ? parsed : FALLBACK_AGY_MODELS
  } catch (err) {
    log.warn('probe', 'agy models failed, using fallback', undefined, err)
    return FALLBACK_AGY_MODELS
  }
}

export async function detectShells(
  platform: NodeJS.Platform = process.platform
): Promise<ShellOption[]> {
  const shells: ShellOption[] = []

  if (platform === 'win32') {
    const pwsh = await whichBinary('pwsh.exe', platform)
    if (pwsh) {
      shells.push({ id: 'pwsh', label: 'PowerShell 7 (pwsh)', path: pwsh })
    }

    const powershell =
      (await whichBinary('powershell.exe', platform)) ||
      path.join(
        process.env.SystemRoot || 'C:\\Windows',
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe'
      )
    if (existsSync(powershell)) {
      shells.push({ id: 'powershell', label: 'Windows PowerShell', path: powershell })
    }

    const cmd = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe')
    if (existsSync(cmd)) {
      shells.push({ id: 'cmd', label: 'Command Prompt (cmd)', path: cmd })
    }

    const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe'
    if (existsSync(gitBash)) {
      shells.push({ id: 'git-bash', label: 'Git Bash', path: gitBash })
    }
  } else {
    const candidates: Array<{ id: string; label: string; bin: string }> = [
      ...(process.env.SHELL
        ? [
            {
              id: 'default',
              label: `Default shell (${path.basename(process.env.SHELL)})`,
              bin: process.env.SHELL
            }
          ]
        : []),
      { id: 'zsh', label: 'Zsh (/bin/zsh)', bin: '/bin/zsh' },
      { id: 'bash', label: 'Bash (/bin/bash)', bin: '/bin/bash' }
    ]

    const seen = new Set<string>()
    for (const c of candidates) {
      if (!seen.has(c.bin) && existsSync(c.bin)) {
        seen.add(c.bin)
        shells.push({ id: c.id, label: c.label, path: c.bin })
      }
    }
  }

  return shells
}

export async function detectWsl(
  platform: NodeJS.Platform = process.platform
): Promise<{ supported: boolean; installed: boolean; distros: string[] }> {
  if (platform !== 'win32') {
    return { supported: false, installed: false, distros: [] }
  }

  try {
    const { stdout } = await execFileAsync('wsl.exe', ['--list', '--quiet'], {
      timeout: 4000,
      encoding: 'buffer'
    })
    const distros = parseWslListOutput(stdout)
    return {
      supported: true,
      installed: distros.length > 0,
      distros
    }
  } catch (err) {
    log.warn('probe', 'WSL list failed', undefined, err)
    return { supported: true, installed: false, distros: [] }
  }
}

export async function probeSystemCapabilities(forceRefresh = false): Promise<SystemCapabilities> {
  if (cachedCapabilities && !forceRefresh) {
    return cachedCapabilities
  }

  await resolveLoginPath()

  const platform = process.platform
  const homeDir = os.homedir()
  const [agy, claudeCode, shells, wsl] = await Promise.all([
    detectAntigravity(platform),
    detectClaudeCode(platform),
    detectShells(platform),
    detectWsl(platform)
  ])

  const models = agy.available && agy.path ? await fetchAgyModels(agy.path) : FALLBACK_AGY_MODELS

  cachedCapabilities = {
    platform,
    homeDir,
    defaultCwd: homeDir,
    antigravity: {
      available: agy.available,
      path: agy.path,
      models
    },
    claudeCode: {
      available: claudeCode.available,
      binaryPath: claudeCode.binaryPath
    },
    shells,
    wsl
  }

  log.info('probe', 'capabilities', {
    agy: agy.path ?? 'missing',
    claude: claudeCode.binaryPath ?? 'missing',
    shells: shells.map((s) => s.id).join(','),
    wslInstalled: wsl.installed,
    wslDistros: wsl.distros.length
  })

  return cachedCapabilities
}
