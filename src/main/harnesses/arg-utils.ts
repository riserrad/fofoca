export function shellQuotePosix(arg: string): string {
  if (/^[a-zA-Z0-9_./:=+-]+$/.test(arg)) {
    return arg
  }
  return `'${arg.replace(/'/g, `'\\''`)}'`
}

export function formatDisplayCommand(executable: string, args: string[]): string {
  const formatPart = (part: string): string => {
    if (part.length === 0) return '""'
    if (/[\s"'$`\\]/.test(part)) {
      return `"${part.replace(/"/g, '\\"')}"`
    }
    return part
  }
  return [formatPart(executable), ...args.map(formatPart)].join(' ')
}

export function splitExtraArgs(raw?: string): string[] {
  if (!raw?.trim()) {
    return []
  }

  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  let escaping = false

  for (const ch of raw.trim()) {
    if (escaping) {
      current += ch
      escaping = false
      continue
    }
    if (ch === '\\' && quote !== "'") {
      escaping = true
      continue
    }
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }

  if (current.length > 0) {
    tokens.push(current)
  }

  return tokens
}
