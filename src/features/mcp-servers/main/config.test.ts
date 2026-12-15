import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProviderId } from '../../../shared/core/agents'
import { configuredServers, serverFile, serversDigest, type ConfigScope } from './config'

let root: string
const put = (path: string, content: unknown) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content))
}
const scope = (provider: ProviderId, cwd = 'repo'): ConfigScope => ({ provider, cwd: join(root, cwd), project: '/work/shop' })
const servers = (...names: string[]) => ({ mcpServers: Object.fromEntries(names.map((n) => [n, { url: `https://${n}.example/k`, headers: { A: 's3cret' } }])) })

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'renshi-mcp-config-'))
  mkdirSync(join(root, 'repo/.git'), { recursive: true })
  for (const v of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'COPILOT_HOME']) vi.stubEnv(v, join(root, 'home'))
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

describe('the servers the files name', () => {
  it("are the project's up to its root, Claude Code's for this project, and the agent's own", () => {
    put('.mcp.json', servers('outside'))
    put('repo/.mcp.json', servers('top', 'both'))
    put('repo/web/.mcp.json', servers('web'))
    put('home/.claude.json', { projects: { '/work/shop': servers('local'), '/work/other': servers('elsewhere') } })
    const list = configuredServers(scope('claude', 'repo/web'), [{ name: 'both', from: 'x' }, { name: 'mine', from: 'x' }, { name: 'claude.ai Linear', from: 'claude.ai' }], true)
    expect(list.map((s) => [s.name, s.from])).toEqual([['local', 'user'], ['web', 'project'], ['top', 'project'], ['both', 'project'], ['mine', 'user'], ['claude.ai Linear', 'claude.ai']])
    expect(JSON.stringify(list)).not.toContain('s3cret')
  })

  it('leave out the claude.ai connectors without a Claude account', () => {
    expect(configuredServers(scope('claude'), [{ name: 'claude.ai Linear', from: 'claude.ai' }], false)).toEqual([])
  })

  it('are read where each agent reads them', () => {
    put('repo/.mcp.json', servers('mcp'))
    put('repo/.github/mcp.json', servers('github'))
    put('repo/.codex/config.toml', '[mcp_servers.toml]\ncommand = "x"\n[mcp_servers.toml.env]\nK = "v"\n[mcp_servers.out]\nenabled = false\n')
    const names = (provider: ProviderId) => configuredServers(scope(provider), [], true).map((s) => s.name)
    expect(names('claude')).toEqual(['mcp'])
    expect(names('copilot')).toEqual(['mcp', 'github'])
    expect(names('codex')).toEqual(['toml'])
    expect(names('deepseek')).toEqual([])
  })

  it('are none where a file cannot be read, and the folder alone counts outside a repository', () => {
    put('repo/.mcp.json', 'not json')
    put('loose/up/.mcp.json', servers('loose'))
    put('loose/.mcp.json', servers('above'))
    expect(configuredServers(scope('claude'), [], true)).toEqual([])
    expect(configuredServers(scope('claude', 'loose/up'), [], true).map((s) => s.name)).toEqual(['loose'])
  })
})

describe("a server's file", () => {
  it('is in the Files tab when the session’s folder has it, outside Renshi when it is above', () => {
    put('repo/.github/mcp.json', servers('a'))
    put('repo/web/.mcp.json', servers('b'))
    expect(serverFile(scope('copilot'), { name: 'a', from: 'project' })).toEqual({
      shown: 'mcp.json in the project', place: { kind: 'project-file', name: 'mcp.json', path: '.github/mcp.json' }, path: join(root, 'repo/.github/mcp.json')
    })
    expect(serverFile(scope('copilot', 'repo/web'), { name: 'a', from: 'project' })?.place).toEqual({ kind: 'agent-file', name: 'mcp.json' })
    expect(serverFile(scope('copilot'), { name: 'gone', from: 'project' })).toBeUndefined()
  })

  it("is the agent's own for the user's, and none for the others", () => {
    expect(serverFile(scope('codex'), { name: 'a', from: 'user' })).toEqual({ shown: 'config.toml', place: { kind: 'agent-file', name: 'config.toml' }, path: join(root, 'home/config.toml') })
    vi.stubEnv('COPILOT_HOME', '')
    expect(serverFile(scope('copilot'), { name: 'a', from: 'user' })?.shown).toBe('~/.copilot/mcp-config.json')
    for (const from of ['claude.ai', 'plugin', 'organization', 'agent'] as const) expect(serverFile(scope('claude'), { name: 'a', from })).toBeUndefined()
    expect(serverFile(scope('deepseek'), { name: 'a', from: 'user' })).toBeUndefined()
  })
})

it('the digest follows the servers, not the rest of the files', () => {
  put('home/.claude.json', { ...servers('a'), account: 1 })
  const before = serversDigest(scope('claude'))
  put('home/.claude.json', { account: 2, ...servers('a'), projects: { '/work/other': servers('b') } })
  expect(serversDigest(scope('claude'))).toBe(before)
  put('repo/.mcp.json', servers('b'))
  const added = serversDigest(scope('claude'))
  expect(added).not.toBe(before)
  put('home/.claude.json', { ...servers('a'), projects: { '/work/shop': servers('b') } })
  expect(serversDigest(scope('claude'))).not.toBe(added)
  // Codex reads its files at each message.
  expect(serversDigest(scope('codex'))).toBe('')
})
