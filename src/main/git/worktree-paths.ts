import path from 'node:path'
import type { ExecutionTarget } from '../../shared/types'

type PathApi = typeof path.posix

/** Path semantics of the target: WSL and macOS/Linux are POSIX; native Windows is win32. */
export function targetPathApi(target: ExecutionTarget, platform = process.platform): PathApi {
  return target.kind === 'native' && platform === 'win32' ? path.win32 : path.posix
}

function trimTrailingSeparators(api: PathApi, p: string): string {
  const normalized = api.normalize(p)
  const root = api.parse(normalized).root
  return normalized.length > root.length ? normalized.replace(/[\\/]+$/, '') : normalized
}

/** Absolute in the target's own convention (drive or UNC on Windows, `/` elsewhere). */
export function isAbsoluteTargetPath(
  target: ExecutionTarget,
  p: string,
  platform = process.platform
): boolean {
  if (typeof p !== 'string' || !p) return false
  if (target.kind === 'native' && platform === 'win32') {
    return /^[a-zA-Z]:[\\/]/.test(p) || /^\\\\[^\\]+\\[^\\]+/.test(p)
  }
  return p.startsWith('/')
}

/**
 * A worktree directory name: one path segment that is valid on every target filesystem and can
 * never be read as an option or escape its root.
 */
export function isValidWorktreeSlug(slug: string): boolean {
  if (typeof slug !== 'string' || slug.length === 0 || slug.length > 100) return false
  if (slug === '.' || slug === '..' || slug.startsWith('-')) return false
  if (/[. ]$/.test(slug)) return false
  // biome-ignore lint/suspicious/noControlCharactersInRegex: intentional control-char rejection
  return !/[\\/:*?"<>|\x00-\x1f\x7f]/.test(slug)
}

/**
 * Default root for new worktrees (P7/P8): `<main-toplevel>/../<repo>-worktrees`. It is derived
 * from `--git-common-dir`, so a session already inside a linked worktree still lands next to the
 * main checkout (no `x-worktrees/y-worktrees` nesting).
 */
export function defaultWorktreeRoot(
  target: ExecutionTarget,
  absoluteCommonDir: string,
  platform = process.platform
): string {
  const api = targetPathApi(target, platform)
  const commonDir = trimTrailingSeparators(api, absoluteCommonDir)
  const base = api.basename(commonDir)
  // Non-bare repo: `<toplevel>/.git`. Bare repo: `<name>.git` is itself the repository.
  const mainToplevel = base === '.git' ? api.dirname(commonDir) : commonDir
  const repoName = api.basename(mainToplevel).replace(/\.git$/, '') || 'repo'
  return api.join(api.dirname(mainToplevel), `${repoName}-worktrees`)
}

export function joinWorktreePath(
  target: ExecutionTarget,
  root: string,
  slug: string,
  platform = process.platform
): string {
  const api = targetPathApi(target, platform)
  return api.join(trimTrailingSeparators(api, root), slug)
}
