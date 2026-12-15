import { describe, expect, it, vi } from 'vitest'
import type { ExecutionTarget } from '../../shared/types'
import type { GitHeadProbeResult } from '../git/git-service'
import { GitMetadataCache } from './git-metadata-cache'

const native: ExecutionTarget = { kind: 'native' }
const repoResult = (branch: string): GitHeadProbeResult => ({
  isRepo: true,
  repoId: '/r/.git',
  branch,
  isLinkedWorktree: false
})

describe('GitMetadataCache', () => {
  it('only probes on refresh; get() is a pure read', async () => {
    const probe = vi.fn(async () => repoResult('main'))
    const cache = new GitMetadataCache({ probe, now: () => 7 })
    expect(cache.get('s')).toBeUndefined()
    cache.get('s')
    expect(probe).not.toHaveBeenCalled()

    await cache.refresh('s', native, '/r')
    expect(cache.get('s')).toEqual({
      repoId: '/r/.git',
      gitBranch: 'main',
      isWorktree: false,
      resolvedAt: 7
    })
    cache.get('s')
    expect(probe).toHaveBeenCalledTimes(1)
  })

  it('reflects a later branch change on the next refresh and notifies', async () => {
    let branch = 'main'
    const onChange = vi.fn()
    const cache = new GitMetadataCache({ probe: async () => repoResult(branch), onChange })
    await cache.refresh('s', native, '/r')
    branch = 'feat/x'
    await cache.refresh('s', native, '/r')
    expect(cache.get('s')?.gitBranch).toBe('feat/x')
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('stores null git fields outside a repo and when the probe throws', async () => {
    const cache = new GitMetadataCache({
      probe: async () => ({ isRepo: false, reason: 'not-repo' }),
      now: () => 1
    })
    await cache.refresh('s', native, '/plain')
    expect(cache.get('s')).toEqual({
      repoId: null,
      gitBranch: null,
      isWorktree: null,
      resolvedAt: 1
    })

    const throwing = new GitMetadataCache({
      probe: async () => {
        throw new Error('boom')
      }
    })
    await throwing.refresh('s', native, '/x')
    expect(throwing.get('s')?.repoId).toBeNull()
  })

  it('keeps the previous snapshot on cancelled probes and drops stale results', async () => {
    const resolvers: Array<(r: GitHeadProbeResult) => void> = []
    const cache = new GitMetadataCache({
      probe: () => new Promise((resolve) => resolvers.push(resolve))
    })
    const first = cache.refresh('s', native, '/r')
    const second = cache.refresh('s', native, '/r')
    resolvers[1](repoResult('new'))
    await second
    resolvers[0](repoResult('old'))
    await first
    expect(cache.get('s')?.gitBranch).toBe('new')

    const third = cache.refresh('s', native, '/r')
    resolvers[2]({ isRepo: false, reason: 'cancelled' })
    await third
    expect(cache.get('s')?.gitBranch).toBe('new')
  })

  it('clear() removes the entry, notifies with null and discards in-flight probes', async () => {
    let resolve!: (r: GitHeadProbeResult) => void
    const onChange = vi.fn()
    const cache = new GitMetadataCache({
      probe: () => new Promise((r) => (resolve = r)),
      onChange
    })
    const pending = cache.refresh('s', native, '/r')
    cache.clear('s')
    resolve(repoResult('main'))
    await pending
    expect(cache.has('s')).toBe(false)
    expect(onChange).not.toHaveBeenCalled()
  })
})
