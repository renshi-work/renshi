import { describe, expect, it, vi } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { browserName, browserPartition, type BrowserIdentity, type IdentityAccess, type SessionBrowser } from '../shared'
import { ChatBrowsers } from './chat-browsers'
import type { BrowserSettings } from './identities/types'
import { SessionBrowsers } from './session-browsers'
import type { WorkspaceBrowser } from './workspace-browser'

const PROJECT = '/work/shop'
const C1 = 'c1' as ChatId
const C2 = 'c2' as ChatId

/** A browser without pages: what the slice and the chats read of one. */
function fakeBrowser(meta: SessionBrowser, settings: () => BrowserSettings) {
  let agent = false
  const opened: string[] = []
  return {
    meta,
    get id() {
      return meta.id
    },
    get name() {
      return browserName(meta, settings())
    },
    get partition() {
      return browserPartition(meta)
    },
    get driver() {
      return meta.driver
    },
    get agentActive() {
      return agent
    },
    setAgent: vi.fn((on: boolean) => (agent = on)),
    tabs: { open: (url: string) => opened.push(url) },
    tabsIfOpen: null,
    opened,
    dispose: vi.fn(),
    syncSignIns: vi.fn(),
    syncPageSettings: vi.fn()
  }
}
type FakeBrowser = ReturnType<typeof fakeBrowser>

function setup(opts: { browsers?: SessionBrowser[]; chats?: { id: ChatId; browserPartition?: string; hasBrowser?: boolean }[]; access?: Record<string, IdentityAccess> } = {}) {
  const identities: BrowserIdentity[] = [
    { id: 'admin', name: 'Admin', createdAt: 0 },
    { id: 'customer', name: 'Customer', createdAt: 0 },
    { id: 'root', name: 'Root', createdAt: 0 }
  ]
  const access = opts.access ?? { admin: 'allow', customer: 'ask', root: 'never' }
  const settings: BrowserSettings = {
    browserIdentities: identities,
    projects: { [PROJECT]: { browserIdentities: Object.entries(access).map(([identity, agentAccess]) => ({ identity, agentAccess })) } }
  }
  const chatMetas = (opts.chats ?? [{ id: C1 }, { id: C2 }]).map((c) => ({ ...c, slot: c.id === C1 ? 1 : 2, running: false, permissionMode: 'ask' as const }))
  const meta = { browsers: opts.browsers, chats: chatMetas, startUrl: 'https://shop.test' }
  const created: FakeBrowser[] = []
  const chats = new Map<ChatId, ChatBrowsers>()
  const host = {
    meta,
    chat: (id: ChatId) => chats.get(id),
    settings: () => settings,
    identityUsed: vi.fn(),
    opened: vi.fn(),
    create: (m: SessionBrowser) => {
      const browser = fakeBrowser(m, () => settings)
      created.push(browser)
      return browser as unknown as WorkspaceBrowser
    },
    closed: vi.fn(),
    clearStorage: vi.fn(),
    changed: vi.fn()
  }
  const session = new SessionBrowsers(host)
  const asks: string[] = []
  let answer: 'allow' | 'always' | 'deny' = 'allow'
  for (const c of chatMetas) {
    chats.set(
      c.id,
      new ChatBrowsers({
        chatId: c.id,
        slot: () => c.slot,
        hasBrowser: () => c.hasBrowser !== false,
        running: () => c.running,
        legacyPartition: () => c.browserPartition,
        session: () => session,
        project: () => PROJECT,
        startUrl: () => meta.startUrl,
        permissionMode: () => c.permissionMode,
        settings: () => settings,
        requestPermission: async (tool, input) => {
          asks.push(`${tool}: ${(input as { change: string }).change}`)
          return answer
        },
        closeTools: vi.fn(),
        agentWrote: vi.fn(),
        createServer: vi.fn()
      })
    )
  }
  return {
    host,
    session,
    created,
    settings,
    asks,
    answer: (a: typeof answer) => (answer = a),
    chat: (id: ChatId) => chats.get(id)!,
    meta: (id: ChatId) => chatMetas.find((c) => c.id === id)!
  }
}

const signal = new AbortController().signal

describe('SessionBrowsers', () => {
  it('opens a browser last, on the start page, and closes it with its private storage', () => {
    const { session, host, created } = setup()
    const a = session.open({ kind: 'private' })
    const b = session.open({ kind: 'identity', identity: 'admin', url: 'https://shop.test/admin' })
    expect(session.list()).toEqual([a, b])
    expect(created.map((c) => c.opened)).toEqual([['https://shop.test'], ['https://shop.test/admin']])
    expect(b.name).toBe('Admin')
    expect(host.identityUsed).toHaveBeenCalledWith('admin')
    expect(host.opened.mock.calls).toEqual([
      ['user', 'private'],
      ['user', 'identity']
    ])
    session.close(a.id)
    expect(session.list()).toEqual([b])
    expect(created[0].dispose).toHaveBeenCalled()
    expect(host.clearStorage).toHaveBeenCalledWith(a.partition)
    expect(host.closed).toHaveBeenCalledWith(a.id, a.partition, true)
    // An identity's sign-ins stay when its browser closes.
    session.close(b.id)
    expect(host.clearStorage).toHaveBeenCalledTimes(1)
  })

  it('refuses a name another browser of the session has, and an identity that is gone', () => {
    const { session } = setup()
    session.open({ kind: 'private', name: 'Checkout' })
    expect(() => session.open({ kind: 'private', name: 'checkout' })).toThrow('already named "Checkout"')
    expect(() => session.open({ kind: 'identity', identity: 'gone' })).toThrow('That identity no longer exists.')
  })

  it('never lets two chats drive one browser, and refuses while the driver’s agent acts in it', () => {
    const { session, chat, meta } = setup()
    const browser = session.open({ kind: 'private' })
    session.setDriver(browser.id, C1)
    expect(browser.driver).toBe(C1)
    expect(chat(C1).current()).toBe(browser)
    // Giving it to chat 2 takes it from chat 1.
    session.setDriver(browser.id, C2)
    expect(browser.driver).toBe(C2)
    expect(chat(C1).driven()).toEqual([])
    // Chat 2's agent works in it: it cannot be taken back meanwhile.
    meta(C2).running = true
    chat(C2).using()
    expect(() => session.setDriver(browser.id, null)).toThrow("Chat 2's agent is using Private. Stop it first.")
    meta(C2).running = false
    chat(C2).stopUsing()
    session.setDriver(browser.id, null)
    expect(browser.driver).toBeUndefined()
  })

  it('refuses a chat without the browser tools ("No profile"), or one that is closed', () => {
    const { session } = setup({ chats: [{ id: C1, hasBrowser: false }] })
    const browser = session.open({ kind: 'private' })
    expect(() => session.setDriver(browser.id, C1)).toThrow('Chat 1 runs without a profile and has no browser tools.')
    expect(() => session.setDriver(browser.id, C2)).toThrow('That chat is closed.')
  })

  it('on load drops private browsers, legacy ones of closed chats and those of deleted identities, then adopts open chats’ legacy browsers', () => {
    const saved: SessionBrowser[] = [
      { id: 'p' as BrowserId, kind: 'private', ordinal: 1, createdAt: 0, openedBy: 'user' },
      { id: 'a' as BrowserId, kind: 'identity', identity: 'admin', ordinal: 1, createdAt: 0, openedBy: 'user', driver: 'c9' as ChatId },
      { id: 'x' as BrowserId, kind: 'identity', identity: 'deleted', ordinal: 1, createdAt: 0, openedBy: 'user' },
      { id: 'l' as BrowserId, kind: 'private', ordinal: 2, createdAt: 0, openedBy: 'user', legacyPartition: 'persist:old-c9', driver: 'c9' as ChatId }
    ]
    const { session, chat } = setup({ browsers: saved, chats: [{ id: C1, browserPartition: 'persist:vqa-s-c1' }, { id: C2 }] })
    session.load()
    expect(session.list().map((b) => b.id)).toEqual(['a'])
    // The admin browser's driver is not open any more: it is the user's.
    expect(session.get('a' as BrowserId)!.driver).toBeUndefined()
    session.adoptLegacy(chat(C1))
    session.adoptLegacy(chat(C2))
    const legacy = session.list()[1]
    expect(legacy.meta).toMatchObject({ kind: 'private', legacyPartition: 'persist:vqa-s-c1', driver: C1, openedBy: C1 })
    // Adopted once only.
    session.adoptLegacy(chat(C1))
    expect(session.list()).toHaveLength(2)
  })

  it('closes the browsers of a deleted identity', () => {
    const { session } = setup()
    session.open({ kind: 'identity', identity: 'admin' })
    const kept = session.open({ kind: 'private' })
    session.closeOrphans(new Set(['customer']))
    expect(session.list()).toEqual([kept])
  })
})

describe('ChatBrowsers', () => {
  it('falls back to the first browser it drives when its current one is gone, and opens a private one when it drives none', () => {
    const { session, chat } = setup()
    const one = session.open({ kind: 'private', driver: chat(C1) })
    const two = session.open({ kind: 'private', driver: chat(C1) })
    expect(chat(C1).current()).toBe(two)
    session.close(two.id)
    expect(chat(C1).current()).toBe(one)
    session.close(one.id)
    expect(chat(C1).current()).toBeUndefined()
    const opened = chat(C1).forAgent()
    expect(opened.meta).toMatchObject({ kind: 'private', driver: C1, openedBy: C1 })
  })

  it('refuses the agent’s next call once after the user took its browser back, and tells it', () => {
    const { session, chat } = setup()
    const browser = session.open({ kind: 'private' })
    session.setDriver(browser.id, C1)
    expect(chat(C1).note()).toBe('The user gave you the browser "Private": your browser tools now act on it.')
    session.setDriver(browser.id, null)
    expect(() => chat(C1).forAgent()).toThrow('The user took back the browser "Private": that call did not run.')
    // Only once: the next call opens a private browser of its own.
    expect(chat(C1).forAgent().meta.openedBy).toBe(C1)
    expect(chat(C1).note()).toBe('The user took back the browser "Private": you no longer drive it.')
    expect(chat(C1).note()).toBe('')
  })

  it('lets go of its browsers: the ones it opened close, the ones it was given go back to the user', () => {
    const { session, chat } = setup()
    const own = session.open({ kind: 'private', driver: chat(C1) })
    const given = session.open({ kind: 'private' })
    session.setDriver(given.id, C1)
    chat(C1).release()
    expect(session.has(own.id)).toBe(false)
    expect(given.driver).toBeUndefined()
  })
})

describe('AgentBrowsers', () => {
  it('never shows a Never identity or its browsers to the agent', () => {
    const { session, chat } = setup()
    session.open({ kind: 'identity', identity: 'root' })
    const list = chat(C1).agent.list()
    expect(list).not.toContain('Root')
    expect(list).toContain('- Admin: kept sign-ins.')
    expect(list).toContain('- Customer: kept sign-ins, the user is asked first.')
  })

  it('refuses a Never identity and one the project does not use', async () => {
    const { chat } = setup({ access: { admin: 'allow', root: 'never' } })
    await expect(chat(C1).agent.open('Root', undefined, undefined, signal)).rejects.toThrow('No browser kind "Root"')
    await expect(chat(C1).agent.open('Customer', undefined, undefined, signal)).rejects.toThrow('No browser kind "Customer"')
  })

  it('asks once per chat for an Ask identity when the user allows it for the chat', async () => {
    const { chat, asks, answer } = setup()
    answer('always')
    await chat(C1).agent.open('Customer', undefined, undefined, signal)
    await chat(C1).agent.open('Customer', undefined, undefined, signal)
    expect(asks).toEqual(['mcp__qa__open_browser: Open a browser as Customer'])
    // Another chat is asked again.
    answer('deny')
    await expect(chat(C2).agent.open('Customer', undefined, undefined, signal)).rejects.toThrow('The user declined.')
    expect(asks).toHaveLength(2)
  })

  it('switches to its own browsers at once, asks for the user’s, and never takes another chat’s', async () => {
    const { session, chat, asks } = setup()
    const own = session.open({ kind: 'private', driver: chat(C1), name: 'Mine' })
    const users = session.open({ kind: 'private', name: 'Yours' })
    session.open({ kind: 'private', driver: chat(C2), name: 'Theirs' })
    expect(await chat(C1).agent.switch('Mine', signal)).toBe('Your browser tools now act on "Mine".')
    await expect(chat(C1).agent.switch('Theirs', signal)).rejects.toThrow("\"Theirs\" is chat 2's: two chats never drive one browser.")
    await chat(C1).agent.switch('Yours', signal)
    expect(asks).toEqual(['mcp__qa__switch_browser: Let chat 1 use Yours'])
    expect(users.driver).toBe(C1)
    expect(chat(C1).current()).toBe(users)
    // Only the browsers it opened close.
    expect(() => chat(C1).agent.close('Yours')).toThrow('"Yours" is not one you opened: the user gave it to you; leave it open.')
    expect(chat(C1).agent.close('Mine')).toBe('Closed "Mine".')
    expect(session.has(own.id)).toBe(false)
  })
})
