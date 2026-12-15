import { CWD_NOT_FOUND_ERROR_PREFIX, WORKTREE_FAILED_ERROR_PREFIX } from '@shared/types'
import type { TranslationKey } from './en-US'

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string

const WORKTREE_FAILURE_KEYS: Record<string, TranslationKey> = {
  'invalid-request': 'worktree.failure.invalid-request',
  'not-repo': 'worktree.failure.not-repo',
  'git-missing': 'worktree.failure.git-missing',
  timeout: 'worktree.failure.timeout',
  'branch-exists': 'worktree.failure.branch-exists',
  'branch-in-use': 'worktree.failure.branch-in-use',
  'path-exists': 'worktree.failure.path-exists',
  'base-ref-missing': 'worktree.failure.base-ref-missing',
  cancelled: 'worktree.failure.cancelled',
  'git-error': 'worktree.failure.git-error',
  interrupted: 'worktree.failure.interrupted',
  'cleanup-incomplete': 'worktree.failure.cleanup-incomplete',
  error: 'worktree.failure.error'
}

/** Translation key describing a `WorktreeFailureReason` (unknown reasons read as "unexpected"). */
export function worktreeFailureKey(reason: string): TranslationKey {
  return Object.hasOwn(WORKTREE_FAILURE_KEYS, reason)
    ? WORKTREE_FAILURE_KEYS[reason]
    : 'worktree.failure.error'
}

/** Localizes the message shown when a session fails to start. */
export function formatStartError(t: Translate, message: string | undefined): string {
  if (message?.startsWith(WORKTREE_FAILED_ERROR_PREFIX)) {
    // `worktree-failed:<reason>` optionally followed by git's own output on the next lines.
    const [head, ...details] = message.split('\n')
    const reason = head.slice(WORKTREE_FAILED_ERROR_PREFIX.length)
    const summary = t('terminal.worktreeFailed', { reason: t(worktreeFailureKey(reason)) })
    return details.length > 0 ? `${summary}\n${details.join('\n')}` : summary
  }
  const idx = message?.indexOf(CWD_NOT_FOUND_ERROR_PREFIX) ?? -1
  if (message && idx !== -1) {
    return t('terminal.cwdNotFound', {
      path: message.slice(idx + CWD_NOT_FOUND_ERROR_PREFIX.length)
    })
  }
  return t('terminal.startFailed', { message: message || t('terminal.unknownError') })
}
