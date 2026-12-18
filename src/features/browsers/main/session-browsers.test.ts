import { describe, expect, it, vi } from 'vitest'
import type { BrowserId, ChatId } from '../../../shared/core/ids'
import { browserName, browserPartition, type BrowserIdentity, type BrowserState, type SessionBrowser } from '../shared'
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
    /** What its page shows (a title), for the label its tab reads. */
    page: null as { title: string; url: string } | null,
    state(): BrowserState | null {
      return this.page ? ({ url: this.page.url, title: this.page.title, tabs: [{ id: 't1', url: this.page.url, title: this.page.title }], activeTab: 't1' } as unknown as BrowserState) : null
    },
    opened,
    dispose: vi.fn(),
    syncSignIns: vi.fn(),
    syncPageSettings: vi.fn(),
    driverChanged: vi.fn()
  }
}
type FakeBrowser = ReturnType<typeof fakeBrowser>

function setup(opts: { browsers?: SessionBrowser[]; chats?: { id: ChatId; browserPartition?: string; hasBrowser?: boolean }[] } = {}) {
  const identities: BrowserIdentity[] = [
    { id: 'admin', name: 'Admin', createdAt: 0 },
    { id: 'customer', name: 'Customer', createdAt: 0 },
    { id: 'root', name: 'Root', createdAt: 0 }
  ]
  // Admin and Customer are given to the project, Root is not.
  const settings: BrowserSettings = {
    browserIdentities: identities,
    projects: { [PROJECT]: { browserIdentities: [{ identity: 'admin' }, { identity: 'customer' }] } }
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
  const sent: { chat: ChatId; text: string }[] = []
  const handOffs: string[] = []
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
        createServer: vi.fn(),
        extensions: () => null,
        askCard: async () => null,
        sendAsUser: async (text) => void sent.push({ chat: c.id, text }),
        signInHandOff: (step) => void handOffs.push(step)
      })
    )
  }
  return {
    host,
    session,
    created,
    settings,
    asks,
    sent,
    handOffs,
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

  it('numbers a name the session has when asked (a site view opened again)', () => {
    const { session } = setup()
    const names = ['Tidemail', 'Tidemail', 'tidemail'].map((name) => session.open({ kind: 'private', name, numbered: true }).name)
    expect(names).toEqual(['Tidemail', 'Tidemail 2', 'tidemail 3'])
    expect(session.open({ kind: 'private', name: 'x'.repeat(40), numbered: true }).name).toBe('x'.repeat(40))
    expect(session.open({ kind: 'private', name: 'x'.repeat(40), numbered: true }).name).toBe(`${'x'.repeat(38)} 2`)
  })

  it('numbers past the page title an unnamed browser shows, so no two tabs read the same', () => {
    const { session, created } = setup()
    session.open({ kind: 'identity', identity: 'admin' })
    created[0].page = { title: 'Berth 2 dredging', url: 'https://wiki.test/berth-2' }
    expect(session.open({ kind: 'identity', identity: 'admin', name: 'Berth 2 dredging', numbered: true }).name).toBe('Berth 2 dredging 2')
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

  it('on load makes a browser its opener no longer drives the user’s, so Give to chat and closing the chat keep it', () => {
    const saved: SessionBrowser[] = [
      // Taken back from chat 1 before this rule: no driver, still marked as chat 1's.
      { id: 't' as BrowserId, kind: 'identity', identity: 'admin', ordinal: 1, createdAt: 0, openedBy: C1 },
      // Moved from chat 1 to chat 2.
      { id: 'm' as BrowserId, kind: 'identity', identity: 'customer', ordinal: 1, createdAt: 0, openedBy: C1, driver: C2 },
      // Still driven by the chat whose agent opened it.
      { id: 'o' as BrowserId, kind: 'identity', identity: 'admin', ordinal: 2, createdAt: 0, openedBy: C1, driver: C1 }
    ]
    const { session, chat, settings } = setup({ browsers: saved })
    session.load()
    expect(session.list().map((b) => [b.id, b.meta.openedBy])).toEqual([
      ['t', 'user'],
      ['m', 'user'],
      ['o', C1]
    ])
    const taken = session.get('t' as BrowserId)!
    settings.projects[PROJECT] = { browserIdentities: [{ identity: 'customer' }] }
    session.setDriver(taken.id, C2)
    expect(chat(C2).forAgent()).toBe(taken)
    const moved = session.get('m' as BrowserId)!
    expect(() => chat(C2).agent.close(moved.name)).toThrow('is not one you opened')
    chat(C2).release()
    expect(session.has(taken.id) && session.has(moved.id)).toBe(true)
    expect([taken.driver, moved.driver]).toEqual([undefined, undefined])
  })

  it('closes the browsers of a deleted identity', () => {
    const { session } = setup()
    session.open({ kind: 'identity', identity: 'admin' })
    const kept = session.open({ kind: 'private' })
    session.closeOrphans(new Set(['customer']))
    expect(session.list()).toEqual([kept])
  })
})

describe('SessionBrowsers.openLink (a link of a chat, on the browser the user chose)', () => {
  const LINK = 'https://mobbin.com/screens/1'
  const work = { kind: 'identity', identity: 'customer' } as const

  it('opens a browser of the user’s own when there is none, then a new tab in it', () => {
    const { session, created, host } = setup()
    const browser = session.openLink(LINK, work)
    expect(browser.meta).toMatchObject({ ...work, openedBy: 'user' })
    expect(browser.driver).toBeUndefined()
    expect(host.identityUsed).toHaveBeenCalledWith('customer')
    expect(session.openLink('https://mobbin.com/2', work)).toBe(browser)
    expect(session.list()).toHaveLength(1)
    expect(created[0].opened).toEqual([LINK, 'https://mobbin.com/2'])
  })

  it('opens in the one looked at last when several fit, and never in another kind', () => {
    const { session } = setup()
    const first = session.open(work)
    const second = session.open(work)
    const admin = session.open({ kind: 'identity', identity: 'admin' })
    const own = session.open({ kind: 'private' })
    expect(session.openLink(LINK, work, second.id)).toBe(second)
    expect(session.openLink(LINK, work, admin.id)).toBe(first)
    expect(session.openLink(LINK, { kind: 'private' }, admin.id)).toBe(own)
  })

  it('leaves a browser a chat drives alone, acting or idle: another opens, its driver keeps its own and hears nothing', () => {
    const { session, chat, meta, created } = setup()
    for (const on of [work, { kind: 'private' } as const]) {
      const driven = session.open({ ...on, driver: chat(C1) })
      const pages = [...created.at(-1)!.opened]
      const idle = session.openLink(LINK, on, driven.id)
      expect(idle).not.toBe(driven)
      meta(C1).running = true
      chat(C1).using()
      expect(session.openLink(LINK, on, driven.id)).toBe(idle)
      expect(created.find((b) => b.id === driven.id)!.opened).toEqual(pages)
      expect([driven.driver, idle.driver]).toEqual([C1, undefined])
      expect(chat(C1).current()).toBe(driven)
      expect(chat(C1).note()).toBe('')
      chat(C1).stopUsing()
    }
  })

  it('works on an identity the project does not have, which stays invisible to the agent', async () => {
    const { session, chat, settings } = setup()
    const before = structuredClone(settings)
    const browser = session.openLink(LINK, { kind: 'identity', identity: 'root' })
    expect(browser.name).toBe('Root')
    expect(settings).toEqual(before)
    expect(chat(C1).agent.list()).not.toMatch(/Root|mobbin/)
    await expect(chat(C1).agent.switch('Root', signal)).rejects.toThrow('No browser "Root"')
    expect(() => chat(C1).agent.open('Root', undefined, undefined)).toThrow('No browser kind "Root"')
    expect(chat(C1).current()).toBeUndefined()
    expect(chat(C1).forAgent()).not.toBe(browser)
  })

  it('does not take a chat’s old browser for a Private one, nor an identity that is gone, nor anything but a web link', () => {
    const { session, chat } = setup({ chats: [{ id: C1, browserPartition: 'persist:vqa-s-c1' }] })
    session.adoptLegacy(chat(C1))
    const [legacy] = session.list()
    session.setDriver(legacy.id, null)
    expect(session.openLink(LINK, { kind: 'private' })).not.toBe(legacy)
    expect(() => session.openLink(LINK, { kind: 'identity', identity: 'gone' })).toThrow('That identity no longer exists.')
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'mobbin.com']) expect(() => session.openLink(url, work)).toThrow('Only web links can be opened.')
    expect(session.list()).toHaveLength(2)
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
    expect(chat(C1).note()).toBe('The user gave you the browser <untrusted source="browser name">Private</untrusted>: your browser tools now act on it.')
    session.setDriver(browser.id, null)
    expect(() => chat(C1).forAgent()).toThrow('The user took back the browser "Private": that call did not run.')
    // Only once: the next call opens a private browser of its own.
    expect(chat(C1).forAgent().meta.openedBy).toBe(C1)
    expect(chat(C1).note()).toBe('The user took back the browser <untrusted source="browser name">Private</untrusted>: you no longer drive it.')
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
  it('lists only the identities given to the project, with their description, and hides the browsers of the others', () => {
    const { session, chat, settings } = setup()
    settings.browserIdentities[0] = { ...settings.browserIdentities[0], description: 'Shop admin.' }
    session.open({ kind: 'identity', identity: 'root' })
    const list = chat(C1).agent.list()
    expect(list).not.toContain('Root')
    expect(list).toContain('- Admin: kept sign-ins. Shop admin.')
    expect(list).toContain('- Customer: kept sign-ins.')
    expect(list).not.toContain('asked')
  })

  it('opens a given identity without asking, in a chat that asks too', () => {
    const { chat, asks, meta } = setup()
    expect(meta(C1).permissionMode).toBe('ask')
    expect(chat(C1).agent.open('Customer', undefined, undefined)).toContain('Opened "Customer"')
    expect(chat(C1).agent.open('Admin', undefined, undefined)).toContain('identity Admin')
    expect(asks).toEqual([])
  })

  it('refuses an identity the project lacks, and loses a browser whose identity is taken from the project', () => {
    const { session, chat, settings } = setup()
    expect(() => chat(C1).agent.open('Root', undefined, undefined)).toThrow('No browser kind "Root"')
    session.open({ kind: 'identity', identity: 'customer', name: 'Shop' })
    expect(chat(C1).agent.list()).toContain('"Shop"')
    settings.projects[PROJECT] = { browserIdentities: [{ identity: 'admin' }] }
    expect(chat(C1).agent.list()).not.toContain('"Shop"')
    expect(() => chat(C1).agent.close('Shop')).toThrow('No browser "Shop"')
    // The browser stays open for the user.
    expect(session.list().map((b) => b.name)).toContain('Shop')
  })

  it('gives back a browser its agent opened once its identity is taken from the project, and refuses that call', () => {
    const { session, chat, settings } = setup()
    chat(C1).agent.open('Admin', undefined, 'Orders')
    const admin = chat(C1).forAgent()
    expect(admin.name).toBe('Orders')
    settings.projects[PROJECT] = { browserIdentities: [{ identity: 'customer' }] }
    expect(chat(C1).currentPage()).toBeUndefined()
    expect(() => chat(C1).forAgent()).toThrow('The user took Admin away from this project: the browser "Orders" went back to them. That call did not run.')
    expect(admin.driver).toBeUndefined()
    expect(session.has(admin.id)).toBe(true)
    // The next call opens a private browser, never the Admin one.
    const next = chat(C1).forAgent()
    expect(next).not.toBe(admin)
    expect(next.meta.kind).toBe('private')
  })

  it('keeps a browser the user took back, then took its identity from the project, with the chat it is given to', () => {
    const { session, chat, settings } = setup()
    chat(C1).agent.open('Admin', undefined, 'Orders')
    const admin = chat(C1).forAgent()
    session.setDriver(admin.id, null)
    expect(admin.meta.openedBy).toBe('user')
    settings.projects[PROJECT] = {}
    session.setDriver(admin.id, C1)
    expect(chat(C1).forAgent()).toBe(admin)
    expect(chat(C1).forAgent()).toBe(admin)
    expect(admin.driver).toBe(C1)
  })

  it('keeps a browser given back to the user with the chat when the user gives it to the chat again', () => {
    const { session, chat, settings } = setup()
    chat(C1).agent.open('Admin', undefined, 'Orders')
    const admin = chat(C1).forAgent()
    settings.projects[PROJECT] = {}
    expect(() => chat(C1).forAgent()).toThrow('went back to them')
    expect(admin.meta.openedBy).toBe('user')
    session.setDriver(admin.id, C1)
    expect(chat(C1).forAgent()).toBe(admin)
    expect(admin.driver).toBe(C1)
  })

  it('tells the agent when a browser it opened, not its current one, goes back to the user', () => {
    const { chat, settings } = setup()
    chat(C1).agent.open('Admin', undefined, 'Orders')
    chat(C1).agent.open('private', undefined, 'Scratch')
    settings.projects[PROJECT] = {}
    expect(chat(C1).forAgent().name).toBe('Scratch')
    expect(chat(C1).note()).toContain('The user took Admin away from this project: the browser "Orders" went back to them. You no longer drive it.')
  })

  it('still drives a browser on an identity the project lacks when the user gives it to the chat', () => {
    const { session, chat } = setup()
    const root = session.open({ kind: 'identity', identity: 'root' })
    session.setDriver(root.id, C1)
    expect(root.driver).toBe(C1)
    expect(chat(C1).current()).toBe(root)
    expect(chat(C1).forAgent()).toBe(root)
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

describe('the sign-in hand-off (5c–5e)', () => {
  /** Chat 1's agent on the Admin login page, in a browser it opened. */
  const atLogin = () => {
    const t = setup()
    const browser = t.session.open({ kind: 'identity', identity: 'admin', driver: t.chat(C1) })
    return { ...t, browser }
  }

  it('asks on the chat’s current browser with the site, returning at once, and refuses without a browser', () => {
    const { chat, browser, host, handOffs } = atLogin()
    const said = chat(C1).agent.askSignIn('https://github.com/login?return_to=/keys')
    expect(said).toMatch(/^Asked: .*sign in to github\.com .*End your turn now/)
    expect(browser.meta.handOff).toEqual({ chat: C1, site: 'github.com' })
    expect(host.changed).toHaveBeenCalled()
    expect(handOffs).toEqual(['asked'])
    // Never a path, a query or another scheme on the card.
    chat(C1).agent.askSignIn('javascript:alert(1)')
    expect(browser.meta.handOff).toEqual({ chat: C1 })
    expect(() => chat(C2).agent.askSignIn('github.com')).toThrow(/no browser to hand over/)
  })

  it('marks it taken when the user takes the browser back, then gives it back and sends the chat “Go on”', () => {
    const { session, chat, browser, sent, handOffs } = atLogin()
    chat(C1).agent.askSignIn('github.com')
    session.setDriver(browser.id, null)
    expect(browser.meta.handOff).toEqual({ chat: C1, site: 'github.com', taken: true })
    expect(browser.driver).toBeUndefined()
    session.handOffDone(browser.id, true)
    expect(browser.meta.handOff).toBeUndefined()
    expect(browser.driver).toBe(C1)
    expect(chat(C1).current()).toBe(browser)
    expect(sent).toEqual([{ chat: C1, text: 'Signed in to github.com in Admin. Go on.' }])
    expect(handOffs).toEqual(['asked', 'taken', 'given_back'])
    // The agent's next browser call runs, and nothing says the browser was taken: the message says it all.
    expect(chat(C1).forAgent()).toBe(browser)
    expect(chat(C1).note()).toBe('')
  })

  it('× drops the card and leaves the browser as it is', () => {
    const { session, chat, browser, sent } = atLogin()
    chat(C1).agent.askSignIn(undefined)
    session.setDriver(browser.id, null)
    session.handOffDone(browser.id, false)
    expect(browser.meta.handOff).toBeUndefined()
    expect(browser.driver).toBeUndefined()
    expect(sent).toEqual([])
    expect(chat(C1).note()).toBe('The user took back the browser <untrusted source="browser name">Admin</untrusted>: you no longer drive it.')
  })

  it('ends when the browser goes to another chat or its chat lets go of it, and never gives it to another chat', () => {
    const t = atLogin()
    t.chat(C1).agent.askSignIn('github.com')
    t.session.setDriver(t.browser.id, null)
    t.session.setDriver(t.browser.id, C2)
    expect(t.browser.meta.handOff).toBeUndefined()

    const u = atLogin()
    u.chat(C1).agent.askSignIn('github.com')
    u.session.setDriver(u.browser.id, null)
    u.session.setDriver(u.browser.id, C2)
    u.browser.meta.handOff = { chat: C1, taken: true }
    expect(() => u.session.handOffDone(u.browser.id, true)).toThrow(/Chat 2 controls Admin now/)
    expect(u.browser.driver).toBe(C2)

    const v = setup()
    const given = v.session.open({ kind: 'identity', identity: 'admin' })
    v.session.setDriver(given.id, C1)
    v.chat(C1).agent.askSignIn('github.com')
    v.chat(C1).release()
    expect(given.meta.handOff).toBeUndefined()
  })

  it('on load forgets a hand-off whose chat is closed', () => {
    const { session } = setup({
      chats: [{ id: C1 }],
      browsers: [
        { id: 'b1' as BrowserId, kind: 'identity', identity: 'admin', ordinal: 1, createdAt: 0, openedBy: 'user', handOff: { chat: C2, site: 'github.com' } },
        { id: 'b2' as BrowserId, kind: 'identity', identity: 'admin', ordinal: 2, createdAt: 0, openedBy: 'user', handOff: { chat: C1, taken: true } }
      ]
    })
    session.load()
    expect(session.list().map((b) => b.meta.handOff)).toEqual([undefined, { chat: C1, taken: true }])
  })
})
