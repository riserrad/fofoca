import type { UpdateAvailable } from '@shared/types'

/**
 * Clears the banner state after dismissing `dismissedVersion`, unless a
 * different (newer) update has already replaced it in the meantime.
 */
export function afterDismiss(
  current: UpdateAvailable | null,
  dismissedVersion: string
): UpdateAvailable | null {
  if (!current) return null
  return current.latestVersion === dismissedVersion ? null : current
}
