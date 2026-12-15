import { splitExtraArgs } from '../../shared/extra-args'

export { splitExtraArgs }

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
