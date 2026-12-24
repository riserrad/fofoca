import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { initTestLog, readLogs } from '../test-utils/diagnostic-log'
import { markInterruptedProvisioning, WorkspaceStorage } from './workspace-storage'

describe('WorkspaceStorage', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('returns default snapshot when file does not exist', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-store-'))
    tempDirs.push(dir)
    const storage = new WorkspaceStorage(path.join(dir, 'workspace.json'))

    expect(storage.load()).toEqual({
      version: 1,
      locale: 'en-US',
      viewMode: 'tabs',
      sessions: [],
      edges: [],
      recentCwds: [],
      mcpAutoWake: true
    })
  })

  it('falls back safely when JSON is corrupt', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-store-'))
    tempDirs.push(dir)
    const file = path.join(dir, 'workspace.json')
    writeFileSync(file, '{not valid json', 'utf8')

    const storage = new WorkspaceStorage(file)
    expect(storage.load().sessions).toEqual([])
  })

  it('saves and reloads sessions, edges, and recentCwds atomically', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-store-'))
    tempDirs.push(dir)
    const storage = new WorkspaceStorage(path.join(dir, 'nested', 'workspace.json'))

    storage.save({
      version: 1,
      locale: 'pt-BR',
      viewMode: 'tabs',
      activeSessionId: 's1',
      recentCwds: ['C:\\dev\\fofoca'],
      edges: [{ id: 'e1', sourceId: 's1', targetId: 's2', direction: 'bidirectional' }],
      sessions: [
        {
          id: 's1',
          name: 'Arquiteto',
          role: 'Lead',
          color: '#38bdf8',
          harnessId: 'antigravity',
          cwd: 'C:\\dev\\fofoca',
          target: { kind: 'native' },
          order: 0,
          canvasRect: { x: 48, y: 48, width: 480, height: 360 },
          createdAt: 123456
        }
      ]
    })

    const loaded = storage.load()
    expect(loaded.locale).toBe('pt-BR')
    expect(loaded.activeSessionId).toBe('s1')
    expect(loaded.sessions).toHaveLength(1)
    expect(loaded.sessions[0].name).toBe('Arquiteto')
    expect(loaded.edges).toHaveLength(1)
    expect(loaded.recentCwds).toEqual(['C:\\dev\\fofoca'])
  })

  it('persists canvas mode, viewport, session canvas flags, handles, and filters self-loop edges', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-store-'))
    tempDirs.push(dir)
    const storage = new WorkspaceStorage(path.join(dir, 'workspace.json'))

    storage.save({
      version: 1,
      locale: 'en-US',
      viewMode: 'canvas',
      canvasViewport: { x: 120, y: -40, zoom: 0.85 },
      recentCwds: [],
      edges: [
        {
          id: 'valid-edge',
          sourceId: 's1',
          targetId: 's2',
          sourceHandle: 'right',
          targetHandle: 'left',
          direction: 'unidirectional',
          label: 'review'
        },
        {
          id: 'self-loop',
          sourceId: 's1',
          targetId: 's1',
          direction: 'bidirectional'
        }
      ],
      sessions: [
        {
          id: 's1',
          name: 'Agent 1',
          color: '#38bdf8',
          harnessId: 'antigravity',
          cwd: 'C:\\dev\\fofoca',
          target: { kind: 'native' },
          order: 0,
          inCanvas: true,
          canvasCollapsed: true,
          canvasRect: { x: 64, y: 64, width: 520, height: 380 },
          createdAt: 123456
        }
      ]
    })

    const loaded = storage.load()
    expect(loaded.viewMode).toBe('canvas')
    expect(loaded.canvasViewport).toEqual({ x: 120, y: -40, zoom: 0.85 })
    expect(loaded.sessions[0].inCanvas).toBe(true)
    expect(loaded.sessions[0].canvasCollapsed).toBe(true)
    expect(loaded.edges).toEqual([
      {
        id: 'valid-edge',
        sourceId: 's1',
        targetId: 's2',
        sourceHandle: 'right',
        targetHandle: 'left',
        direction: 'unidirectional',
        label: 'review'
      }
    ])
  })

  it('loads a legacy v1 snapshot without worktree fields and loses no data', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-store-'))
    tempDirs.push(dir)
    const file = path.join(dir, 'workspace.json')
    const session = {
      id: 's1',
      name: 'Old',
      color: '#38bdf8',
      harnessId: 'shell',
      cwd: '/tmp',
      target: { kind: 'native' },
      order: 0,
      canvasRect: { x: 0, y: 0, width: 400, height: 300 },
      createdAt: 1
    }
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        viewMode: 'tabs',
        sessions: [session],
        edges: [],
        recentCwds: ['/tmp']
      }),
      'utf8'
    )
    const loaded = new WorkspaceStorage(file).load()
    expect(loaded.sessions).toEqual([session])
    expect(loaded.recentCwds).toEqual(['/tmp'])
    expect(loaded.worktreeRootOverrides).toBeUndefined()
  })

  it('round-trips session worktree metadata and worktreeRootOverrides', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-store-'))
    tempDirs.push(dir)
    const storage = new WorkspaceStorage(path.join(dir, 'workspace.json'))
    const worktree = {
      path: '/repo-worktrees/feat-x',
      branch: 'feat-x',
      baseRef: 'main',
      repoId: '/repo/.git',
      createdByFofoca: true,
      state: 'provisioning' as const,
      createdAt: 99
    }
    const worktreeRootOverrides = [
      { target: { kind: 'native' as const }, repoId: '/repo/.git', root: '/custom' },
      { target: { kind: 'wsl' as const, distro: 'Ubuntu' }, repoId: '/r2/.git', root: '/home/u/wt' }
    ]

    storage.save({
      version: 1,
      viewMode: 'tabs',
      edges: [],
      recentCwds: [],
      worktreeRootOverrides,
      sessions: [
        {
          id: 's1',
          name: 'WT',
          color: '#38bdf8',
          harnessId: 'claude-code',
          cwd: worktree.path,
          target: { kind: 'native' },
          worktree,
          order: 0,
          canvasRect: { x: 0, y: 0, width: 400, height: 300 },
          createdAt: 1
        }
      ]
    })

    const loaded = storage.load()
    expect(loaded.sessions[0].worktree).toEqual(worktree)
    expect(loaded.worktreeRootOverrides).toEqual(worktreeRootOverrides)
  })

  it('drops malformed worktree metadata and override entries without failing the load', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-store-'))
    tempDirs.push(dir)
    const file = path.join(dir, 'workspace.json')
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        sessions: [{ id: 's1', name: 'x', worktree: { path: 5 } }],
        worktreeRootOverrides: [
          { target: { kind: 'bogus' }, repoId: 'a', root: '/x' },
          { target: { kind: 'native' }, repoId: '', root: '/x' }
        ]
      }),
      'utf8'
    )
    const loaded = new WorkspaceStorage(file).load()
    expect(loaded.sessions).toHaveLength(1)
    expect(loaded.sessions[0].worktree).toBeUndefined()
    expect(loaded.worktreeRootOverrides).toBeUndefined()
  })

  it('preserves mcpAutoWake when explicitly set to false and defaults to true when omitted', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-store-'))
    tempDirs.push(dir)
    const file = path.join(dir, 'workspace.json')
    const storage = new WorkspaceStorage(file)

    storage.save({
      version: 1,
      locale: 'en-US',
      viewMode: 'tabs',
      sessions: [],
      edges: [],
      recentCwds: [],
      mcpAutoWake: false
    })
    expect(storage.load().mcpAutoWake).toBe(false)

    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        locale: 'en-US',
        viewMode: 'tabs',
        sessions: [],
        edges: [],
        recentCwds: []
      }),
      'utf8'
    )
    expect(storage.load().mcpAutoWake).toBe(true)
  })

  it('marks sessions persisted mid-provisioning as failed on boot and leaves others alone', () => {
    const base = {
      color: '#38bdf8',
      harnessId: 'shell' as const,
      cwd: '/r-worktrees/a',
      target: { kind: 'native' as const },
      order: 0,
      canvasRect: { x: 0, y: 0, width: 400, height: 300 },
      createdAt: 1
    }
    const worktree = {
      path: '/r-worktrees/a',
      branch: 'a',
      baseRef: 'main',
      repoId: '/r/.git',
      createdByFofoca: true,
      createdAt: 1
    }
    const { snapshot, interruptedSessionIds } = markInterruptedProvisioning({
      version: 1,
      viewMode: 'tabs',
      edges: [],
      recentCwds: [],
      sessions: [
        { ...base, id: 'p', name: 'p', worktree: { ...worktree, state: 'provisioning' } },
        { ...base, id: 'r', name: 'r', worktree: { ...worktree, state: 'ready' } },
        { ...base, id: 'n', name: 'n' }
      ]
    })
    expect(interruptedSessionIds).toEqual(['p'])
    expect(snapshot.sessions.map((s) => s.worktree?.state)).toEqual(['failed', 'ready', undefined])
  })

  it('validates role snapshots on save and load, with or without a worktree', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fofoca-store-'))
    tempDirs.push(dir)
    const file = path.join(dir, 'workspace.json')
    const roleSnapshot = {
      roleId: 'builtin:tester',
      name: 'Tester',
      category: 'Software Engineering',
      guidelines: 'Test it.',
      locale: 'en-US' as const
    }
    const session = {
      id: 's1',
      name: 'S1',
      color: '#fff',
      harnessId: 'shell' as const,
      cwd: '',
      target: { kind: 'native' as const },
      order: 0,
      canvasRect: { x: 0, y: 0, width: 1, height: 1 },
      createdAt: 1
    }
    const sessions = [
      { ...session, role: 'stale label', roleSnapshot },
      { ...session, id: 's2', role: 'Kept', roleSnapshot: { ...roleSnapshot, locale: 'x' } },
      { ...session, id: 's3', role: 'Legacy' }
    ]
    const expected = [
      { ...session, role: 'Tester', roleSnapshot },
      { ...session, id: 's2', role: 'Kept' },
      { ...session, id: 's3', role: 'Legacy' }
    ]
    const storage = new WorkspaceStorage(file)

    storage.save({ ...storage.load(), sessions: sessions as never })
    expect(JSON.parse(readFileSync(file, 'utf8')).sessions).toEqual(expected)

    writeFileSync(file, JSON.stringify({ version: 1, sessions }), 'utf8')
    expect(storage.load().sessions).toEqual(expected)
  })
})

describe('WorkspaceStorage diagnostic log', () => {
  it('logs a failed save and rethrows', () => {
    const dir = initTestLog()
    const blocker = path.join(dir, 'file')
    writeFileSync(blocker, '')
    const storage = new WorkspaceStorage(path.join(blocker, 'workspace.json'))
    expect(() => storage.save(storage.load())).toThrow()
    expect(readLogs(dir)).toContain('[ERROR] [storage] workspace save failed')
    rmSync(dir, { recursive: true, force: true })
  })
})
