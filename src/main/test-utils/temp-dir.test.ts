import { rmSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { removeTempDirBestEffort } from './temp-dir'

vi.mock('node:fs', () => ({ rmSync: vi.fn() }))

describe('removeTempDirBestEffort', () => {
  afterEach(() => {
    vi.mocked(rmSync).mockReset()
    vi.restoreAllMocks()
  })

  it('removes recursively and lets Node retry transient Windows locks', () => {
    removeTempDirBestEffort('/tmp/fofoca-x')
    expect(rmSync).toHaveBeenCalledWith('/tmp/fofoca-x', {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100
    })
  })

  it('warns instead of throwing when the directory stays locked', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(rmSync).mockImplementation(() => {
      throw Object.assign(new Error('resource busy or locked'), { code: 'EBUSY' })
    })
    expect(() => removeTempDirBestEffort('/tmp/fofoca-x')).not.toThrow()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('/tmp/fofoca-x (EBUSY)'))
  })
})
