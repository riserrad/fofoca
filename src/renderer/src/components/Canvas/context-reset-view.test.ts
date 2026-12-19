import type { TerminalSessionConfig } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { buildContextResetCandidates } from './context-reset-view'

const session = (id: string, harnessId: TerminalSessionConfig['harnessId']) =>
  ({ id, harnessId }) as TerminalSessionConfig

describe('buildContextResetCandidates', () => {
  it('defaults a session without runtime to exited and without MCP summary to clean', () => {
    expect(buildContextResetCandidates([session('a', 'claude-code')], {}, {})).toEqual([
      { id: 'a', harnessId: 'claude-code', status: 'exited', userInputDirty: false }
    ])
  })

  it('uses runtime status and MCP dirty flag when present', () => {
    expect(
      buildContextResetCandidates(
        [session('a', 'antigravity'), session('b', 'shell')],
        { a: { status: 'idle' }, b: { status: 'busy' } },
        { a: { userInputDirty: true } }
      )
    ).toEqual([
      { id: 'a', harnessId: 'antigravity', status: 'idle', userInputDirty: true },
      { id: 'b', harnessId: 'shell', status: 'busy', userInputDirty: false }
    ])
  })
})
