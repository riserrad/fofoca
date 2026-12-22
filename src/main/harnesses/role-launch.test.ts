import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { TerminalSessionConfig } from '../../shared/types'
import { EphemeralConfigManager } from '../mcp/ephemeral-config'
import { windowsPathToWsl } from '../mcp/wsl-bridge-probe'
import { HarnessRegistry } from './registry'
import { resolveRoleInstructions, withRoleContext } from './role-launch'

const tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeManager() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca role é '))
  tempDirs.push(dir)
  return new EphemeralConfigManager({ baseDir: dir })
}

const roleSnapshot = {
  roleId: 'builtin:reviewer',
  name: 'Reviewer',
  category: 'Software Engineering',
  guidelines: 'Review it.',
  locale: 'en-US' as const
}

function makeConfig(overrides: Partial<TerminalSessionConfig> = {}): TerminalSessionConfig {
  return {
    id: 'sess-1',
    name: 'S',
    color: '#fff',
    harnessId: 'claude-code',
    cwd: '/repo',
    target: { kind: 'native' },
    order: 0,
    canvasRect: { x: 0, y: 0, width: 1, height: 1 },
    createdAt: 1,
    role: 'Reviewer',
    roleSnapshot,
    ...overrides
  }
}

const registry = new HarnessRegistry()
const brokerDown = async () => undefined

describe('role launch', () => {
  it('injects the role with the broker down, matching the preview, and cleans it up', async () => {
    const manager = makeManager()
    const config = makeConfig()

    const context = await withRoleContext(config, manager, brokerDown)
    const rolePath = context?.role?.systemPromptPath as string
    const preview = registry.buildPreview(config, 'linux')

    expect(readFileSync(rolePath, 'utf8')).toBe(preview.roleInstructions)
    expect(preview.args).toEqual(['--append-system-prompt-file', '<role-file>'])
    expect(registry.buildLaunchSpec(config, 'linux', undefined, context).args).toEqual([
      '--append-system-prompt-file',
      rolePath
    ])

    await manager.cleanupSession(config.id)
    expect(existsSync(rolePath)).toBe(false)
  })

  it('places the role after extraArgs and before the MCP flags and prompt', async () => {
    const config = makeConfig({
      claudeCode: { extraArgs: '--append-system-prompt "be brief"', initialPrompt: 'go' }
    })
    const context = await withRoleContext(config, makeManager(), async () => ({
      mcpConfigPath: '/tmp/mcp.json'
    }))

    expect(registry.buildLaunchSpec(config, 'linux', undefined, context).args).toEqual([
      '--append-system-prompt',
      'be brief',
      '--append-system-prompt-file',
      context?.role?.systemPromptPath,
      '--mcp-config',
      '/tmp/mcp.json',
      '--allowedTools',
      'mcp__fofoca__*',
      '--',
      'go'
    ])
  })

  it('quotes a WSL path containing spaces', async () => {
    const manager = makeManager()
    const config = makeConfig({ target: { kind: 'wsl', distro: 'Ubuntu' } })
    const context = await withRoleContext(config, manager, brokerDown)
    const rolePath = context?.role?.systemPromptPath as string

    const winPath = path.join(manager.runRootDir, 'sess-1', 'role-instructions.md')
    expect(rolePath).toBe(windowsPathToWsl(winPath))
    const command = registry.buildLaunchSpec(config, 'win32', undefined, context).args.at(-1)
    expect(command).toBe(`claude --append-system-prompt-file '${rolePath}'`)
  })

  it.each(['--append-system-prompt-file mine.md', '--append-system-prompt-file=mine.md'])(
    'lets the user file win: %s',
    async (extraArgs) => {
      const config = makeConfig({ claudeCode: { extraArgs } })
      expect(await withRoleContext(config, makeManager(), brokerDown)).toBeUndefined()
      expect(registry.buildPreview(config, 'linux').roleInstructions).toBeUndefined()
    }
  )

  it.each([
    '--append-system-prompt x',
    '--system-prompt x',
    '--system-prompt-file x.md',
    '-- --append-system-prompt-file'
  ])('does not treat %s as a conflict', (extraArgs) => {
    expect(resolveRoleInstructions(makeConfig({ claudeCode: { extraArgs } }))).toBeDefined()
  })

  it('leaves free labels, invalid snapshots and other harnesses unchanged', async () => {
    for (const config of [
      makeConfig({ roleSnapshot: undefined }),
      makeConfig({ roleSnapshot: { ...roleSnapshot, guidelines: '' } }),
      makeConfig({ harnessId: 'shell' }),
      makeConfig({ harnessId: 'antigravity' })
    ]) {
      expect(await withRoleContext(config, makeManager(), brokerDown)).toBeUndefined()
      const preview = registry.buildPreview(config, 'linux')
      expect(preview.roleInstructions).toBeUndefined()
      expect(preview.args).not.toContain('--append-system-prompt-file')
    }
  })
})
