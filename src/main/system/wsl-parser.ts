import type { AgyModelInfo } from '../../shared/types'

/**
 * Parses raw stdout from `wsl.exe --list --quiet`, which emits UTF-16LE on Windows.
 */
export function parseWslListOutput(rawBuffer: Buffer): string[] {
  if (!rawBuffer || rawBuffer.length === 0) {
    return []
  }

  // wsl.exe typically outputs UTF-16LE (with null bytes between ASCII chars)
  const hasNullBytes = rawBuffer.includes(0)
  const decoded = hasNullBytes ? rawBuffer.toString('utf16le') : rawBuffer.toString('utf8')

  const cleaned = decoded.replace(/^\uFEFF/, '').replace(/\0/g, '')
  const lines = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  // Guard against Windows localized error messages if exit code wasn't checked
  if (
    lines.some(
      (line) =>
        line.toLowerCase().includes('windows subsystem for linux') ||
        line.toLowerCase().includes('wsl.exe --install')
    )
  ) {
    return []
  }

  return lines
}

/**
 * Parses `agy models` output lines formatted as `<model-id>\t<Display Name>`.
 */
export function parseAgyModelsOutput(output: string): AgyModelInfo[] {
  if (!output) {
    return []
  }

  const models: AgyModelInfo[] = []
  const seen = new Set<string>()

  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line?.includes('\t')) {
      continue
    }

    const tabIndex = line.indexOf('\t')
    const id = line.slice(0, tabIndex).trim()
    const label = line.slice(tabIndex + 1).trim()
    if (!id || !label || seen.has(id)) {
      continue
    }

    seen.add(id)
    models.push({ id, label })
  }

  return models
}
