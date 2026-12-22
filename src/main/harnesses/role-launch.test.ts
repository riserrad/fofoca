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
      makeConfig({ harnessId: 'shell' })
    ]) {
      expect(await withRoleContext(config, makeManager(), brokerDown)).toBeUndefined()
      const preview = registry.buildPreview(config, 'linux')
      expect(preview.roleInstructions).toBeUndefined()
      expect(preview.args).not.toContain('--append-system-prompt-file')
      expect(preview.args).not.toContain('--add-dir')
    }
  })

  describe('antigravity', () => {
    const agy = (overrides: Partial<TerminalSessionConfig> = {}) =>
      makeConfig({ harnessId: 'antigravity', ...overrides })
    const addedDirs = (args: string[]) => args.filter((_, i) => args[i - 1] === '--add-dir')

    it.each([
      ['en-US', 'Do not read, list or write in it'],
      ['pt-BR', 'Não leia, liste nem escreva nele']
    ] as const)('writes exactly the previewed %s text to role.md', async (locale, notice) => {
      const config = agy({ roleSnapshot: { ...roleSnapshot, locale } })
      const context = await withRoleContext(config, makeManager(), brokerDown)
      const roleDir = context?.role?.workspaceDir as string
      const preview = registry.buildPreview(config, 'linux')

      expect(preview.roleInstructions).toContain(notice)
      expect(preview.args).toEqual(['--add-dir', '<role-dir>'])
      expect(readFileSync(path.join(roleDir, '.agents', 'rules', 'role.md'), 'utf8')).toBe(
        `---\ntrigger: always_on\n---\n${preview.roleInstructions}`
      )
      // Broker down: no settings file is generated.
      expect(context).toEqual({ role: { workspaceDir: roleDir } })
    })

    it('adds only the role directory, never the session directory holding the token', async () => {
      const manager = makeManager()
      const config = agy()
      const context = await withRoleContext(config, manager, brokerDown)
      const sessionDir = path.join(manager.runRootDir, config.id)

      expect(context?.role?.workspaceDir).toBe(path.join(sessionDir, 'fofoca-role'))
      const spec = registry.buildLaunchSpec(config, 'linux', undefined, context)
      expect(addedDirs(spec.args)).not.toContain(sessionDir)

      await manager.cleanupSession(config.id)
      expect(existsSync(sessionDir)).toBe(false)
    })

    it('comes after the user directories and extraArgs, without persisting itself', async () => {
      const addDirs = ['/user/a']
      const config = agy({ antigravity: { addDirs, extraArgs: '--add-dir /user/b' } })
      const context = await withRoleContext(config, makeManager(), async () => ({
        settingsPath: '/tmp/settings.json'
      }))
      const roleDir = context?.role?.workspaceDir as string

      expect(registry.buildLaunchSpec(config, 'linux', undefined, context).args).toEqual([
        '--add-dir',
        '/user/a',
        '--add-dir',
        '/user/b',
        '--add-dir',
        roleDir,
        '--settings',
        '/tmp/settings.json'
      ])
      expect(addDirs).toEqual(['/user/a'])
    })

    it('gives concurrent sessions distinct directories', async () => {
      const manager = makeManager()
      const [a, b] = await Promise.all(
        ['sess-a', 'sess-b'].map((id) => withRoleContext(agy({ id }), manager, brokerDown))
      )
      expect(a?.role?.workspaceDir).not.toBe(b?.role?.workspaceDir)
    })

    it('passes a quoted WSL path containing spaces', async () => {
      const manager = makeManager()
      const config = agy({ target: { kind: 'wsl', distro: 'Ubuntu' } })
      const context = await withRoleContext(config, manager, brokerDown)
      const roleDir = context?.role?.workspaceDir as string

      expect(roleDir).toBe(
        windowsPathToWsl(path.join(manager.runRootDir, config.id, 'fofoca-role'))
      )
      const command = registry.buildLaunchSpec(config, 'win32', undefined, context).args.at(-1)
      expect(command).toBe(`agy --add-dir '${roleDir}'`)
    })

    it('leaves the arguments unchanged without a role', () => {
      const config = agy({ roleSnapshot: undefined, antigravity: { addDirs: ['/user/a'] } })
      expect(registry.buildPreview(config, 'linux').args).toEqual(['--add-dir', '/user/a'])
    })
  })
})
