import { EventEmitter } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import * as ptyModule from 'node-pty'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { TerminalSessionConfig } from '../../shared/types'
import { WorktreeJournal } from '../git/worktree-journal'
import { type GitExec, WorktreeProvisioner } from '../git/worktree-provisioner'
import { McpBroker } from '../mcp/mcp-broker'
import { PtyManager } from '../pty/pty-manager'
import { WorkspaceStorage } from '../storage/workspace-storage'
import { initTestLog, readLogs } from '../test-utils/diagnostic-log'
import { removeTempDirBestEffort } from '../test-utils/temp-dir'
import { registerSessionPaths } from '.'
import { installCrashHandlers } from './crash-handlers'

vi.mock('node-pty', () => ({ spawn: vi.fn() }))

const outside = (name: string) => path.join(path.parse(os.tmpdir()).root, name)

const canary = {
  envSecret: 'canary-env-secret-value',
  initialPrompt: 'canary-initial-prompt',
  extraArgs: '--canary-extra-args',
  cwd: outside('canary-cwd-dir'),
  branch: 'canary-branch-name',
  gitStderr: 'canary-git-stderr',
  category: 'canary-role-category',
  guidelines: 'canary-role-guidelines',
  guardrails: 'canary-role-guardrails',
  sessionName: 'canary-session-name',
  ptyOutput: 'canary-pty-output',
  ptyInput: 'canary-pty-input',
  content: 'canary-mcp-content'
}

const session = {
  id: 's1',
  name: canary.sessionName,
  role: canary.sessionName,
  roleSnapshot: {
    roleId: 'r1',
    name: 'Reviewer',
    category: canary.category,
    guidelines: canary.guidelines,
    guardrails: canary.guardrails,
    locale: 'en-US'
  },
  harnessId: 'claude-code',
  cwd: canary.cwd,
  target: { kind: 'wsl', distro: 'Ubuntu' },
  claudeCode: { initialPrompt: canary.initialPrompt, extraArgs: canary.extraArgs }
} as TerminalSessionConfig

describe('diagnostic log leak audit', () => {
  const dir = initTestLog({ CANARY_API_KEY: canary.envSecret })
  const work = mkdtempSync(path.join(os.tmpdir(), 'fofoca-audit-'))

  afterAll(() => {
    removeTempDirBestEffort(dir)
    removeTempDirBestEffort(work)
  })

  it('writes the expected lines and none of the canaries', async () => {
    registerSessionPaths([session])

    // PTY: success, then both failures.
    let onData: (chunk: string) => void = () => {}
    let onExit: (e: { exitCode: number }) => void = () => {}
    const fakePty = {
      pid: 4242,
      onData: (cb: typeof onData) => {
        onData = cb
      },
      onExit: (cb: typeof onExit) => {
        onExit = cb
      },
      write: vi.fn(),
      resize: vi.fn(),
      kill: vi.fn()
    }
    const spawn = vi.mocked(ptyModule.spawn)
    spawn.mockReturnValueOnce(fakePty as never)
    const registry = {
      buildLaunchSpec: (config: TerminalSessionConfig) => ({
        file: 'fake-binary',
        args: [canary.initialPrompt, canary.extraArgs],
        cwd: config.cwd,
        env: {},
        displayCommand: 'fake'
      })
    }
    const pty = new PtyManager(registry as never, {
      onData: vi.fn(),
      onStatus: vi.fn(),
      onExit: vi.fn()
    })
    pty.spawn(session, 80, 24)
    onData(canary.ptyOutput)
    pty.write('s1', canary.ptyInput)
    onExit({ exitCode: 3 })

    expect(() => pty.spawn({ ...session, id: 's2', target: { kind: 'native' } }, 80, 24)).toThrow()
    spawn.mockImplementationOnce(() => {
      throw new Error(`spawn failed in ${canary.cwd} with ${canary.envSecret}`)
    })
    expect(() => pty.spawn({ ...session, id: 's3' }, 80, 24)).toThrow()

    // MCP: delivery, both rejections and a bad token.
    const broker = new McpBroker()
    const port = await broker.start()
    const token = broker.issueToken('s1')
    broker.updateTopology(
      [
        { id: 's1', name: canary.sessionName, harnessId: 'claude-code', status: 'idle' },
        { id: 'peer', name: 'peer', harnessId: 'claude-code', status: 'idle' }
      ],
      [{ id: 'e1', sourceId: 's1', targetId: 'peer', direction: 'bidirectional' }]
    )
    const client = new Client({ name: 'audit', version: '0.1.0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } }
      })
    )
    const send = (to: string, content: string) =>
      client.callTool({ name: 'fofoca_send_message', arguments: { to, content } })
    await send('peer', canary.content)
    await send(`${canary.sessionName}-unknown`, canary.content)
    await send('peer', canary.content.repeat(4000))
    await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: { Authorization: 'Bearer canary-bad-token' },
      body: '{}'
    })

    // Uncaught exception quoting the token and cwd, while the token is still registered.
    const proc = new EventEmitter()
    installCrashHandlers(new EventEmitter() as never, proc)
    proc.emit('uncaughtExceptionMonitor', new Error(`token ${token} at ${canary.cwd}`))
    await client.close()
    await broker.stop()

    // Worktree: a failed `git worktree add`.
    const exec: GitExec = async (_target, _cwd, args, options) => {
      if (args[1] === 'add') {
        options.onStderr?.(`${canary.gitStderr}\n`)
        return { ok: false, failure: 'exit', exitCode: 128 }
      }
      if (args[0] === 'rev-parse' && args.includes('--git-common-dir')) {
        return { ok: true, stdout: `${canary.cwd}/.git\n` } as never
      }
      // Branch does not exist; the base ref does.
      if (args[3]?.startsWith('refs/heads/')) return { ok: false, failure: 'exit', exitCode: 1 }
      return { ok: true, stdout: '' } as never
    }
    const provisioner = new WorktreeProvisioner({
      journal: new WorktreeJournal(path.join(work, 'journal.json')),
      exec,
      pathProbe: async () => 'missing'
    })
    const added = await provisioner.provision({
      sessionId: 's4',
      target: { kind: 'native' },
      repoToplevel: canary.cwd,
      path: `${canary.cwd}-wt`,
      branch: canary.branch,
      baseRef: 'main'
    })
    expect(added).toMatchObject({ ok: false, reason: 'git-error' })

    // Storage: a corrupt workspace file quoting a canary.
    const file = path.join(work, 'workspace.json')
    writeFileSync(file, `{"name":${canary.sessionName}`)
    new WorkspaceStorage(file).load()

    const logs = readLogs(dir)
    for (const value of [...Object.values(canary), token, 'canary']) {
      expect(logs).not.toContain(value)
    }
    for (const expected of [
      '[pty] spawn {"sessionId":"s1","harnessId":"claude-code","role":"Reviewer"',
      '"binary":"fake-binary","cwd":"~/<workspace>","hasInitialPrompt":true,"extraArgsCount":1',
      '[pty] spawned {"sessionId":"s1","pid":4242}',
      '[WARN] [pty] exit {"sessionId":"s1","exitCode":3}',
      '[ERROR] [pty] spawn failed {"sessionId":"s2"',
      '[ERROR] [pty] spawn failed {"sessionId":"s3"',
      'spawn failed in ~/<workspace> with [REDACTED]',
      '[mcp] started',
      '[mcp] message delivered {"fromSessionId":"s1","toSessionId":"peer","edgeId":"e1"',
      '"reason":"not_found"',
      '"reason":"payload-too-large"',
      '[mcp] request rejected {"status":401,"reason":"Unauthorized"}',
      '[mcp] stopped',
      'token [REDACTED] at ~/<workspace>',
      '[WARN] [worktree] add {"sessionId":"s4","step":"add","exitCode":128,"category":"unknown"}',
      '[storage] workspace unreadable, using defaults',
      'SyntaxError: Invalid JSON'
    ]) {
      expect(logs).toContain(expected)
    }
  })
})
