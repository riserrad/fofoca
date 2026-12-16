import type { UpdateAvailable } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { afterDismiss } from './update-banner'

const makeUpdate = (latestVersion: string): UpdateAvailable => ({
  status: 'update-available',
  currentVersion: '1.0.0',
  latestVersion,
  releaseUrl: `https://github.com/ricardobf/fofoca/releases/tag/v${latestVersion}`
})

describe('afterDismiss', () => {
  it('clears the state when the dismissed version matches', () => {
    const current = makeUpdate('1.2.0')
    expect(afterDismiss(current, '1.2.0')).toBeNull()
  })

  it('keeps a newer pushed version when an older version is dismissed', () => {
    const newer = makeUpdate('1.3.0')
    expect(afterDismiss(newer, '1.2.0')).toEqual(newer)
  })

  it('keeps null as null', () => {
    expect(afterDismiss(null, '1.2.0')).toBeNull()
  })
})
