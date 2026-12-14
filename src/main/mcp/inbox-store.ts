import { randomUUID } from 'node:crypto'
import type { EnqueueMessageInput, InboxMessage, ReadInboxOptions } from './types'

export const MAX_MESSAGES_PER_SESSION = 100
export const MAX_PAYLOAD_BYTES = 64 * 1024

export class InboxPayloadTooLargeError extends Error {
  constructor(byteLength: number) {
    super(
      `Message payload exceeds maximum allowed size (${byteLength} bytes > ${MAX_PAYLOAD_BYTES} bytes).`
    )
    this.name = 'InboxPayloadTooLargeError'
  }
}

/**
 * In-memory per-session ring buffer for inter-agent MCP messages.
 * Stores up to 100 messages per recipient session, each capped at 64 KB UTF-8.
 */
export class InboxStore {
  private readonly boxes = new Map<string, InboxMessage[]>()

  enqueue(input: EnqueueMessageInput): InboxMessage {
    const byteLength = Buffer.byteLength(input.content, 'utf8')
    if (byteLength > MAX_PAYLOAD_BYTES) {
      throw new InboxPayloadTooLargeError(byteLength)
    }

    const message: InboxMessage = {
      id: randomUUID(),
      fromSessionId: input.fromSessionId,
      fromName: input.fromName,
      toSessionId: input.toSessionId,
      edgeId: input.edgeId,
      content: input.content,
      timestamp: Date.now(),
      read: false
    }

    let box = this.boxes.get(input.toSessionId)
    if (!box) {
      box = []
      this.boxes.set(input.toSessionId, box)
    }

    box.push(message)
    if (box.length > MAX_MESSAGES_PER_SESSION) {
      box.shift()
    }

    return { ...message }
  }

  read(sessionId: string, options: ReadInboxOptions = {}): InboxMessage[] {
    const box = this.boxes.get(sessionId)
    if (!box || box.length === 0) {
      return []
    }

    const peek = options.peek === true
    const limit =
      typeof options.limit === 'number' && Number.isFinite(options.limit)
        ? Math.max(0, Math.floor(options.limit))
        : Number.POSITIVE_INFINITY

    if (limit === 0) {
      return []
    }

    const result: InboxMessage[] = []
    for (const msg of box) {
      if (msg.read) {
        continue
      }
      if (!peek) {
        msg.read = true
      }
      result.push({ ...msg })
      if (result.length >= limit) {
        break
      }
    }

    return result
  }

  getUnreadCount(sessionId: string): number {
    const box = this.boxes.get(sessionId)
    if (!box) {
      return 0
    }
    let count = 0
    for (const msg of box) {
      if (!msg.read) {
        count++
      }
    }
    return count
  }

  getUnreadCountFrom(sessionId: string, fromSessionId: string): number {
    const box = this.boxes.get(sessionId)
    if (!box) {
      return 0
    }
    let count = 0
    for (const msg of box) {
      if (!msg.read && msg.fromSessionId === fromSessionId) {
        count++
      }
    }
    return count
  }

  getUnreadSenderNames(sessionId: string): string[] {
    const box = this.boxes.get(sessionId)
    if (!box) {
      return []
    }
    const seen = new Set<string>()
    const names: string[] = []
    for (const msg of box) {
      if (!msg.read && !seen.has(msg.fromName)) {
        seen.add(msg.fromName)
        names.push(msg.fromName)
      }
    }
    return names
  }

  clearSession(sessionId: string): void {
    this.boxes.delete(sessionId)
  }
}
