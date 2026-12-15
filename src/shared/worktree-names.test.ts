import { describe, expect, it } from 'vitest'
import { findClaudeWorktreeFlag } from './extra-args'
import {
  isValidWorktreeBranchName,
  isValidWorktreeSlug,
  suggestWorktreeName,
  withNameSuffix,
  worktreeSlugForBranch
} from './worktree-names'

describe('suggestWorktreeName', () => {
  it('derives a branch-safe name from a role or session name', () => {
    expect(suggestWorktreeName('Reviewer')).toBe('reviewer')
    expect(suggestWorktreeName('Agent 3')).toBe('agent-3')
    expect(suggestWorktreeName('  Revisor de Código!  ')).toBe('revisor-de-codigo')
    expect(suggestWorktreeName('Front/End  QA')).toBe('front-end-qa')
  })

  it('falls back when nothing usable is left', () => {
    expect(suggestWorktreeName('')).toBe('session')
    expect(suggestWorktreeName('***')).toBe('session')
  })

  it('always yields a valid branch name and folder slug', () => {
    for (const source of ['Reviewer', 'a'.repeat(300), 'é-ã-ç', '-x-', '...']) {
      const name = suggestWorktreeName(source)
      expect(isValidWorktreeBranchName(name)).toBe(true)
      expect(isValidWorktreeSlug(worktreeSlugForBranch(name))).toBe(true)
    }
  })
})

describe('withNameSuffix', () => {
  it('keeps the bare name first, then numbers from 2', () => {
    expect(withNameSuffix('reviewer', 1)).toBe('reviewer')
    expect(withNameSuffix('reviewer', 2)).toBe('reviewer-2')
    expect(withNameSuffix('reviewer', 13)).toBe('reviewer-13')
  })

  it('never exceeds the name length limit', () => {
    const long = 'a'.repeat(100)
    const suffixed = withNameSuffix(long, 12)
    expect(suffixed).toHaveLength(100)
    expect(suffixed.endsWith('-12')).toBe(true)
    expect(isValidWorktreeBranchName(suffixed)).toBe(true)
  })
})

describe('isValidWorktreeBranchName', () => {
  it('accepts portable branch names, including namespaces', () => {
    for (const ok of ['reviewer', 'reviewer-2', 'feat/login', 'fix_1.2', 'A/b/c']) {
      expect(isValidWorktreeBranchName(ok)).toBe(true)
    }
  })

  it('rejects names git or the folder slug would not accept', () => {
    for (const bad of [
      '',
      'HEAD',
      '-x',
      'a..b',
      'a/',
      '/a',
      'a//b',
      '.hidden',
      'a/.b',
      'x.lock',
      'x.',
      'has space',
      'a:b',
      'a~1',
      'a^',
      'ç',
      'x'.repeat(101)
    ]) {
      expect(isValidWorktreeBranchName(bad)).toBe(false)
    }
  })

  it('maps namespaces to a single folder segment', () => {
    expect(worktreeSlugForBranch('feat/login')).toBe('feat-login')
    expect(isValidWorktreeSlug(worktreeSlugForBranch('feat/login'))).toBe(true)
  })
})

describe('findClaudeWorktreeFlag (P11)', () => {
  it('detects every spelling of the native worktree flag', () => {
    expect(findClaudeWorktreeFlag('-w')).toBe('-w')
    expect(findClaudeWorktreeFlag('--verbose --worktree')).toBe('--worktree')
    expect(findClaudeWorktreeFlag('--worktree=reviewer')).toBe('--worktree=reviewer')
    expect(findClaudeWorktreeFlag('-wreviewer')).toBe('-wreviewer')
    expect(findClaudeWorktreeFlag('-cw')).toBe('-cw')
    expect(findClaudeWorktreeFlag('"--worktree"')).toBe('--worktree')
  })

  it('ignores other flags, values and the positional prompt', () => {
    expect(findClaudeWorktreeFlag(undefined)).toBeUndefined()
    expect(findClaudeWorktreeFlag('')).toBeUndefined()
    expect(findClaudeWorktreeFlag('--verbose --model opus')).toBeUndefined()
    expect(findClaudeWorktreeFlag('--worktrees-dir x')).toBeUndefined()
    expect(findClaudeWorktreeFlag('--append-system-prompt "use -w carefully"')).toBeUndefined()
    expect(findClaudeWorktreeFlag('-- -w')).toBeUndefined()
  })
})
