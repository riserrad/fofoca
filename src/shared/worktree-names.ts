import type { ExecutionTarget } from './types'

/**
 * Pure worktree naming/path rules shared by Main (which enforces them) and the Launcher (which
 * validates as the user types). Nothing here touches the filesystem or `process`.
 */

/** Absolute in the target's own convention (drive or UNC on Windows, `/` elsewhere). */
export function isAbsoluteTargetPath(
  target: ExecutionTarget,
  p: string,
  platform: NodeJS.Platform
): boolean {
  if (typeof p !== 'string' || !p) return false
  if (target.kind === 'native' && platform === 'win32') {
    return /^[a-zA-Z]:[\\/]/.test(p) || /^\\\\[^\\]+\\[^\\]+/.test(p)
  }
  return p.startsWith('/')
}

export const MAX_WORKTREE_NAME_LENGTH = 100

/**
 * A worktree directory name: one path segment that is valid on every target filesystem and can
 * never be read as an option or escape its root.
 */
export function isValidWorktreeSlug(slug: string): boolean {
  if (typeof slug !== 'string' || slug.length === 0 || slug.length > MAX_WORKTREE_NAME_LENGTH) {
    return false
  }
  if (slug === '.' || slug === '..' || slug.startsWith('-')) return false
  if (/[. ]$/.test(slug)) return false
  // biome-ignore lint/suspicious/noControlCharactersInRegex: intentional control-char rejection
  return !/[\\/:*?"<>|\x00-\x1f\x7f]/.test(slug)
}

const BRANCH_SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/

/**
 * Branch name accepted by the Launcher: a strict, portable subset of `git check-ref-format`
 * (ASCII segments separated by `/`), so the same name can also be turned into a folder slug.
 */
export function isValidWorktreeBranchName(name: string): boolean {
  if (typeof name !== 'string' || !name || name.length > MAX_WORKTREE_NAME_LENGTH) return false
  if (name === 'HEAD' || name.includes('..')) return false
  return name
    .split('/')
    .every((seg) => BRANCH_SEGMENT.test(seg) && !seg.endsWith('.') && !seg.endsWith('.lock'))
}

/** Folder name for a branch: `feat/x` lives in `<root>/feat-x`. */
export function worktreeSlugForBranch(branch: string): string {
  return branch.replace(/\//g, '-')
}

const SUGGESTION_MAX_LENGTH = 50

/** Turns a session's role or name ("Revisor de Código") into a branch-safe name (`revisor-de-codigo`). */
export function suggestWorktreeName(source: string): string {
  const slug = source
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SUGGESTION_MAX_LENGTH)
    .replace(/-+$/g, '')
  return slug || 'session'
}

/** `reviewer`, `reviewer-2`, `reviewer-3`… (attempt 1 is the bare name). */
export function withNameSuffix(base: string, attempt: number): string {
  if (attempt <= 1) return base
  const suffix = `-${attempt}`
  return `${base.slice(0, MAX_WORKTREE_NAME_LENGTH - suffix.length).replace(/[-./]+$/, '')}${suffix}`
}
