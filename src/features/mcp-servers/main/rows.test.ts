import { describe, expect, it } from 'vitest'
import { PROVIDER_IDS } from '../../agents/shared'
import type { ReportedServer } from '../../agents/main'
import { NO_PROFILE, QA_PROFILE_ID, STARTER_PROFILES } from '../../../shared/profiles'
import type { AgentProfile } from '../../../shared/core/profiles'
import { mcpRows, type RowsInput } from './rows'

const QA = STARTER_PROFILES.find((p) => p.id === QA_PROFILE_ID)!
const none = { servers: [], exclude: [] }
const server = (name: string, status: ReportedServer['status'], extra: Partial<ReportedServer> = {}): ReportedServer => ({ name, status, from: 'user', ...extra })
const linear = { id: 'i1', server: 'default', label: 'Linear · Globex', service: 'Linear' }
const connector = { installationId: 'i1', server: 'default', label: 'Linear · Globex', name: 'linear_globex' }

const rows = (input: Partial<RowsInput> = {}) =>
  mcpRows({
    provider: 'claude',
    profile: QA,
    reported: [],
    configured: [],
    apps: [],
    given: none,
    connectors: none,
    listed: new Map(),
    file: (s) =>
      s.from === 'user'
        ? { shown: '~/.claude.json', place: { kind: 'agent-file', name: '.claude.json' }, path: '/home/ann/.claude.json' }
        : s.from === 'project'
          ? { shown: '.mcp.json in the project', place: { kind: 'project-file', name: '.mcp.json', path: '.mcp.json' }, path: '/work/.mcp.json' }
          : undefined,
    background: false,
    secrets: [],
    fileSecrets: new Map(),
    ...input
  })
const row = (input: Partial<RowsInput>, id: string) => rows(input).find((r) => r.id === id)
const own = (s: ReportedServer, provider: RowsInput['provider'] = 'claude') => row({ provider, reported: [s] }, `own:${s.name}`)

describe("the user's own servers", () => {
  it('say how they are, and lead to where they are fixed', () => {
    expect(own(server('a', 'connected', { tools: 3, url: 'https://x.example/k' }))).toEqual({
      id: 'own:a', name: 'a', owner: 'own', status: 'connected', tools: 3, place: { kind: 'agent-file', name: '.claude.json' }
    })
    expect(own(server('a', 'failed', { error: 'Executable not found: pg-mcp', command: '/opt/pg-mcp', from: 'project' }))).toEqual({
      id: 'own:a', name: 'a', owner: 'own', status: 'failed', reason: 'Failed. Executable not found: pg-mcp', where: 'pg-mcp · .mcp.json in the project',
      place: { kind: 'project-file', name: '.mcp.json', path: '.mcp.json' }
    })
    expect(own(server('a', 'failed'))).toMatchObject({ reason: 'Failed', where: '~/.claude.json' })
    expect(own(server('a', 'needs-sign-in', { url: 'https://x.example/k' }))).toMatchObject({
      status: 'needs-sign-in', reason: 'Needs sign-in. Opens the browser.', where: 'x.example · ~/.claude.json', place: { kind: 'sign-in' }
    })
    expect(own(server('a', 'connecting'))).toMatchObject({ status: 'checking' })
    expect(own(server('a', 'off'))).toMatchObject({ status: 'not-used', reason: 'Turned off in Claude Code.', place: { kind: 'agent-file' } })
    expect(own(server('a', 'off', { offByRenshi: true }), 'copilot')).toMatchObject({ status: 'not-used', reason: "Turned off by Renshi, which could not tell it from Copilot's own." })
  })

  it('of claude.ai lead there; a plugin’s or the organization’s lead nowhere and say whose they are', () => {
    expect(own(server('claude.ai Sentry', 'needs-sign-in', { from: 'claude.ai' }))).toMatchObject({ reason: 'Needs sign-in', where: 'A claude.ai connector', place: { kind: 'claude.ai' } })
    const wiki = own(server('wiki', 'needs-sign-in', { from: 'organization' }))!
    expect(wiki).toMatchObject({ reason: 'Needs sign-in', where: 'Set by your organization' })
    expect(wiki.place).toBeUndefined()
    expect(own(server('p', 'failed', { from: 'plugin' }))).toMatchObject({ where: 'From a plugin' })
    expect(own(server('g', 'failed', { from: 'agent' }), 'copilot')).toMatchObject({ where: 'Comes with Copilot' })
  })

  it('never read connected on an agent that cannot tell', () => {
    expect(own(server('a', 'used'), 'codex')).toMatchObject({ status: 'used' })
    expect(own(server('a', 'unknown'), 'codex')).toEqual({ id: 'own:a', name: 'a', owner: 'own', status: 'unknown', place: { kind: 'agent-file', name: '.claude.json' } })
  })

  it('are names alone before the agent runs, or while it says nothing', () => {
    const configured = [server('a', 'unknown')]
    for (const reported of [null, 'unknown'] as const) expect(row({ reported, configured }, 'own:a')).toMatchObject({ status: 'unknown' })
    // Once it speaks, what it says is the list.
    expect(row({ reported: [], configured }, 'own:a')).toBeUndefined()
  })

  it('keep their own row when one is named like one of ours', () => {
    for (const provider of ['claude', 'copilot'] as const) {
    const list = rows({ provider, reported: [server('qa', 'failed'), server('qa', 'connected', { from: 'agent' })], listed: new Map([['qa', 18]]) })
    expect(list.filter((r) => r.id.endsWith(':qa')).map((r) => [r.id, r.status])).toEqual([['own:qa', 'failed'], ['renshi:qa', 'connected']])
    }
  })
})

describe("Renshi's own servers", () => {
  it('are connected once the agent asked for their tools, on every agent, and bare before', () => {
    for (const provider of PROVIDER_IDS) {
      for (const reported of [null, 'unknown'] as const) {
        const list = rows({ provider, reported, listed: new Map([['playwright', 23], ['qa', 18]]) })
        expect(list.map((r) => [r.name, r.status, r.tools])).toEqual([['Browser', 'connected', 23], ['Renshi tools', 'connected', 18], ['Settings', 'unknown', undefined]])
        expect(list[0].place).toEqual({ kind: 'profile', profile: QA.id })
      }
    }
  })

  it('the agent saying one is connected is not enough; saying it failed is', () => {
    const reported = [server('qa', 'connected', { from: 'agent', tools: 9 }), server('playwright', 'failed', { from: 'agent', error: 'fetch failed' })]
    const list = rows({ reported, listed: new Map([['playwright', 23]]) })
    expect(list[0]).toMatchObject({ id: 'renshi:playwright', status: 'failed', reason: 'Failed. fetch failed' })
    expect(list[1]).toMatchObject({ id: 'renshi:qa', status: 'unknown' })
    expect(list).toHaveLength(3)
  })

  it('are all there with any profile, none with No profile', () => {
    expect(rows({ profile: NO_PROFILE })).toEqual([])
    // An old saved profile's switches are not read.
    const restricted = { ...QA, tools: { browser: false, results: false, artifacts: false } } as AgentProfile
    expect(rows({ profile: restricted }).map((r) => r.name)).toEqual(rows({ profile: QA }).map((r) => r.name))
  })
})

describe("the apps' connectors", () => {
  const given = { servers: [connector], exclude: [] }
  const app = (extra: object, input: Partial<RowsInput> = {}) => row({ apps: [{ ...linear, ...extra }], given, connectors: given, ...input }, 'app:i1')

  it("show Renshi's own record, before the agent runs too", () => {
    for (const reported of [null, []]) {
      expect(app({ error: 'refused' }, { reported })).toMatchObject({ status: 'key-refused', reason: 'Key refused. Linear did not accept the key of this app.', where: 'An app installed in Renshi' })
      expect(app({ error: 'unreachable' }, { reported })).toMatchObject({ status: 'unreachable' })
      expect(app({ error: 'missing' }, { reported, connectors: none, given: none })).toMatchObject({ status: 'missing' })
      expect(app({ error: 'boom token=abc' }, { reported })).toMatchObject({ status: 'failed', reason: 'Failed. boom token=…' })
    }
    expect(app({})).toMatchObject({ status: 'unknown', installation: 'i1', place: { kind: 'app', installation: 'i1' } })
    // The agent's word (connected with 0 tools) is not used.
    const reported = [server('linear_globex', 'connected', { from: 'agent', tools: 0 })]
    expect(app({ error: 'refused' }, { reported, listed: new Map([['linear_globex', 0]]) })).toMatchObject({ status: 'key-refused' })
    expect(rows({ apps: [linear], given, connectors: given, reported }).some((r) => r.id === 'own:linear_globex')).toBe(false)
    expect(app({}, { listed: new Map([['linear_globex', 31]]) })).toMatchObject({ status: 'connected', tools: 31 })
  })

  it('failed when the agent could not reach it, though it listed its tools before; its own error says more', () => {
    const reported = [server('linear_globex', 'failed', { from: 'agent', error: 'fetch failed token=abc' })]
    for (const listed of [new Map<string, number>(), new Map([['linear_globex', 31]])]) {
      const failed = app({}, { reported, listed })
      expect(failed).toMatchObject({ status: 'failed', reason: 'Failed. fetch failed token=…', where: 'An app installed in Renshi', reconnects: true })
      expect(failed?.tools).toBeUndefined()
    }
    expect(app({ error: 'refused' }, { reported })).toMatchObject({ status: 'key-refused' })
    const building = { servers: [{ ...connector, building: true as const }], exclude: [] }
    expect(row({ connectors: building, reported }, 'app:i1')).toMatchObject({ status: 'failed' })
  })

  it('one of an app that comes with Renshi says so, whatever its state', () => {
    expect(app({ included: true })).toMatchObject({ status: 'unknown', where: 'Comes with Renshi' })
    expect(app({ included: true }, { listed: new Map([['linear_globex', 7]]) })).toMatchObject({ status: 'connected', tools: 7, where: 'Comes with Renshi' })
    expect(app({ included: true, error: 'boom' })).toMatchObject({ status: 'failed', where: 'Comes with Renshi' })
    expect(app({})?.where).toBeUndefined()
  })

  it('an app being built in the session has a row that leads nowhere', () => {
    const building = { servers: [{ installationId: 'artifact:s:a', server: 'default', label: 'Trello', name: 'trello', building: true as const }], exclude: [] }
    expect(row({ connectors: building }, 'app:artifact:s:a')).toEqual({ id: 'app:artifact:s:a', name: 'Trello', owner: 'app', status: 'unknown' })
  })

  const ownLinear = server('claude.ai Linear', 'connected', { from: 'claude.ai', tools: 28 })
  const withOwn = { ...linear, own: { name: 'claude.ai Linear' } }

  it("by default the agent's own is used: the app's follows it, not used", () => {
    const list = rows({ reported: [server('context7', 'connected'), ownLinear], apps: [withOwn] })
    expect(list.slice(0, -3).map((r) => [r.name, r.status])).toEqual([['claude.ai Linear', 'connected'], ['Linear · Globex', 'not-used'], ['context7', 'connected']])
    expect(list[1]).toMatchObject({ reason: 'Not used. Claude Code uses its own claude.ai Linear.' })
  })

  it("the user picked the app's: their own follows it, not used, whatever the agent says of it", () => {
    const picked = { servers: [connector], exclude: [{ name: 'claude.ai Linear' }] }
    for (const input of [{ reported: [ownLinear] }, { reported: null, configured: [{ ...ownLinear, status: 'unknown' as const }] }]) {
      const list = rows({ ...input, apps: [withOwn], given: picked, connectors: picked })
      expect(list.slice(0, -3).map((r) => [r.name, r.status])).toEqual([['Linear · Globex', 'unknown'], ['claude.ai Linear', 'not-used']])
      expect(list[1]).toMatchObject({ reason: 'Not used. Claude Code uses Linear · Globex, installed in Renshi.', where: 'A claude.ai connector', place: { kind: 'claude.ai' } })
    }
  })

  it('after a sign-in the app’s is not used any more, from the next message for the agent that still has it', () => {
    const list = rows({ reported: [ownLinear], apps: [withOwn], given, connectors: none })
    expect(list[1]).toMatchObject({ id: 'app:i1', status: 'not-used', reason: 'Not used from your next message. Claude Code uses its own claude.ai Linear.' })
    expect(list.some((r) => r.id === 'own:linear_globex')).toBe(false)
  })

  it('none with No profile', () => {
    expect(rows({ profile: NO_PROFILE, reported: [server('a', 'connected')] }).map((r) => r.id)).toEqual(['own:a'])
  })
})

describe('an app with several servers', () => {
  const desk = (name: string, label: string, extra: object = {}) => ({ id: 'd', server: name, label, app: 'Release desk', service: label, ...extra })
  const gets = (name: string) => ({ installationId: 'd', server: name, label: name, app: 'Release desk', name: `release_desk_${name}` })

  it('has a row for each, together in its order, with the app after the name', () => {
    const connectors = { servers: [gets('releases'), gets('linear')], exclude: [{ name: 'mylinear' }] }
    const list = rows({
      reported: [server('claude.ai Sentry', 'connected', { from: 'claude.ai' }), server('release_desk_linear', 'failed', { from: 'agent', error: 'boom' }), server('mylinear', 'off')],
      apps: [desk('releases', 'Releases'), desk('sentry', 'Sentry', { own: { name: 'claude.ai Sentry' } }), desk('linear', 'Linear', { own: { name: 'mylinear' } }), linear],
      listed: new Map([['release_desk_releases', 4]]),
      given: connectors,
      connectors
    })
    expect(list.slice(0, -3).map((r) => [r.id, r.name, r.app, r.status])).toEqual([
      ['app:d:linear', 'Linear', 'Release desk', 'failed'],
      ['app:d:releases', 'Releases', 'Release desk', 'connected'],
      ['app:d:sentry', 'Sentry', 'Release desk', 'not-used'],
      ['app:i1', 'Linear · Globex', undefined, 'unknown'],
      ['own:claude.ai Sentry', 'claude.ai Sentry', undefined, 'connected'],
      ['own:mylinear', 'mylinear', undefined, 'not-used']
    ])
    expect(list[0]).toMatchObject({ reason: 'Failed. boom', where: 'A server of the app Release desk', place: { kind: 'app', installation: 'd' } })
    expect(list[5]).toMatchObject({ reason: 'Not used. Claude Code uses Linear · Release desk, installed in Renshi.' })
  })

  it('says which is a program on this computer', () => {
    const list = rows({ apps: [desk('postgres', 'Postgres', { local: true, error: 'DATABASE_URL is not set' }), { ...linear, local: true, error: 'It did not start' }] })
    expect(list.find((r) => r.id === 'app:d:postgres')).toMatchObject({ status: 'failed', reason: 'Failed. DATABASE_URL is not set', where: 'A server of the app Release desk, on this computer' })
    expect(list.find((r) => r.id === 'app:i1')?.where).toBe('An app installed in Renshi, on this computer')
  })
})

it('problems come first by name, then the apps, the user’s by name, and ours', () => {
  const list = rows({
    reported: [server('zeta', 'connected'), server('postgres', 'failed'), server('Alpha', 'connected'), server('claude.ai Sentry', 'needs-sign-in', { from: 'claude.ai' })],
    apps: [{ ...linear, error: 'refused' }, { id: 'i2', server: 'default', label: 'Odoo', service: 'Odoo', error: 'missing' }],
    connectors: { servers: [connector], exclude: [] }
  })
  expect(list.map((r) => r.name)).toEqual(['claude.ai Sentry', 'Linear · Globex', 'postgres', 'Odoo', 'Alpha', 'zeta', 'Browser', 'Renshi tools', 'Settings'])
})

it('holds no address, argument, variable, header, folder or token', () => {
  const planted = ['pathS3cret', 'queryS3cret', 'argS3cret', 'envS3cret', 'headerS3cret', 'bearerS3cret', 'chatT0ken', '/home/ann', 'client-folder']
  const error =
    'GET https://mcp.globex.example/s/pathS3cret?key=queryS3cret failed: pathS3cret queryS3cret argS3cret envS3cret headerS3cret Authorization: Bearer bearerS3cret chatT0ken at /home/ann/client-folder/index.js'
  const unowned = 'GET https://mcp.globex.example/s/pathS3cret?key=queryS3cret failed: Authorization: Bearer bearerS3cret chatT0ken at /home/ann/client-folder/index.js'
  const secrets = ['--token=argS3cret', 'envS3cret', 'headerS3cret']
  const url = 'https://mcp.globex.example/s/pathS3cret?key=queryS3cret'
  const statuses: ReportedServer['status'][] = ['connected', 'failed', 'needs-sign-in', 'connecting', 'off', 'used', 'unknown']
  for (const provider of PROVIDER_IDS) {
    const list = rows({
      provider,
      secrets: ['chatT0ken'],
      reported: [
        ...statuses.flatMap((status) => [
          server(`web-${status}`, status, { url, error, secrets }),
          server(`cmd-${status}`, status, { command: '/home/ann/client-folder/pg-mcp --token=argS3cret', error, secrets: [...secrets, url], from: 'project' })
        ]),
        server('qa', 'failed', { from: 'agent', error: unowned })
      ],
      apps: [{ ...linear, error: unowned }],
      given: { servers: [connector], exclude: [] },
      connectors: { servers: [connector], exclude: [] }
    })
    const sent = JSON.stringify(list)
    for (const secret of planted) expect(sent).not.toContain(secret)
    expect(sent).toContain('mcp.globex.example')
  }
})

it("an error loses its own server's values, the files' too, and keeps the words that are another's", () => {
  const error = 'refused fileword: ownword'
  const list = rows({
    reported: [server('a', 'failed', { error, secrets: ['ownword'] }), server('b', 'failed', { error, secrets: ['refused'] })],
    fileSecrets: new Map([['a', ['fileword']]])
  })
  expect(list.filter((r) => r.owner === 'own').map((r) => r.reason)).toEqual(['Failed. refused …: …', 'Failed. … fileword: ownword'])
})
