import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { WorkspaceStorage } from './workspace-storage'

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
      recentCwds: []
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
})
