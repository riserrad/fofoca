import { describe, expect, it } from 'vitest'
import { SecretScrubber } from './scrubber'

const HOME = 'C:\\Users\\Zé Silva'

function scrubberWith(...paths: unknown[]): SecretScrubber {
  const scrubber = new SecretScrubber({ homeDir: HOME })
  scrubber.registerWorkspacePaths(paths)
  return scrubber
}

describe('SecretScrubber layer 2: workspace paths', () => {
  it.each(['C:\\dev\\client-x', 'C:/DEV/client-x', 'C:\\\\dev\\\\client-x', '/mnt/c/dev/client-x'])(
    'masks %s',
    (variant) => {
      const out = scrubberWith('C:\\dev\\client-x\\').scrub(`ENOENT: open '${variant}${'/'}a.json'`)
      expect(out).toBe("ENOENT: open '~/<workspace>/a.json'")
    }
  )

  it('masks the percent-encoded form', () => {
    const out = scrubberWith('C:\\dev\\client x').scrub('file:///C:/dev/client%20x/index.html')
    expect(out).toBe('file:///~/<workspace>/index.html')
  })

  it('masks POSIX, UNC and WSL home-relative paths', () => {
    const scrubber = scrubberWith('/srv/client', '\\\\server\\share', '~/proj')
    expect(scrubber.scrub('/srv/client/a \\\\server\\share\\b ~/proj/c')).toBe(
      '~/<workspace>/a ~/<workspace>\\b ~/<workspace>/c'
    )
  })

  it('masks a workspace under home as a workspace', () => {
    expect(scrubberWith(`${HOME}\\repo`).scrub(`${HOME}\\repo\\a and ${HOME}\\b`)).toBe(
      '~/<workspace>\\a and ~\\b'
    )
  })

  it('lets home win over an equal workspace and masks home under a parent workspace', () => {
    expect(scrubberWith(HOME).scrub(`${HOME}\\a`)).toBe('~\\a')
    expect(scrubberWith('C:\\Users').scrub(`${HOME}\\a C:\\Users\\other`)).toBe(
      '~\\a ~/<workspace>\\other'
    )
  })

  it('ignores roots, relative paths and non-strings', () => {
    const scrubber = scrubberWith('/', 'C:\\', '~', 'relative/dir', '.', '', undefined, 7)
    const text = 'C:\\x /y relative/dir ~ .'
    expect(scrubber.scrub(text)).toBe(text)
  })
})

describe('SecretScrubber layer 2: secrets', () => {
  it('takes env values by sensitive key name and minimum length', () => {
    const scrubber = scrubberWith()
    scrubber.registerEnvSecrets({
      MY_API_KEY: 'value-123456',
      DB_PASSWORD: 'short',
      EDITOR: 'visible-editor'
    })
    expect(scrubber.scrub('value-123456 short visible-editor')).toBe(
      '[REDACTED] short visible-editor'
    )
  })

  it('masks a secret that contains a shorter known path', () => {
    const scrubber = scrubberWith('/srv/a')
    scrubber.registerSecret('tok/srv/a/end')
    expect(scrubber.scrub('x tok/srv/a/end y')).toBe('x [REDACTED] y')
  })

  it('registers and unregisters', () => {
    const scrubber = scrubberWith()
    scrubber.registerSecret('a.b*c')
    expect(scrubber.scrub('a.b*c aXbbc')).toBe('[REDACTED] aXbbc')
    scrubber.unregisterSecret('a.b*c')
    expect(scrubber.scrub('a.b*c')).toBe('a.b*c')
  })
})

describe('SecretScrubber layer 3', () => {
  const scrubber = scrubberWith()

  it.each([
    ['Authorization: Bearer abc.def-123', 'Authorization: Bearer [REDACTED]'],
    ['https://user:p@ss@host/x', 'https://[REDACTED]@host/x'],
    ['key sk-abcdefghijklmnop1234', 'key [REDACTED]'],
    ['ghp_abcdefghijklmnop1234', '[REDACTED]'],
    ['github_pat_abcdefghijklmnop1234', '[REDACTED]'],
    ['AKIAABCDEFGHIJKLMNOP', '[REDACTED]']
  ])('masks %s', (input, expected) => {
    expect(scrubber.scrub(input)).toBe(expected)
  })

  it('leaves ordinary text and URLs alone', () => {
    const text = 'task-runner http://127.0.0.1:8080/mcp'
    expect(scrubber.scrub(text)).toBe(text)
  })
})
