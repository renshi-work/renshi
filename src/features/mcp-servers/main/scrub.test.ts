import { homedir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { cleanCommand, cleanError, cleanHost } from './scrub'

describe('what is shown of an address and a command', () => {
  it('an address is its host', () => {
    expect(cleanHost('https://user:pw@mcp.globex.example:8443/s/tok3n?key=abc#frag')).toBe('mcp.globex.example:8443')
    expect(cleanHost('${MCP_URL}')).toBeUndefined()
    expect(cleanHost(undefined)).toBeUndefined()
  })

  it('a command is its name, whatever the slashes and what was written after it', () => {
    expect(cleanCommand('/home/ann/bin/pg-mcp')).toBe('pg-mcp')
    expect(cleanCommand('C:\\Users\\ann\\pg-mcp.exe')).toBe('pg-mcp.exe')
    expect(cleanCommand('C:\\Program Files\\nodejs\\npx.cmd')).toBe('npx.cmd')
    expect(cleanCommand('npx -y pg-mcp --token=tok3n /home/ann/x')).toBe('npx')
    expect(cleanCommand('TOKEN=tok3n pg-mcp')).toBe('TOKEN')
    expect(cleanCommand('  ')).toBeUndefined()
  })
})

describe('what is shown of an error', () => {
  it('keeps an ordinary one as it is', () => {
    for (const error of ['Executable not found: pg-mcp', 'Connection closed', 'HTTP 502 Bad Gateway: text/event-stream expected', 'Unauthorized: sign in first', 'spawn pg-mcp ENOENT'])
      expect(cleanError(error, ['https://mcp.example/mcp'])).toBe(error)
    expect(cleanError('  ')).toBeUndefined()
    expect(cleanError(undefined)).toBeUndefined()
  })

  it('cuts addresses to their host, with or without a scheme', () => {
    expect(cleanError('GET https://u:p@mcp.example/s/tok3n?key=1: 502 (see http://localhost:8931/x).')).toBe('GET mcp.example 502 (see localhost:8931')
    expect(cleanError('mcp.example:80/s/tok3n refused')).toBe('mcp.example:80 refused')
  })

  it('loses every known value, in whatever form it comes back', () => {
    const secrets = ['--api-key=q1w2e3', 'Bearer zz-99', 'https://mcp.example/s/pathtok/mcp?k=querytok', 'postgres://bob:dbpass@db/x', 'p@ss word', 'ab']
    const error = cleanError('q1w2e3 | zz-99 | pathtok | querytok | dbpass | p%40ss%20word | P@SS WORD | --api-key=q1w2e3 | pg-mcp mcp', secrets)!
    for (const s of ['q1w2e3', 'zz-99', 'pathtok', 'querytok', 'dbpass', 'ss%20', 'SS WORD']) expect(error).not.toContain(s)
    expect(error).toContain('pg-mcp mcp')
  })

  it('a short known value goes as a whole word only', () => {
    expect(cleanError('dev failed on device', ['dev'])).toBe('… failed on device')
  })

  it('loses keys nobody told it about, by their place or their looks', () => {
    const error = cleanError(
      'Authorization: Bearer abcdef; x-api-key: 12345678abc, token=xyz1 {"password":"hunter2hunter2"} sk-live_12345678 ghp_abcdefgh1234 0123456789abcdef0123456789abcdef'
    )!
    for (const s of ['abcdef;', '12345678abc', 'xyz1', 'hunter2', 'sk-live', 'ghp_', '0123456789']) expect(error).not.toContain(s)
  })

  it('loses a key after a flag, in quotes or alone, and a name and password before a host', () => {
    expect(cleanError('run with --api-key hunter2hunter2 --password hunter2 -x')).toBe('run with --api-key … --password … -x')
    expect(cleanError('bad password "hunter2" here')).toBe('bad password … here')
    expect(cleanError('invalid token abc123def456')).toBe('invalid token …')
    expect(cleanError('cannot reach user:hunter2@db.example.com:5432')).toBe('cannot reach …@db.example.com:5432')
    // Not keys.
    for (const error of [`Unexpected token '<', "<!DOCTYPE "... is not valid JSON`, 'the --token is missing', 'token expired', 'Invalid API key']) expect(cleanError(error)).toBe(error)
  })

  it('reads the start of a long one only, and no secret cut in half there', () => {
    for (let pad = 1_960; pad <= 2_000; pad++) {
      // Short enough once clean for its end to show.
      const path = `/${'p'.repeat(pad - 60)}`
      for (const end of ['password hunter2hunter2', 'Bearer abcdefghijkl', 'sk-live_12345678', 'plainword']) {
        const shown = cleanError(`${path} ${'x '.repeat(20)}${end} and more`.padEnd(5_000, ' z'), ['plainword'])!
        expect(shown).not.toMatch(/hunt|abcd|live|plai/)
      }
    }
    expect(cleanError('k'.repeat(5_000))).toBe('…')
  })

  it('takes no time on a hostile one', () => {
    for (const piece of ['a-', 'a.', '/', 'a:', '/a ', '/a a a a', '"/', 'a@', '--key ', 'token "', 'a1', '\\u001b[', 'x://', 'key=', '\\\\a ']) {
      // As long as what is read of one, then far longer.
      for (const length of [1_990, 200_000]) {
        const text = `${piece.repeat(Math.floor(length / piece.length))} x y`
        const start = performance.now()
        cleanError(text, ['a-a-a-a-', '/a/a'])
        expect(performance.now() - start, `${piece} ${length}`).toBeLessThan(300)
      }
    }
  })

  it('loses the folders, with a space in them or not', () => {
    expect(cleanError('Cannot find /home/ann/secret-client/pg/index.js')).toBe('Cannot find index.js')
    expect(cleanError("ENOENT: open 'C:\\Users\\Ann Lee\\pg\\config.json'")).toBe("ENOENT: open 'config.json'")
    expect(cleanError('Cannot find /Users/Jean Dupont/x/srv now')).toBe('Cannot find srv now')
    expect(cleanError('ran /opt/a/pg and /opt/b/pg2')).toBe('ran pg and pg2')
    expect(cleanError(`no ${homedir()}/work/pg.js here`)).toBe('no pg.js here')
  })

  it('is one line of 600 characters at most', () => {
    expect(cleanError('a\n\u001b[31mb\u001b[0m\tc')).toBe('a b c')
    const long = cleanError('word '.repeat(400))!
    expect(long.length).toBeLessThanOrEqual(600)
    expect(long.endsWith('…')).toBe(true)
  })
})
