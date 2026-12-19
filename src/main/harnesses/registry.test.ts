import { describe, expect, it } from 'vitest'
import { CONTEXT_RESET_HARNESSES } from '../../shared/context-reset'
import type { HarnessId } from '../../shared/types'
import { HarnessRegistry } from './registry'

describe('HarnessRegistry context reset input', () => {
  const registry = new HarnessRegistry()
  const allIds: HarnessId[] = ['antigravity', 'claude-code', 'shell']

  it('keeps CONTEXT_RESET_HARNESSES in sync with adapters defining contextResetInput', () => {
    const withInput = allIds.filter((id) => registry.getContextResetInput(id) !== undefined)
    expect([...withInput].sort()).toEqual([...CONTEXT_RESET_HARNESSES].sort())
  })

  it('submits /clear with a separate Enter step for agy and claude', () => {
    expect(registry.getContextResetInput('antigravity')).toEqual(['/clear', '\r'])
    expect(registry.getContextResetInput('claude-code')).toEqual(['/clear', '\r'])
    expect(registry.getContextResetInput('shell')).toBeUndefined()
  })
})
