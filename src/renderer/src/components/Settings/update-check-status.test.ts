import { describe, expect, it } from 'vitest'
import { describeUpdateCheck } from './update-check-status'

describe('describeUpdateCheck', () => {
  it('returns null when idle', () => {
    expect(describeUpdateCheck({ phase: 'idle' })).toBeNull()
  })

  it('returns neutral checking state while in flight', () => {
    expect(describeUpdateCheck({ phase: 'checking' })).toEqual({
      tone: 'neutral',
      key: 'settings.update.checking'
    })
  })

  it('maps up-to-date with currentVersion', () => {
    expect(
      describeUpdateCheck({
        phase: 'done',
        result: { status: 'up-to-date', currentVersion: '0.1.0', latestVersion: '0.1.0' }
      })
    ).toEqual({
      tone: 'success',
      key: 'settings.update.upToDate',
      params: { version: '0.1.0' }
    })
  })

  it('maps update-available with latestVersion and releaseUrl', () => {
    expect(
      describeUpdateCheck({
        phase: 'done',
        result: {
          status: 'update-available',
          currentVersion: '0.1.0',
          latestVersion: '0.2.0',
          releaseUrl: 'https://github.com/riserrad/fofoca/releases/tag/v0.2.0'
        }
      })
    ).toEqual({
      tone: 'info',
      key: 'settings.update.available',
      params: { version: '0.2.0' },
      releaseUrl: 'https://github.com/riserrad/fofoca/releases/tag/v0.2.0'
    })
  })

  it('maps offline', () => {
    expect(
      describeUpdateCheck({
        phase: 'done',
        result: { status: 'offline' }
      })
    ).toEqual({
      tone: 'warning',
      key: 'settings.update.offline'
    })
  })

  it('maps rate-limited without resetAt', () => {
    expect(
      describeUpdateCheck({
        phase: 'done',
        result: { status: 'rate-limited' }
      })
    ).toEqual({
      tone: 'warning',
      key: 'settings.update.rateLimited'
    })
  })

  it('maps rate-limited with resetAt using provided formatter', () => {
    const resetAt = 1_700_000_000_000
    expect(
      describeUpdateCheck(
        {
          phase: 'done',
          result: { status: 'rate-limited', resetAt }
        },
        (ms) => `T:${ms}`
      )
    ).toEqual({
      tone: 'warning',
      key: 'settings.update.rateLimitedUntil',
      params: { time: `T:${resetAt}` }
    })
  })

  it('maps error with and without message', () => {
    expect(
      describeUpdateCheck({
        phase: 'done',
        result: { status: 'error', message: 'HTTP 500' }
      })
    ).toEqual({
      tone: 'error',
      key: 'settings.update.error',
      errorMessage: 'HTTP 500'
    })

    expect(
      describeUpdateCheck({
        phase: 'done',
        result: { status: 'error' }
      })
    ).toEqual({
      tone: 'error',
      key: 'settings.update.error'
    })
  })
})
