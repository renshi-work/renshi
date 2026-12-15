import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { codexCallSays, codexMcpList, codexSignInUrl, type CodexCli } from './codex-mcp'

const root = mkdtempSync(join(tmpdir(), 'renshi-codex-mcp-'))
const project = join(root, 'project')
mkdirSync(project)
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** A fake `codex` running `code` (`here`: it runs in the project; `args`: after the command). */
function codex(name: string, code: string): CodexCli {
  const executable = join(root, name)
  writeFileSync(executable, `#!${process.execPath}\nconst here = process.cwd().endsWith('project')\nconst args = process.argv.slice(2)\n${code}\n`, { mode: 0o755 })
  return { executable, env: { PATH: process.env.PATH ?? '' }, cwd: project, overrides: [] }
}

const entry = (name: string, extra: object = {}) => ({ name, enabled: true, auth_status: 'unsupported', transport: { type: 'streamable_http', url: `https://${name}.example/mcp` }, ...extra })
const listing = (name: string, user: unknown[], inProject: unknown[]) =>
  codexMcpList(codex(name, `console.error('WARNING: x'); console.log(JSON.stringify(here ? ${JSON.stringify(inProject)} : ${JSON.stringify(user)}))`))

// A shebang script stands in for Codex.
describe.skipIf(process.platform === 'win32')("Codex's MCP servers", () => {
  it('come from the project when only its folder has them, or has them otherwise', async () => {
    const mine = entry('mine')
    const servers = await listing('list', [mine, entry('both')], [mine, entry('both', { transport: { command: '/opt/pg', args: [] } }), entry('theirs')])
    expect(servers?.map((s) => [s.name, s.from])).toEqual([['mine', 'user'], ['both', 'project'], ['theirs', 'project']])
  })

  it('are the user’s alone in a folder Codex does not trust', async () => {
    expect((await listing('untrusted', [entry('mine')], [entry('mine')]))?.map((s) => s.from)).toEqual(['user'])
  })

  it('tell a missing sign-in and one turned off, never a connection', async () => {
    const list = [entry('a', { auth_status: 'not_logged_in' }), entry('b', { enabled: false }), entry('c', { auth_status: 'o_auth' })]
    expect((await listing('states', list, list))?.map((s) => s.status)).toEqual(['needs-sign-in', 'off', 'unknown'])
  })

  it('keep arguments, variables and headers only as what must never be shown', async () => {
    const list = [entry('a', { transport: { command: 'npx', args: ['--token=abc'], env: { K: 'v1' }, http_headers: { A: 'v2' }, cwd: '/secret' } })]
    expect(await listing('secrets', list, list)).toEqual([{ name: 'a', status: 'unknown', from: 'user', command: 'npx', secrets: ['--token=abc', 'v1', 'v2'] }])
  })

  it('are asked with what Renshi turns off in its own processes', async () => {
    const cli = codex('overrides', `const plugin = args.slice(0, 2).join(' ') === '-c plugins.browser@x.enabled=false' ? [] : [${JSON.stringify(entry('browser'))}]\nconsole.log(JSON.stringify(plugin))`)
    expect(await codexMcpList(cli)).toHaveLength(1)
    expect(await codexMcpList({ ...cli, overrides: ['plugins.browser@x.enabled=false'] })).toEqual([])
  })

  it('are unknown when the list cannot be read', async () => {
    expect(await codexMcpList(codex('old', 'console.log("unknown command"); process.exit(2)'))).toBeUndefined()
    expect(await codexMcpList({ executable: join(root, 'none'), env: {}, cwd: project, overrides: [] })).toBeUndefined()
  })

  it('a sign-in gives its address while Codex waits with its input open, then says it is done', async () => {
    const log = join(root, 'login.json')
    const cli = codex(
      'login',
      `require('fs').writeFileSync(${JSON.stringify(log)}, JSON.stringify(args))
process.stdin.resume().on('end', () => process.exit(3))
process.stdout.write('Open this page:\\nhttps://sign.in/auth?state=')
setTimeout(() => console.log('1234'), 50)
setTimeout(() => process.exit(0), 300)`
    )
    const done = vi.fn()
    expect(await codexSignInUrl(cli, 'github', done)).toBe('https://sign.in/auth?state=1234')
    expect(JSON.parse(readFileSync(log, 'utf8'))).toEqual(['mcp', 'login', '--no-browser', '--', 'github'])
    expect(done).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(done).toHaveBeenCalledOnce(), 3_000)
  })

  it('a refused sign-in says why, and a second one to the same server ends the first', async () => {
    const done = vi.fn()
    await expect(codexSignInUrl(codex('refused', 'console.error("WARNING: x\\nError: No authorization support detected\\n  Caused by: y"); process.exit(1)'), 'x', done)).rejects.toThrow(/^No authorization support detected$/)
    const cli = codex('twice', 'process.stdin.resume().on("end", () => process.exit(0)); if (args.at(-1) === "x") { console.log("https://sign.in/" + process.pid) }')
    const first = await codexSignInUrl(cli, 'x', done)
    const second = await codexSignInUrl(cli, 'x', done)
    const alive = (url: string) => {
      try {
        return process.kill(Number(url.split('/').at(-1)), 0)
      } catch {
        return false
      }
    }
    await vi.waitFor(() => expect(alive(first)).toBe(false), 3_000)
    expect(alive(second)).toBe(true)
    process.kill(Number(second.split('/').at(-1)))
    expect(done).not.toHaveBeenCalled()
  })
})

describe('what a call tells of its server', () => {
  const failed = (cause: string) => `tool call error: tool call failed for \`pg/query\`\n\nCaused by:\n    ${cause}`

  // `failed(…)` and the approval are what codex 0.175.0 said of a fake server that died, answered with an error, hung, and had a tool to approve.
  it('it failed only when Codex could not reach it', () => {
    expect(codexCallSays(failed('Transport closed'))).toEqual({ status: 'failed', error: failed('Transport closed') })
    for (const error of ['failed to get client', 'MCP startup failed: handshaking with MCP server failed: x', 'MCP client startup timed out after 10s', 'connection refused']) expect(codexCallSays(error)?.status).toBe('failed')
  })

  it('it works when it answered, with an error of its own too', () => {
    expect(codexCallSays(undefined)).toEqual({ status: 'used' })
    expect(codexCallSays(failed('Mcp error: -32603: database connection refused'))).toEqual({ status: 'used' })
  })

  it('a sign-in is missing: what was known of it before goes', () => {
    expect(codexCallSays('MCP authentication required. Reconnect to continue using this server.')).toEqual({ status: 'unknown' })
  })

  it('a call refused, cancelled or too long says nothing', () => {
    for (const error of [
      failed('timed out awaiting tools/call after 3s'),
      'MCP tool call requires approval, but approval policy is never',
      'user cancelled MCP tool call',
      'MCP tool call cancelled: interactive approval is unavailable in exec mode'
    ])
      expect(codexCallSays(error)).toBeUndefined()
  })
})
