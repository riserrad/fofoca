import { shell } from 'electron'

export async function openExternalHttpUrl(rawUrl: unknown): Promise<boolean> {
  if (typeof rawUrl !== 'string') return false
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      await shell.openExternal(parsed.toString())
      return true
    }
  } catch {
    // Ignore malformed URLs
  }
  return false
}
