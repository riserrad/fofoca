import { describe, expect, it } from 'vitest'
import {
  InboxPayloadTooLargeError,
  InboxStore,
  MAX_MESSAGES_PER_SESSION,
  MAX_PAYLOAD_BYTES
} from './inbox-store'

describe('InboxStore', () => {
  it('enqueues messages and marks them as read on read(), unless peek is true', () => {
    const store = new InboxStore()
    store.enqueue({
      fromSessionId: 'a1',
      fromName: 'Architect',
      toSessionId: 'b1',
      edgeId: 'e1',
      content: 'First'
    })
    store.enqueue({
      fromSessionId: 'c1',
      fromName: 'Critic',
      toSessionId: 'b1',
      edgeId: 'e2',
      content: 'Second'
    })

    expect(store.getUnreadCount('b1')).toBe(2)
    expect(store.getUnreadCountFrom('b1', 'a1')).toBe(1)
    expect(store.getUnreadSenderNames('b1')).toEqual(['Architect', 'Critic'])

    const peeked = store.read('b1', { peek: true, limit: 1 })
    expect(peeked).toHaveLength(1)
    expect(peeked[0].content).toBe('First')
    expect(store.getUnreadCount('b1')).toBe(2)

    const firstRead = store.read('b1', { limit: 1 })
    expect(firstRead).toHaveLength(1)
    expect(firstRead[0].content).toBe('First')
    expect(store.getUnreadCount('b1')).toBe(1)
    expect(store.getUnreadCountFrom('b1', 'a1')).toBe(0)

    const secondRead = store.read('b1')
    expect(secondRead).toHaveLength(1)
    expect(secondRead[0].content).toBe('Second')
    expect(store.getUnreadCount('b1')).toBe(0)
    expect(store.read('b1')).toEqual([])
  })

  it('evicts oldest messages beyond the 100-message ring buffer limit', () => {
    const store = new InboxStore()
    for (let i = 1; i <= MAX_MESSAGES_PER_SESSION + 5; i++) {
      store.enqueue({
        fromSessionId: 'a1',
        fromName: 'Architect',
        toSessionId: 'b1',
        edgeId: 'e1',
        content: `msg-${i}`
      })
    }

    expect(store.getUnreadCount('b1')).toBe(MAX_MESSAGES_PER_SESSION)
    const messages = store.read('b1')
    expect(messages).toHaveLength(MAX_MESSAGES_PER_SESSION)
    expect(messages[0].content).toBe('msg-6')
    expect(messages[messages.length - 1].content).toBe(`msg-${MAX_MESSAGES_PER_SESSION + 5}`)
  })

  it('enforces the 64 KB UTF-8 payload limit', () => {
    const store = new InboxStore()
    const exactLimit = 'a'.repeat(MAX_PAYLOAD_BYTES)
    expect(() =>
      store.enqueue({
        fromSessionId: 'a1',
        fromName: 'Architect',
        toSessionId: 'b1',
        edgeId: 'e1',
        content: exactLimit
      })
    ).not.toThrow()

    // Multi-byte UTF-8 character ('é' is 2 bytes)
    const overLimit = 'é'.repeat(MAX_PAYLOAD_BYTES / 2 + 1)
    expect(() =>
      store.enqueue({
        fromSessionId: 'a1',
        fromName: 'Architect',
        toSessionId: 'b1',
        edgeId: 'e1',
        content: overLimit
      })
    ).toThrow(InboxPayloadTooLargeError)
  })

  it('clears a session inbox without affecting other sessions', () => {
    const store = new InboxStore()
    store.enqueue({
      fromSessionId: 'a1',
      fromName: 'Architect',
      toSessionId: 'b1',
      edgeId: 'e1',
      content: 'hello b1'
    })
    store.enqueue({
      fromSessionId: 'a1',
      fromName: 'Architect',
      toSessionId: 'b2',
      edgeId: 'e2',
      content: 'hello b2'
    })

    store.clearSession('b1')
    expect(store.getUnreadCount('b1')).toBe(0)
    expect(store.getUnreadCount('b2')).toBe(1)
  })
})
