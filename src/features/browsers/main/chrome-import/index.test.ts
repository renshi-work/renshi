import { describe, expect, it, vi } from 'vitest'
import type { ChromeImportProgress, ChromeImportRecord, ChromeImportRequest, ChromeProfileContents, InstalledBrowser } from '../../shared'
import { mergeBookmarks } from '../identities/bookmarks'
import { recordImport } from '../identities/extensions'
import { createIdentity } from '../identities/settings'
import type { BrowserSettings } from '../identities/types'
import { ChromeImports, folderWords, type ChromeImportHost, type ChromeImportSettingsAction } from './index'
import type { ChromeReader, CookieKey, ImportCookie, ImportExtension } from './types'

const KEY: CookieKey = { kind: 'key', v10: Buffer.alloc(16) }
const NOW = Date.UTC(2026, 11, 29)

const cookie = (host: string, name: string, domain?: string): ImportCookie => ({
  url: `https://${host}/`,
  name,
  value: 'v',
  ...(domain && { domain }),
  path: '/',
  secure: true,
  httpOnly: true,
  sameSite: 'lax'
})

const profile = { browser: 'chrome', dir: 'Default', name: 'Anouar', email: 'a@example.test', initial: 'A', counts: { sites: 2, bookmarks: 1, pages: 1, extensions: 1 } } as const
const installed: InstalledBrowser[] = [{ browser: 'chrome', profiles: [profile] }]

/** A reader on canned data; each call logged in order. */
function fakeReader(over: Partial<ChromeReader> = {}) {
  const calls: string[] = []
  const reader: ChromeReader = {
    browsers: async () => installed,
    contents: async () => ({ profile, sites: [], more: [], google: ['google.com'], bookmarks: 1, pages: 1, extensions: [] }) as ChromeProfileContents,
    cookieKey: async () => (calls.push('cookieKey'), KEY),
    cookies: async (_b, _d, hosts) => {
      calls.push(`cookies ${hosts.join(',')}`)
      return {
        cookies: [cookie('github.com', 'gh'), cookie('github.com', 'dom', '.github.com'), cookie('linear.app', 'li'), cookie('accounts.google.com', 'sid')],
        partitioned: ['embed.test'],
        undecryptable: {}
      }
    },
    bookmarks: async () => (calls.push('bookmarks'), [{ name: 'Deals', url: 'https://crm.test/deals', folders: ['Bookmarks bar', 'Work', 'Clients'] }]),
    visits: async (_b, _d, since) => (calls.push(`visits ${since}`), [{ url: 'https://crm.test/deals', title: 'Deals', at: NOW - 1000, typed: true }]),
    extensions: async () => (
      calls.push('extensions'),
      [
        { id: 'a'.repeat(32), name: 'Vault', version: '1', fromStore: true },
        { id: 'b'.repeat(32), name: 'Folder one', version: '1', fromStore: false }
      ] as ImportExtension[]
    ),
    ...over
  }
  return { reader, calls }
}

function harness(
  options: {
    reader?: Partial<ChromeReader>
    settings?: Partial<BrowserSettings>
    windows?: boolean
    install?: (token: string) => Promise<void>
    /** Before each cookie is set; throwing refuses it (as Electron does). */
    set?: (cookie: ImportCookie) => void
  } = {}
) {
  const { reader, calls } = fakeReader(options.reader)
  let settings: BrowserSettings = { browserIdentities: [], projects: {}, ...options.settings }
  const events: ChromeImportProgress[] = []
  const tracked: [string, unknown][] = []
  const cookies: { identity: string; name: string }[] = []
  const removed: string[] = []
  const visits: unknown[] = []
  const installs: string[] = []
  const apply = (action: ChromeImportSettingsAction): BrowserSettings => {
    const patch =
      action.type === 'identity.create'
        ? createIdentity(settings, action.name, action.project)
        : action.type === 'bookmark.import'
          ? mergeBookmarks(settings, action.identity, action.bookmarks)
          : recordImport(settings, action.id, action.record)
    settings = { ...settings, ...patch }
    return settings
  }
  const host: ChromeImportHost = {
    reader,
    settings: () => settings,
    apply,
    cookies: {
      set: async (identity, c) => {
        calls.push(`set ${c.name}`)
        options.set?.(c)
        cookies.push({ identity, name: c.name })
      },
      remove: async (_identity, h) => {
        calls.push(`remove ${h}`)
        removed.push(h)
      }
    },
    forget: async (identity) => {
      calls.push(`forget ${identity}`)
    },
    importVisits: async (_identity, list) => {
      visits.push(...list)
      return { visits: list.length, pages: list.length }
    },
    installer: () => ({
      prepare: async (_identity, from) => {
        calls.push(`prepare ${from.kind === 'store' ? from.link.slice(0, 1) : ''}`)
        return { token: `t-${from.kind === 'store' ? from.link : ''}`, consent: {} as never }
      },
      install: async (token, opts) => {
        await options.install?.(token)
        installs.push(`${token} ${JSON.stringify(opts)}`)
      },
      cancel: async () => {}
    }),
    progress: (p) => events.push(p),
    track: ((event: string, props?: unknown) => tracked.push([event, props])) as ChromeImportHost['track'],
    windows: !!options.windows,
    now: () => NOW
  }
  const imports = new ChromeImports(host)
  /** Resolves once the import into `identity` has ended. */
  const ended = (identity: string) => vi.waitFor(() => expect(imports.progress().find((p) => p.identity === identity)?.running).toBe(false))
  const record = (identity: string) => settings.browserIdentities.find((i) => i.id === identity)?.fromChrome
  return { imports, calls, events, tracked, cookies, removed, visits, installs, record, ended, get settings() { return settings }, set: (s: BrowserSettings) => (settings = s) }
}

const request = (over: Partial<ChromeImportRequest> = {}): ChromeImportRequest => ({
  browser: 'chrome',
  profile: 'Default',
  into: { kind: 'new', name: 'Work' },
  sites: ['github.com', 'linear.app'],
  bookmarks: true,
  history: true,
  extensions: true,
  ...over
})

describe('Import from Chrome', () => {
  it('sends a part’s count before its first item, while the Keychain or a download waits', async () => {
    const h = harness()
    const { identity } = await h.imports.start(request())
    await h.ended(identity)
    const counted = (part: 'signIns' | 'extensions') => h.events.find((e) => e.parts[part]?.state === 'running' && e.parts[part]!.total > 0 && e.parts[part]!.done === 0)
    expect(counted('signIns')?.parts.signIns).toMatchObject({ done: 0, total: 2 })
    expect(counted('extensions')?.parts.extensions).toMatchObject({ done: 0, total: 1 })
  })

  it('makes the identity, runs the parts in order and records what came over', async () => {
    const h = harness()
    await h.imports.contents('chrome', 'Default')
    const { identity } = await h.imports.start(request({ into: { kind: 'new', name: 'Work', project: '/p' } }))
    await h.ended(identity)
    expect(h.settings.projects['/p']?.browserIdentities).toEqual([{ identity }])
    expect(h.calls).toEqual([
      'cookieKey',
      'cookies github.com,linear.app',
      'set gh',
      'set dom',
      'set li',
      'bookmarks',
      `visits ${NOW - 90 * 24 * 60 * 60 * 1000}`,
      'extensions',
      'prepare a'
    ])
    expect(h.installs).toEqual([`t-${'a'.repeat(32)} {"asked":false}`])
    expect(h.visits).toEqual([{ url: 'https://crm.test/deals', title: 'Deals', at: NOW - 1000, project: '', imported: 'chrome', typed: true }])
    const work = h.settings.browserIdentities.find((i) => i.id === identity)!
    expect(work.bookmarks).toEqual([{ id: expect.any(String), name: 'Deals', url: 'https://crm.test/deals', description: 'Work › Clients' }])
    expect(h.record(identity)).toEqual<ChromeImportRecord>({
      browser: 'chrome',
      profile: { dir: 'Default', name: 'Anouar', email: 'a@example.test' },
      at: NOW,
      counts: { signIns: 2, bookmarks: 1, pages: 1, extensions: 1 },
      sites: ['github.com', 'linear.app'],
      missed: { google: true, partitioned: ['embed.test'], extensionsNotFromStore: ['Folder one'] }
    })
    const last = h.events.at(-1)!
    expect(last).toMatchObject({ identity, running: false, profile: { dir: 'Default', name: 'Anouar' } })
    expect(Object.values(last.parts).map((p) => p.state)).toEqual(['done', 'done', 'done', 'done'])
    expect(last.parts.signIns).toMatchObject({ done: 2, total: 2 })
    // A part's state goes out as it changes: waiting, then each running and ending.
    expect(h.events[0].parts.signIns?.state).toBe('waiting')
    expect(h.events.some((e) => e.parts.history?.state === 'running')).toBe(true)
    expect(h.tracked.map(([e]) => e)).toEqual(['chrome_import_started', 'chrome_import_ended'])
    expect(h.tracked[0][1]).toEqual({ browser: 'chrome', into: 'new', again: false, sites: 2, bookmarks: true, history: true, extensions: true })
    expect(h.tracked[1][1]).toMatchObject({ outcome: 'missed', sign_ins: 2, partitioned: 1, google: true, not_from_store: 1, failed_parts: 0 })
    expect(JSON.stringify(h.tracked)).not.toMatch(/github|Anouar|example|Default|Vault/)
  })

  it('runs only the parts asked', async () => {
    const h = harness()
    const { identity } = await h.imports.start(request({ sites: [], bookmarks: false, extensions: false }))
    await h.ended(identity)
    expect(h.calls).toEqual([`visits ${NOW - 90 * 24 * 60 * 60 * 1000}`])
    expect(Object.keys(h.imports.progress()[0].parts)).toEqual(['history'])
    await expect(h.imports.start(request({ into: { kind: 'new', name: 'Other' }, sites: [], bookmarks: false, history: false, extensions: false }))).rejects.toThrow(
      'Pick something to bring over.'
    )
  })

  it('refuses a new identity named as one that exists, and an identity that is gone', async () => {
    const h = harness({ settings: { browserIdentities: [{ id: 'w', name: 'Work', createdAt: 0 }] } })
    await expect(h.imports.start(request({ into: { kind: 'new', name: ' work ' } }))).rejects.toThrow(
      'An identity named “Work” exists: pick it under An identity that exists.'
    )
    await expect(h.imports.start(request({ into: { kind: 'identity', id: 'gone' } }))).rejects.toThrow('That identity no longer exists.')
    expect(h.settings.browserIdentities).toHaveLength(1)
  })

  it('never reads or sets Google’s sign-ins, even asked by a crafted request', async () => {
    const h = harness()
    const { identity } = await h.imports.start(request({ sites: ['accounts.google.com', 'youtube.com', 'github.com'], bookmarks: false, history: false, extensions: false }))
    await h.ended(identity)
    expect(h.calls).toEqual(['cookieKey', 'cookies github.com', 'set gh', 'set dom'])
    expect(h.record(identity)?.missed.google).toBe(true)
  })

  it('says a denied Keychain, goes on with the rest, and asks again on Try again', async () => {
    let answer: CookieKey = { kind: 'denied' }
    const h = harness({ reader: { cookieKey: async () => answer } })
    const { identity } = await h.imports.start(request({ extensions: false }))
    await h.ended(identity)
    expect(h.imports.progress()[0].parts).toMatchObject({ signIns: { state: 'denied' }, bookmarks: { state: 'done' }, history: { state: 'done' } })
    expect(h.record(identity)).toMatchObject({ counts: { signIns: 0, bookmarks: 1, pages: 1 }, sites: [], missed: { keychain: 'denied' } })
    answer = KEY
    await h.imports.retry(identity, 'signIns')
    await h.ended(identity)
    expect(h.cookies.map((c) => c.name)).toEqual(['gh', 'dom', 'li'])
    const record = h.record(identity)!
    expect(record.missed.keychain).toBeUndefined()
    expect(record).toMatchObject({ counts: { signIns: 2, bookmarks: 1, pages: 1 }, sites: ['github.com', 'linear.app'] })
    // The retry belongs to the same import: no previous one.
    expect(record.previousAt).toBeUndefined()
    await expect(h.imports.retry(identity, 'signIns')).rejects.toThrow('There is nothing to try again.')
  })

  it('on Windows brings over everything but the sign-ins, and says why', async () => {
    const h = harness({ windows: true })
    const { identity } = await h.imports.start(request({ extensions: false }))
    await h.ended(identity)
    expect(h.calls).not.toContain('cookieKey')
    expect(h.imports.progress()[0].parts.signIns?.state).toBe('skipped')
    expect(h.record(identity)?.missed).toEqual({ windows: true })
  })

  it('lets a part fail on its own, in the reader’s words, and the rest go on', async () => {
    const h = harness({
      reader: {
        visits: async () => {
          throw new Error('Chrome’s history file couldn’t be read: Chrome may be updating it.')
        }
      }
    })
    const { identity } = await h.imports.start(request())
    await h.ended(identity)
    const parts = h.imports.progress()[0].parts
    expect(parts.history).toMatchObject({ state: 'failed', error: 'Chrome’s history file couldn’t be read: Chrome may be updating it.' })
    expect(parts.extensions?.state).toBe('done')
    expect(h.record(identity)?.missed.errors).toEqual([{ part: 'history', message: 'Chrome’s history file couldn’t be read: Chrome may be updating it.' }])
  })

  it('Bring over again: replaces the sign-ins of a site already here, adds only what is new, keeps the old sites', async () => {
    const previous: ChromeImportRecord = {
      browser: 'chrome',
      profile: { dir: 'Default', name: 'Anouar' },
      at: NOW - 1000,
      counts: { signIns: 2, bookmarks: 0, pages: 0, extensions: 0 },
      sites: ['github.com', 'old.test'],
      missed: {}
    }
    const read = vi.fn(async () => ({ profile, sites: [], more: [], google: [], bookmarks: 0, pages: 0, extensions: [] }) as ChromeProfileContents)
    const h = harness({
      reader: { contents: read },
      settings: {
        browserIdentities: [{ id: 'w', name: 'Work', createdAt: 0, fromChrome: previous, extensions: [{ id: 'a'.repeat(32) } as never] }]
      }
    })
    await h.imports.contents('chrome', 'Default', 'w')
    expect(read).toHaveBeenCalledWith('chrome', 'Default', { sites: ['github.com', 'old.test'], bookmarks: [], extensions: ['a'.repeat(32)], since: NOW - 1000 })
    await h.imports.start(request({ into: { kind: 'identity', id: 'w' } }))
    await h.ended('w')
    expect(h.removed).toEqual(['github.com'])
    expect(h.calls.indexOf('remove github.com')).toBeLessThan(h.calls.indexOf('set gh'))
    // The extension already on the identity isn't added again.
    expect(h.installs).toEqual([])
    expect(h.record('w')).toMatchObject({ previousAt: NOW - 1000, sites: ['github.com', 'old.test', 'linear.app'], counts: { extensions: 0 } })
    expect(h.tracked[0][1]).toMatchObject({ into: 'identity', again: true })
  })

  it('Bring over again: each site’s cookies go just before its new ones come, so a cancel between two sites loses none', async () => {
    const previous: ChromeImportRecord = {
      browser: 'chrome',
      profile: { dir: 'Default', name: 'Anouar' },
      at: NOW - 1000,
      counts: { signIns: 2, bookmarks: 0, pages: 0, extensions: 0 },
      sites: ['github.com', 'linear.app'],
      missed: {}
    }
    const settings = { browserIdentities: [{ id: 'w', name: 'Work', createdAt: 0, fromChrome: previous }] }
    const all = harness({ settings })
    await all.imports.start(request({ into: { kind: 'identity', id: 'w' }, bookmarks: false, history: false, extensions: false }))
    await all.ended('w')
    expect(all.calls.slice(2)).toEqual(['remove github.com', 'set gh', 'set dom', 'remove linear.app', 'set li'])
    // Cancelled once github.com's came: linear.app's sign-ins are left as they were.
    const h = harness({ settings, set: (c) => void (c.name === 'dom' && h.imports.cancel('w')) })
    await h.imports.start(request({ into: { kind: 'identity', id: 'w' }, bookmarks: false, history: false, extensions: false }))
    await h.ended('w')
    expect(h.removed).toEqual(['github.com'])
    expect(h.calls).not.toContain('set li')
    expect(h.imports.progress()[0].parts.signIns?.state).toBe('cancelled')
    expect(h.record('w')).toMatchObject({ sites: ['github.com', 'linear.app'], missed: { cancelled: ['signIns'] } })
  })

  it('counts the cookies that couldn’t come over, not decrypted or refused, and names the sites none of whose came', async () => {
    const h = harness({
      reader: {
        cookies: async () => ({
          cookies: [cookie('github.com', 'gh'), cookie('github.com', 'dom', '.github.com'), cookie('linear.app', 'li')],
          partitioned: [],
          undecryptable: { '.github.com': 2, 'broken.test': 3, 'other.test': 4 }
        })
      },
      set: (c) => {
        if (c.name === 'li') throw new Error('refused')
      }
    })
    const { identity } = await h.imports.start(request({ sites: ['github.com', 'linear.app', 'broken.test'], bookmarks: false, history: false, extensions: false }))
    await h.ended(identity)
    // other.test wasn't asked: its cookies aren't this import's.
    expect(h.record(identity)).toMatchObject({ sites: ['github.com'], counts: { signIns: 1 }, missed: { unreadable: { cookies: 6, hosts: ['linear.app', 'broken.test'] } } })
    expect(h.tracked[1][1]).toMatchObject({ outcome: 'missed', unreadable: 6 })
  })

  it('sets no cookie once the identity is deleted, and clears what came', async () => {
    const h = harness({ set: () => h.set({ ...h.settings, browserIdentities: [] }) })
    const { identity } = await h.imports.start(request())
    await vi.waitFor(() => expect(h.events.at(-1)?.running).toBe(false))
    expect(h.calls.filter((c) => c.startsWith('set '))).toEqual(['set gh'])
    expect(h.calls.at(-1)).toBe(`forget ${identity}`)
    expect(h.calls).not.toContain('bookmarks')
    expect(h.imports.progress()).toEqual([])
  })

  it('takes one import per identity at a time; Cancel stops between items and keeps what came over', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const h = harness({ reader: { bookmarks: async () => (await gate, [{ name: 'A', url: 'https://a.test/', folders: [] }]) } })
    const { identity } = await h.imports.start(request())
    await vi.waitFor(() => expect(h.imports.progress()[0].parts.bookmarks?.state).toBe('running'))
    await expect(h.imports.start(request({ into: { kind: 'identity', id: identity } }))).rejects.toThrow('An import into Work is underway')
    await h.imports.cancel(identity)
    release()
    await h.ended(identity)
    const parts = h.imports.progress()[0].parts
    expect(parts).toMatchObject({ signIns: { state: 'done' }, bookmarks: { state: 'cancelled' }, history: { state: 'cancelled' }, extensions: { state: 'cancelled' } })
    expect(h.calls).not.toContain('extensions')
    expect(h.record(identity)).toMatchObject({ counts: { signIns: 2, bookmarks: 0 }, missed: { cancelled: ['bookmarks', 'history', 'extensions'] } })
    expect(h.tracked[1][1]).toMatchObject({ outcome: 'cancelled' })
    // A cancelled part can be tried again.
    await h.imports.retry(identity, 'history')
    await h.ended(identity)
    expect(h.record(identity)?.missed.cancelled).toEqual(['bookmarks', 'extensions'])
  })

  it('stops when the identity is deleted midway, recording nothing', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const h = harness({ reader: { bookmarks: async () => (await gate, []) } })
    const { identity } = await h.imports.start(request())
    await vi.waitFor(() => expect(h.imports.progress()[0].parts.bookmarks?.state).toBe('running'))
    h.set({ ...h.settings, browserIdentities: [] })
    release()
    await vi.waitFor(() => expect(h.events.at(-1)?.running).toBe(false))
    expect(h.calls).not.toContain('extensions')
    // What the parts wrote before (cookies, history) goes again with the partition and the history.
    expect(h.calls.at(-1)).toBe(`forget ${identity}`)
    expect(h.imports.progress()).toEqual([])
    await expect(h.imports.retry(identity, 'history')).rejects.toThrow('This import ended before Renshi was last opened')
  })

  it('counts an extension that couldn’t be added as the part failing, after trying the others', async () => {
    const h = harness({
      reader: {
        extensions: async () => [
          { id: 'c'.repeat(32), name: 'Broken', version: '1', fromStore: true },
          { id: 'a'.repeat(32), name: 'Vault', version: '1', fromStore: true }
        ]
      },
      install: async (token) => {
        if (token.includes('c')) throw new Error('network')
      }
    })
    const { identity } = await h.imports.start(request({ sites: [], bookmarks: false, history: false }))
    await h.ended(identity)
    expect(h.imports.progress()[0].parts.extensions).toMatchObject({ state: 'failed', done: 2, total: 2, error: expect.stringContaining('Broken couldn’t be added') })
    expect(h.record(identity)?.counts.extensions).toBe(1)
  })

  it('answers the profiles step with the reader’s error in its words', async () => {
    const h = harness({
      reader: {
        browsers: async () => {
          throw new Error('Chrome’s folder can’t be read.')
        }
      }
    })
    expect(await h.imports.browsers()).toEqual({ error: 'Chrome’s folder can’t be read.' })
  })

  it('words a bookmark’s folders without Chrome’s top folder', () => {
    expect(folderWords(['Bookmarks bar', 'Work', 'Clients'])).toBe('Work › Clients')
    expect(folderWords(['Other bookmarks'])).toBeUndefined()
    expect(folderWords(['Work'])).toBe('Work')
  })
})
