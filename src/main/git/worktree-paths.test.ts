import { describe, expect, it } from 'vitest'
import type { ExecutionTarget } from '../../shared/types'
import {
  defaultWorktreeRoot,
  isAbsoluteTargetPath,
  isValidWorktreeSlug,
  joinWorktreePath
} from './worktree-paths'

const native: ExecutionTarget = { kind: 'native' }
const wsl: ExecutionTarget = { kind: 'wsl', distro: 'Ubuntu' }

describe('defaultWorktreeRoot', () => {
  it('is a sibling <repo>-worktrees folder of the main checkout (Windows)', () => {
    expect(defaultWorktreeRoot(native, 'C:/dev/fofoca/.git', 'win32')).toBe(
      'C:\\dev\\fofoca-worktrees'
    )
    expect(defaultWorktreeRoot(native, 'C:/dev/fofoca/.git/', 'win32')).toBe(
      'C:\\dev\\fofoca-worktrees'
    )
  })

  it('is derived from the common dir, so linked worktrees do not nest roots (POSIX/WSL)', () => {
    expect(defaultWorktreeRoot(wsl, '/home/u/app/.git', 'win32')).toBe('/home/u/app-worktrees')
    expect(defaultWorktreeRoot(native, '/Users/u/app/.git', 'darwin')).toBe(
      '/Users/u/app-worktrees'
    )
  })

  it('handles bare repositories', () => {
    expect(defaultWorktreeRoot(native, '/srv/app.git', 'linux')).toBe('/srv/app-worktrees')
  })
})

describe('path helpers', () => {
  it('joins with the target separator', () => {
    expect(joinWorktreePath(native, 'C:\\dev\\x-worktrees\\', 'a', 'win32')).toBe(
      'C:\\dev\\x-worktrees\\a'
    )
    expect(joinWorktreePath(wsl, '/home/u/x-worktrees/', 'a', 'win32')).toBe(
      '/home/u/x-worktrees/a'
    )
  })

  it('checks absoluteness in the target convention', () => {
    expect(isAbsoluteTargetPath(native, 'C:\\dev', 'win32')).toBe(true)
    expect(isAbsoluteTargetPath(native, '\\\\server\\share\\x', 'win32')).toBe(true)
    expect(isAbsoluteTargetPath(native, '\\dev', 'win32')).toBe(false)
    expect(isAbsoluteTargetPath(native, 'dev', 'win32')).toBe(false)
    expect(isAbsoluteTargetPath(wsl, '/home/u', 'win32')).toBe(true)
    expect(isAbsoluteTargetPath(wsl, 'C:\\dev', 'win32')).toBe(false)
    expect(isAbsoluteTargetPath(native, '/home/u', 'linux')).toBe(true)
  })

  it('accepts only single, portable path segments as slugs', () => {
    for (const ok of ['reviewer', 'reviewer-2', 'feat_x.y']) {
      expect(isValidWorktreeSlug(ok)).toBe(true)
    }
    for (const bad of ['', '.', '..', '-rf', 'a/b', 'a\\b', 'c:', 'x.', 'x ', 'a\u0000b', 'a*']) {
      expect(isValidWorktreeSlug(bad)).toBe(false)
    }
  })
})
