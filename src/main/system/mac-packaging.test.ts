import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(__dirname, '../../..')

function read(relativePath: string): string {
  return fs.readFileSync(path.join(root, relativePath), 'utf8')
}

describe('macOS packaging config', () => {
  it('grants only the JIT entitlement', () => {
    const plist = read('build/entitlements.mac.plist')
    const keys = [...plist.matchAll(/<key>([^<]+)<\/key>/g)].map((match) => match[1])

    expect(keys).toEqual(['com.apple.security.cs.allow-jit'])
  })

  it('references build resources that exist', () => {
    const config = read('electron-builder.yml')
    const referenced = [...config.matchAll(/^\s+(?:icon|entitlements\w*): (\S+)$/gm)].map(
      (match) => match[1]
    )

    expect(referenced).toHaveLength(3)
    for (const file of referenced) {
      expect(fs.existsSync(path.join(root, file)), file).toBe(true)
    }
  })
})
