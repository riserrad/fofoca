import path from 'node:path'
import type { ExecutionTarget } from '../../shared/types'
import {
  isAbsoluteTargetPath as isAbsoluteTargetPathFor,
  isValidWorktreeSlug
} from '../../shared/worktree-names'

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

export { isValidWorktreeSlug }

/** Absolute in the target's own convention (drive or UNC on Windows, `/` elsewhere). */
export function isAbsoluteTargetPath(
  target: ExecutionTarget,
  p: string,
  platform = process.platform
): boolean {
  return isAbsoluteTargetPathFor(target, p, platform)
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
