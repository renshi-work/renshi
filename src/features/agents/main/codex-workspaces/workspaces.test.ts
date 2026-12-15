import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONNECTIONS, type CodexWorkspaces, type ProviderStatus } from '../../shared'
import { configureAgents, type AgentsHost } from '../host'

const { look, refreshCatalog } = vi.hoisted(() => ({
  look: { listener: (_: ProviderStatus[]) => {}, statuses: [] as ProviderStatus[] },
  refreshCatalog: vi.fn(async () => {})
}))
vi.mock('../status', () => ({
  onProviderStatuses: (listener: (statuses: ProviderStatus[]) => void) => (look.listener = listener),
  providerStatuses: async () => {
    look.listener(look.statuses)
    return look.statuses
  },
  runnablePath: async () => undefined
}))
vi.mock('../catalog', () => ({ refreshCatalog, agentCatalogs: () => ({}), completeList: async () => undefined }))

const { cancelCodexWorkspaceSwitch, codexWorkspaces, openCodexSignIn, refreshCodexWorkspaces, startCodexWorkspaces, switchCodexWorkspace } = await import('./workspaces')
const { startCodexTurn } = await import('./turns')

const home = mkdtempSync(join(tmpdir(), 'renshi-codex-workspaces-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))
const codex = join(home, 'codex')
writeFileSync(codex, `#!/bin/sh\nexec '${process.execPath}' '${join(__dirname, '..', 'testing', 'fake-codex.mjs')}' "$@"\n`)
chmodSync(codex, 0o755)

const PERSONAL = { accountId: 'ws-personal', name: null, kind: 'personal' }
const ACME = { accountId: 'ws-acme', name: 'Acme Studio', kind: 'workspace' }
const UNNAMED = { accountId: 'ws-12345678', name: null, kind: null }

let fake: object
let events: CodexWorkspaces[] = []
let opened: string[] = []
const shown = vi.fn()
configureAgents({
  appVersion: '1.0.0',
  settings: () => ({ connections: DEFAULT_CONNECTIONS }),
  onSettingsChange: () => {},
  agentEnv: () => ({ PATH: process.env.PATH ?? '', CODEX_HOME: home, FAKE_CODEX: JSON.stringify(fake) }),
  secrets: { get: () => undefined, set: () => {}, ids: () => [], unreadable: () => [] },
  statusesChanged: shown,
  codexWorkspacesChanged: (next: CodexWorkspaces) => events.push(next),
  openExternal: async (url: string) => void opened.push(url)
} as unknown as AgentsHost)

const signIn = (email: string, account_id = 'ws-personal') =>
  writeFileSync(join(home, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt', tokens: { id_token: `h.${Buffer.from(JSON.stringify({ email })).toString('base64url')}.s`, account_id } }))
const usedByCodex = () => (JSON.parse(readFileSync(join(home, 'auth.json'), 'utf8')) as { tokens: { account_id: string } }).tokens.account_id
const asked = () => (existsSync(join(home, 'log')) ? readFileSync(join(home, 'log'), 'utf8').split('\n').filter((m) => m.startsWith('accountSession/')) : [])
const status = (patch: Partial<ProviderStatus> = {}): ProviderStatus[] => [
  { id: 'codex', installed: true, loggedIn: true, path: codex, version: 'codex-cli 0.175.0', detail: 'Connected', connection: DEFAULT_CONNECTIONS.codex.method, secrets: [], ...patch }
]
/** The statuses are looked at and the list they start is read. */
async function lookAt(patch?: Partial<ProviderStatus>) {
  look.statuses = status(patch)
  look.listener(look.statuses)
  await refreshCodexWorkspaces()
}
const done = () => vi.waitFor(() => expect(codexWorkspaces().change).toBeUndefined(), 5000)
const steps = () => events.map((e) => e.change?.step).filter((step, i, all) => step && step !== all[i - 1])

describe.skipIf(process.platform === 'win32')('Codex’s workspaces', () => {
  beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    // What the last test's switch looks at once more when it ends.
    await refreshCodexWorkspaces()
    rmSync(join(home, 'log'), { force: true })
    fake = { workspaces: [PERSONAL, ACME, UNNAMED] }
    signIn('me@example.com')
    startCodexWorkspaces()
    events = []
    opened = []
    shown.mockClear()
    refreshCatalog.mockClear()
  })

  it('are listed with a name each, once for the same account', async () => {
    await lookAt()
    expect(codexWorkspaces()).toEqual({
      current: 'ws-personal',
      workspaces: [{ id: 'ws-personal', name: 'Personal' }, { id: 'ws-acme', name: 'Acme Studio' }, { id: 'ws-12345678', name: 'Workspace ws-12345' }]
    })
    await lookAt()
    expect(asked()).toHaveLength(1)
    await refreshCodexWorkspaces(true)
    expect(asked()).toHaveLength(2)
  })

  it('follow a sign-in made in a terminal', async () => {
    await lookAt()
    signIn('me@example.com', 'ws-acme')
    const read = refreshCodexWorkspaces()
    expect(codexWorkspaces().current).toBe('ws-acme')
    await read
    fake = { workspaces: [PERSONAL] }
    signIn('someone@example.com')
    const other = refreshCodexWorkspaces()
    // Never one account's workspaces under another.
    expect(codexWorkspaces().workspaces).toEqual([])
    await other
    expect(codexWorkspaces().workspaces).toHaveLength(1)
  })

  it('are none on an API key or signed out, and ask for an update of a Codex that cannot tell', async () => {
    await lookAt()
    await lookAt({ connection: 'api-key' })
    expect(codexWorkspaces()).toEqual({ workspaces: [] })
    await lookAt({ loggedIn: false })
    expect(codexWorkspaces()).toEqual({ workspaces: [] })
    await lookAt({ version: 'codex-cli 0.165.0' })
    expect(codexWorkspaces()).toEqual({ workspaces: [], needsVersion: '0.166.0' })
    expect(asked()).toHaveLength(1)
  })

  it('switch, with the models and statuses read before it is said done', async () => {
    await lookAt()
    switchCodexWorkspace('ws-acme')
    // One at a time.
    switchCodexWorkspace('ws-12345678')
    await done()
    expect(usedByCodex()).toBe('ws-acme')
    expect(codexWorkspaces()).toMatchObject({ current: 'ws-acme' })
    expect(codexWorkspaces().failed).toBeUndefined()
    expect(steps()).toEqual(['switching'])
    expect(shown).toHaveBeenCalledOnce()
    expect(refreshCatalog).toHaveBeenCalledWith('codex')
  })

  it('wait for a running turn, hold the next one, and can be cancelled meanwhile', async () => {
    await lookAt()
    const signal = new AbortController().signal
    const end = await startCodexTurn(signal)
    switchCodexWorkspace('ws-acme')
    await vi.waitFor(() => expect(codexWorkspaces().change).toEqual({ to: 'ws-acme', step: 'waiting', turns: 1 }))
    cancelCodexWorkspaceSwitch()
    await done()
    expect(codexWorkspaces()).toMatchObject({ current: 'ws-personal' })
    expect(codexWorkspaces().failed).toBeUndefined()

    fake = { workspaces: [PERSONAL, ACME], slow: 100 }
    switchCodexWorkspace('ws-acme')
    end()
    await vi.waitFor(() => expect(codexWorkspaces().change?.step).toBe('switching'))
    const next = await startCodexTurn(signal)
    // It started in the new workspace.
    expect(usedByCodex()).toBe('ws-acme')
    next()
    await done()
  })

  it('stay where they were when Codex refuses, with its reason', async () => {
    fake = { workspaces: [PERSONAL, ACME], refuse: { 'ws-acme': 'The selected workspace is unavailable' } }
    await lookAt()
    switchCodexWorkspace('ws-acme')
    await done()
    expect(codexWorkspaces()).toMatchObject({ current: 'ws-personal', failed: { to: 'ws-acme', reason: 'The selected workspace is unavailable' } })
    await refreshCodexWorkspaces(true)
    expect(codexWorkspaces().failed).toBeUndefined()
  })

  it('open the browser for one with a sign-in of its own', async () => {
    fake = { workspaces: [PERSONAL, ACME], sso: { 'ws-acme': 'done' } }
    await lookAt()
    switchCodexWorkspace('ws-acme')
    await done()
    expect(opened).toEqual(['https://auth.example/sign-in'])
    expect(steps()).toEqual(['switching', 'sign-in', 'switching'])
    expect(codexWorkspaces().current).toBe('ws-acme')
  })

  it('say why a sign-in did not work, and let chats run while it waits', async () => {
    fake = { workspaces: [PERSONAL, ACME], sso: { 'ws-acme': 'denied' } }
    await lookAt()
    switchCodexWorkspace('ws-acme')
    await done()
    expect(codexWorkspaces().failed?.reason).toBe('Access denied')

    fake = { workspaces: [PERSONAL, ACME], sso: { 'ws-acme': 'never' } }
    switchCodexWorkspace('ws-acme')
    await vi.waitFor(() => expect(codexWorkspaces().change?.step).toBe('sign-in'))
    ;(await startCodexTurn(new AbortController().signal))()
    await openCodexSignIn()
    expect(opened).toHaveLength(3)
    cancelCodexWorkspaceSwitch()
    await done()
    expect(codexWorkspaces()).toMatchObject({ current: 'ws-personal' })
    expect(codexWorkspaces().failed).toBeUndefined()
    // Nothing to open any more.
    await openCodexSignIn()
    expect(opened).toHaveLength(3)
  })
})
