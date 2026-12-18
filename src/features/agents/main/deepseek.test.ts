import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { acpOutdated, nodeNeeded, type AcpContext } from './acp-agents'
import { DEEPSEEK, DEEPSEEK_BASE_URL, deepseekConnectionEnv, deepseekCredential, deepseekPatch, readDeepseekCredential } from './deepseek'

describe('deepseekCredential', () => {
  const ACCOUNT = 'version: 1\nrecords:\n  deepseek-account-platform/default:\n    kind: grant\n  deepseek-account-platform/device:\n    kind: device\n'
  const KEY_REFS = 'version: 1\nrefs:\n  DEEPSEEK_API_KEY: sk-abc\n'

  it('prefers an account sign-in, then a saved key, then the environment', () => {
    expect(deepseekCredential(ACCOUNT + 'refs:\n  DEEPSEEK_API_KEY: sk-abc\n', {})).toEqual({ source: 'account', route: 'deepseek-account', savedKey: true })
    expect(deepseekCredential(KEY_REFS, {})).toEqual({ source: 'saved-key', route: 'deepseek-official', savedKey: true })
    // The layout before `refs:`.
    expect(deepseekCredential('DEEPSEEK_API_KEY: sk-abc\n', {})).toEqual({ source: 'saved-key', route: 'deepseek-official', savedKey: true })
    expect(deepseekCredential(undefined, { DEEPSEEK_API_KEY: 'sk-env' })).toEqual({ source: 'env', route: 'deepseek-official' })
    expect(deepseekCredential(undefined, {}, 'export DEEPSEEK_API_KEY=sk\n')).toEqual({ source: 'env', route: 'deepseek-official' })
  })

  it("tells a key saved in DeepSeek, which wins over the one it is launched with, from a sign-in or the environment's", () => {
    expect(deepseekCredential(KEY_REFS, { DEEPSEEK_API_KEY: 'sk-renshi' }).savedKey).toBe(true)
    expect(deepseekCredential(ACCOUNT + KEY_REFS.replace('version: 1\n', ''), {}).savedKey).toBe(true)
    expect(deepseekCredential(ACCOUNT, { DEEPSEEK_API_KEY: 'sk-renshi' }).savedKey).toBeUndefined()
    expect(deepseekCredential(undefined, { DEEPSEEK_API_KEY: 'sk-renshi' }, 'DEEPSEEK_API_KEY=sk\n').savedKey).toBeUndefined()
    expect(deepseekCredential('refs:\n  DEEPSEEK_API_KEY:\n', {}).savedKey).toBeUndefined()
  })

  it('finds nothing in a device record alone, an empty key or an empty file', () => {
    expect(deepseekCredential('version: 1\nrecords:\n  deepseek-account-platform/device:\n    kind: device\n', {})).toEqual({})
    expect(deepseekCredential('refs:\n  DEEPSEEK_API_KEY:\n', { DEEPSEEK_API_KEY: ' ' })).toEqual({})
    expect(deepseekCredential('', {})).toEqual({})
  })
})

describe('readDeepseekCredential', () => {
  let home: string | undefined
  afterEach(() => home && rmSync(home, { recursive: true, force: true }))

  it("reads $DSH_HOME's files, and says when they cannot be read", () => {
    home = mkdtempSync(join(tmpdir(), 'renshi-dsh-'))
    expect(readDeepseekCredential({ DSH_HOME: home })).toEqual({})
    writeFileSync(join(home, '.credentials.yaml'), 'version: 1\nrefs:\n  DEEPSEEK_API_KEY: sk\n')
    expect(readDeepseekCredential({ DSH_HOME: home }).source).toBe('saved-key')
    // A folder where the file should be: unreadable.
    const odd = join(home, 'odd')
    mkdirSync(join(odd, '.credentials.yaml'), { recursive: true })
    expect(readDeepseekCredential({ DSH_HOME: odd })).toEqual({ unreadable: true })
  })
})

describe('the launch patch', () => {
  const ctx = {
    model: 'deepseek-flash',
    servers: [
      { name: 'qa', url: 'http://127.0.0.1:9/qa', timeoutMs: 300_000 },
      { name: 'playwright', url: 'http://127.0.0.1:9/browser' },
      { name: 'Linear · Globex', url: 'http://127.0.0.1:9/app' }
    ],
    skillsDir: '/data/agent-context/repo/skills'
  }

  it('starts on the route and model, with the skills and the servers and their timeouts', () => {
    const patch = deepseekPatch(ctx, 'deepseek-account') as Array<{ insert?: unknown }>
    expect(patch[0]).toEqual({ id: 'acp', config: { provider: 'deepseek-account', model: 'deepseek-flash' } })
    expect(patch[1]).toEqual({ id: 'skill-filesystem', config: { customSkillDirs: ['/data/agent-context/repo/skills'] } })
    expect(patch[2].insert).toEqual([
      { id: 'renshi-mcp-qa', name: '@deepseek-ai/dsh-mcp-client', config: { serverName: 'qa', transport: 'streamable-http', url: 'http://127.0.0.1:9/qa', toolCallTimeoutMs: 300_000 } },
      { id: 'renshi-mcp-playwright', name: '@deepseek-ai/dsh-mcp-client', config: { serverName: 'playwright', transport: 'streamable-http', url: 'http://127.0.0.1:9/browser' } },
      { id: 'renshi-mcp-Linear___Globex', name: '@deepseek-ai/dsh-mcp-client', config: { serverName: 'Linear___Globex', transport: 'streamable-http', url: 'http://127.0.0.1:9/app' } }
    ])
  })

  it('leaves out the skills and servers a chat without a profile has none of', () => {
    expect(deepseekPatch({ model: 'deepseek-v4-pro', servers: [] }, 'deepseek-official')).toEqual([
      { id: 'acp', config: { provider: 'deepseek-official', model: 'deepseek-v4-pro' } }
    ])
  })

  it('names no model for a chat on the CLI’s default: dsh starts on its own', () => {
    expect(deepseekPatch({ model: '', servers: [] }, 'deepseek-official')).toEqual([{ id: 'acp', config: { provider: 'deepseek-official' } }])
  })

  it('is written to the scratch folder, and model values are read on its route', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'renshi-dsh-'))
    try {
      const launch: AcpContext = { cwd: scratch, model: 'deepseek-flash', effort: 'high', permissionMode: 'ask', servers: [], scratch, env: { DSH_HOME: scratch, DEEPSEEK_API_KEY: 'sk' } }
      const prepared = DEEPSEEK.prepare!(launch)
      expect(prepared).toEqual({ args: ['--patch', join(scratch, 'renshi.patch.json')], mcp: 'launch', route: 'deepseek-official' })
      // acpLaunch keeps the route on the launch.
      const launched = { ...launch, route: prepared.route }
      expect(DEEPSEEK.modelId!(JSON.stringify(['deepseek-official', 'deepseek-flash']), launched)).toBe('deepseek-flash')
      expect(DEEPSEEK.modelId!(JSON.stringify(['deepseek-account', 'deepseek-flash']), launched)).toBeUndefined()
      expect(DEEPSEEK.env({ ...launch, permissionMode: 'acceptEdits' })).toEqual({ DSH_PERMISSION_MODE: 'workspace-write' })
      expect(DEEPSEEK.env({ ...launch, permissionMode: 'bypass' })).toEqual({ DSH_PERMISSION_MODE: 'danger-full-access' })
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  })
})

describe('the connection', () => {
  const shell = { PATH: '/bin', DEEPSEEK_API_KEY: 'sk-shell', DEEPSEEK_BASE_URL: 'https://elsewhere.example/anthropic', DEEPSEEK_SEARCH_BASE_URL: 'https://search.example' }

  it("leaves the user's variables alone on the CLI's own sign-in", () => {
    expect(deepseekConnectionEnv(shell, undefined)).toBe(shell)
  })

  it("replaces the user's key and endpoint with the API key saved in Renshi", () => {
    expect(deepseekConnectionEnv(shell, { apiKey: 'sk-renshi' })).toEqual({
      ...shell,
      DEEPSEEK_API_KEY: 'sk-renshi',
      DEEPSEEK_BASE_URL: DEEPSEEK_BASE_URL
    })
    expect(deepseekConnectionEnv(shell, { apiKey: 'sk-renshi', baseUrl: 'https://llm.example/anthropic' })).toMatchObject({
      DEEPSEEK_API_KEY: 'sk-renshi',
      DEEPSEEK_BASE_URL: 'https://llm.example/anthropic'
    })
    // No key saved yet: the shell's never stands in for it.
    expect(deepseekConnectionEnv(shell, {}).DEEPSEEK_API_KEY).toBeUndefined()
  })

  it('runs on the API key route with Renshi\'s key, even when the CLI holds an account sign-in', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'renshi-dsh-'))
    try {
      writeFileSync(join(scratch, '.credentials.yaml'), 'version: 1\nrecords:\n  deepseek-account-platform/default:\n    kind: grant\n')
      const base: AcpContext = { cwd: scratch, model: 'deepseek-flash', effort: 'high', permissionMode: 'ask', servers: [], scratch, env: { DSH_HOME: scratch } }
      const routeOf = (ctx: AcpContext) => {
        const { route } = DEEPSEEK.prepare!(ctx)
        const patched = (JSON.parse(readFileSync(join(scratch, 'renshi.patch.json'), 'utf8')) as Array<{ config?: { provider?: string } }>)[0].config?.provider
        expect(patched).toBe(route)
        return route
      }
      expect(routeOf(base)).toBe('deepseek-account')
      const keyed: AcpContext = { ...base, apiKey: { apiKey: 'sk-renshi' }, env: deepseekConnectionEnv(base.env, { apiKey: 'sk-renshi' }) }
      const route = routeOf(keyed)
      expect(route).toBe('deepseek-official')
      expect(DEEPSEEK.modelId!(JSON.stringify(['deepseek-official', 'deepseek-flash']), { ...keyed, route })).toBe('deepseek-flash')
      expect(DEEPSEEK.modelId!(JSON.stringify(['deepseek-account', 'deepseek-flash']), { ...keyed, route })).toBeUndefined()
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  })
})

describe("DeepSeek's errors", () => {
  it('says what to do, never the CLI\'s terms', () => {
    const text = DEEPSEEK.errorText!
    expect(text('llm-deepseek: no API key for provider route "deepseek-official"; store DEEPSEEK_API_KEY')).toMatch(/not signed in/)
    expect(text('Sign in to DeepSeek to use the account provider. The request destination must allow account authentication.')).toMatch(/sign-in is missing/)
    expect(text('Authentication Fails, Your api key: ****0bad is invalid (request_id: x)')).toMatch(/refused its API key/)
    expect(text('Insufficient Balance')).toMatch(/balance is empty/)
    expect(text('something else')).toBeUndefined()
  })

  it('points to the API key saved in Renshi on that connection, or to the key saved in DeepSeek that wins over it', () => {
    const home = mkdtempSync(join(tmpdir(), 'renshi-dsh-'))
    try {
      const ctx: AcpContext = { cwd: home, model: 'deepseek-flash', effort: 'high', permissionMode: 'ask', servers: [], scratch: home, env: { DSH_HOME: home }, apiKey: {} }
      const text = (message: string) => DEEPSEEK.errorText!(message, ctx)
      expect(text('llm-deepseek: no API key for provider route "deepseek-official"; store DEEPSEEK_API_KEY')).toMatch(/No DeepSeek API key is saved in Renshi.*Settings → Agents/)
      expect(text('Authentication Fails, Your api key: ****0bad is invalid')).toMatch(/refused the API key saved in Renshi/)
      writeFileSync(join(home, '.credentials.yaml'), 'version: 1\nrefs:\n  DEEPSEEK_API_KEY: sk\n')
      expect(text('Authentication Fails, Your api key: ****0bad is invalid')).toMatch(/key saved in DeepSeek on this computer/)
      for (const m of ['no API key for provider route', 'Authentication Fails']) expect(text(m)).not.toMatch(/\b(ACP|dsh|harness)\b/i)
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})

describe('acpOutdated', () => {
  it('tells a CLI too old from a Node.js too old for it', () => {
    expect(acpOutdated(DEEPSEEK, 'dsh 0.2.2-rc.5')).toBeUndefined()
    expect(acpOutdated(DEEPSEEK, 'dsh 0.2.2-rc.1')).toBe('agent')
    // No version: the CLI did not run, most likely on an old Node.js.
    expect(acpOutdated(DEEPSEEK, '')).toBe('node')
    expect(acpOutdated(DEEPSEEK, '', { version: 'v22.1.0' })).toBe('node')
    expect(acpOutdated(DEEPSEEK, '', { version: '' })).toBe('node')
    expect(acpOutdated(DEEPSEEK, '', { version: 'v24.22.3' })).toBeUndefined()
    expect(acpOutdated({ ...DEEPSEEK, runtime: 'native' }, '')).toBeUndefined()
  })

  it('holds one that answers to the Node.js its own package.json asks for', () => {
    const on = (version: string, range?: string) => acpOutdated(DEEPSEEK, 'dsh 0.3.0-rc.2', { version, range })
    const range = DEEPSEEK.nodeRange
    // It starts on these, and is not made for them.
    for (const old of ['v24.22.2', 'v25.9.0', 'v26.0.0', 'v26.13.0']) expect(on(old, range), old).toBe('node')
    for (const good of ['v24.22.3', 'v24.30.0', 'v26.13.1', 'v27.0.0']) expect(on(good, range), good).toBeUndefined()
    // 0.2.2 takes Node.js 25.
    expect(on('v25.9.0', '>=24.9.0')).toBeUndefined()
    // No range read: it runs, so it is let be.
    expect(on('v25.9.0')).toBeUndefined()
  })

  it('says which Node.js to install', () => {
    expect(nodeNeeded(DEEPSEEK.nodeRange)).toBe('Node.js 24.22.3 or a later 24, or 26.13.1 or newer')
    expect(nodeNeeded('>=24.9.0')).toBe('Node.js 24.9.0 or newer')
    expect(nodeNeeded('24.x')).toBe('a newer Node.js')
    expect(nodeNeeded(undefined)).toBe('a newer Node.js')
  })
})
