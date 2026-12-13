import { describe, expect, it } from 'vitest'
import { parseAgyModelsOutput, parseWslListOutput } from './wsl-parser'

describe('parseWslListOutput', () => {
  it('parses UTF-16LE output with BOM and CRLF from wsl.exe --list --quiet', () => {
    const text = '\uFEFFUbuntu-24.04\r\nDebian\r\ndocker-desktop\r\n'
    const buf = Buffer.from(text, 'utf16le')
    expect(parseWslListOutput(buf)).toEqual(['Ubuntu-24.04', 'Debian', 'docker-desktop'])
  })

  it('returns empty array when WSL is not installed message is returned', () => {
    const text = 'Windows Subsystem for Linux is not installed.\r\n'
    const buf = Buffer.from(text, 'utf16le')
    expect(parseWslListOutput(buf)).toEqual([])
  })

  it('handles empty buffers safely', () => {
    expect(parseWslListOutput(Buffer.alloc(0))).toEqual([])
  })
})

describe('parseAgyModelsOutput', () => {
  it('parses tab-separated model id and display label while skipping header lines', () => {
    const sample = [
      'Fetching available models...',
      'gemini-4-neon-high\tGemini 4 Neon (High)',
      'claude-opus-5-5-high\tClaude Opus 5.5 (High)',
      '',
      'gemini-4-neon-high\tDuplicate Should Be Ignored'
    ].join('\n')

    expect(parseAgyModelsOutput(sample)).toEqual([
      { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
      { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' }
    ])
  })
})
