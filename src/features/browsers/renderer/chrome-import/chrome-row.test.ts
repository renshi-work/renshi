import { describe, expect, it } from 'vitest'
import type { ChromeBrowsers, ChromeImportProgress, ChromeImportRecord } from '../../shared'
import { chromeRowWords, progressPercent, type ChromeRowWords } from './chrome-row'
import { agoWords, extensionsWords, importLabel, offersImport, onlyProfile, profileCounts, profileListed, profileUsed, visitWords } from './words'

const NOW = Date.UTC(2026, 11, 29, 15, 0)
const HOUR = 60 * 60_000
const DAY = 24 * HOUR

function record(over: Partial<ChromeImportRecord> = {}, missed: ChromeImportRecord['missed'] = {}): ChromeImportRecord {
  return {
    browser: 'chrome',
    profile: { dir: 'Default', name: 'Anouar', email: 'anouar@renshi.work' },
    at: NOW - 30_000,
    counts: { signIns: 139, bookmarks: 1284, pages: 18420, extensions: 6 },
    sites: [],
    missed,
    ...over
  }
}

const row = (over: Partial<Parameters<typeof chromeRowWords>[0]>) =>
  chromeRowWords({ identity: 'Anouar', listed: true, canImport: true, now: NOW, ...over }) as Extract<ChromeRowWords, { kind: 'from' }>

describe('the Chrome row', () => {
  it('before any import says what it does (1b), and shows nowhere without a browser (1f)', () => {
    expect(chromeRowWords({ identity: 'Work', listed: null, canImport: true, now: NOW })).toEqual({
      kind: 'none',
      text: 'Bring a Chrome profile’s sign-ins, bookmarks, history and extensions into Work.',
      actions: ['import']
    })
    expect(chromeRowWords({ identity: 'Work', listed: null, canImport: false, now: NOW })).toBeNull()
  })

  it('while it runs, the part underway and the progress, with Cancel (4)', () => {
    const progress: ChromeImportProgress = {
      identity: 'i1',
      browser: 'chrome',
      profile: { dir: 'Default', name: 'Anouar' },
      running: true,
      parts: { signIns: { state: 'running', done: 96, total: 142 }, bookmarks: { state: 'waiting', done: 0, total: 1284 } }
    }
    const words = row({ progress })
    expect(words.lead).toBe('Bringing over from')
    expect(words.rest).toBe('· sign-ins, 96 of 142 sites')
    expect(words.actions).toEqual(['cancel'])
    expect(words.progress).toBe(34)
  })

  it('a part not yet counted says only its name, never “0 of 0”', () => {
    const progress: ChromeImportProgress = {
      identity: 'i1',
      browser: 'chrome',
      profile: { dir: 'Default', name: 'Anouar' },
      running: true,
      parts: { signIns: { state: 'done', done: 3, total: 3 }, extensions: { state: 'running', done: 0, total: 0 } }
    }
    expect(row({ progress }).rest).toBe('· extensions…')
  })

  it('done, what came over and what couldn’t (5)', () => {
    const words = row({ record: record({}, { partitioned: ['web.bunq.com', 'calendly.com', 'app.netlify.com'], google: true }) })
    expect(words.lead).toBe('From')
    expect(words.rest).toBe('· brought over just now: 139 sign-ins, 1,284 bookmarks, 18,420 pages, 6 extensions.')
    expect(words.notes).toEqual([
      {
        tone: 'muted',
        text: '3 sites’ sign-ins couldn’t be set (web.bunq.com, calendly.com, app.netlify.com: Chrome keeps them apart). Google: sign in again in Renshi.'
      }
    ])
    expect(words.actions).toEqual(['again'])
  })

  it('a denied Keychain: no sign-ins, why, and Try again on them (4a)', () => {
    const words = row({ record: record({ counts: { signIns: 0, bookmarks: 1284, pages: 18420, extensions: 6 } }, { keychain: 'denied' }) })
    expect(words.rest).toBe('· brought over just now: 1,284 bookmarks, 18,420 pages, 6 extensions.')
    expect(words.notes[0]).toEqual({
      tone: 'warning',
      text: 'No sign-ins: macOS refused Renshi the key to Chrome’s sign-ins (you chose Deny). Try again to be asked once more.'
    })
    expect(words.actions).toEqual(['retry', 'again'])
    expect(words.retry).toBe('signIns')
  })

  it('Windows, done: where the sign-ins are (4b)', () => {
    const words = row({ record: record({ counts: { signIns: 0, bookmarks: 1284, pages: 18420, extensions: 6 } }, { windows: true }) })
    expect(words.rest).toBe(
      '· brought over just now: 1,284 bookmarks, 18,420 pages, 6 extensions. Sign-ins stay in Chrome on Windows: sign in to the sites in an Anouar browser.'
    )
  })

  it('an extension from a folder is named (4c)', () => {
    expect(row({ record: record({}, { extensionsNotFromStore: ['Loom'] }) }).notes).toEqual([
      { tone: 'muted', text: 'Loom wasn’t added: Chrome had it from a folder, not the Chrome Web Store.' }
    ])
  })

  it('sign-ins that couldn’t be read: how many, of which sites, and what to do (4c)', () => {
    const words = row({ record: record({}, { unreadable: { cookies: 12, hosts: ['web.bunq.com', 'calendly.com', 'app.netlify.com'] } }) })
    expect(words.notes).toEqual([
      { tone: 'muted', text: '12 sign-ins of 3 sites couldn’t be read (web.bunq.com, calendly.com, app.netlify.com): sign in to them in Renshi.' }
    ])
    expect(row({ record: record({}, { unreadable: { cookies: 1, hosts: ['linear.app'] } }) }).notes[0]?.text).toBe(
      '1 sign-in of 1 site couldn’t be read (linear.app): sign in to it in Renshi.'
    )
    expect(row({ record: record({}, { unreadable: { cookies: 7, hosts: ['a.com', 'b.com', 'c.com', 'd.com', 'e.com'] } }) }).notes[0]?.text).toBe(
      '7 sign-ins of 5 sites couldn’t be read (a.com, b.com, c.com and 2 more): sign in to them in Renshi.'
    )
    expect(row({ record: record({}, { unreadable: { cookies: 4, hosts: [] } }) }).notes[0]?.text).toBe('4 sign-ins couldn’t be read: sign in again in Renshi where a site asks.')
    expect(row({ record: record({}, { unreadable: { cookies: 0, hosts: [] } }) }).notes).toEqual([])
  })

  it('cancelled: what had come over, and what didn’t (4d)', () => {
    const words = row({ record: record({ counts: { signIns: 61, bookmarks: 1284, pages: 0, extensions: 0 } }, { cancelled: ['history', 'extensions'] }) })
    expect(words.rest).toBe('· stopped by you just now: 61 sign-ins and 1,284 bookmarks came over; the history and the extensions didn’t.')
  })

  it('a part that failed: its words, and Try again on it (4e)', () => {
    const message = 'The history couldn’t be read: Chrome’s History file is damaged. Chrome may still be rewriting it; try again later.'
    const words = row({ record: record({ counts: { signIns: 139, bookmarks: 1284, pages: 0, extensions: 6 } }, { errors: [{ part: 'history', message }] }) })
    expect(words.notes).toEqual([{ tone: 'destructive', text: message }])
    expect(words.retry).toBe('history')
    expect(words.actions).toEqual(['retry', 'again'])
  })

  it('three days later, and after a second import with the date before (6a, 6c)', () => {
    expect(row({ record: record({ at: NOW - 3 * DAY }) }).rest).toBe('· brought over 3 days ago: 139 sign-ins, 1,284 bookmarks, 18,420 pages, 6 extensions.')
    const again = row({ record: record({ counts: { signIns: 4, bookmarks: 37, pages: 812, extensions: 1 }, previousAt: Date.UTC(2026, 11, 25) }) })
    expect(again.rest).toBe('· brought over just now: 4 sign-ins, 37 bookmarks, 812 pages, 1 extension. Last before that: 25 December.')
  })

  it('the profile gone from the browser: what stays, and a fresh import instead (6d)', () => {
    const words = row({ record: record({ at: NOW - 3 * DAY }), listed: false })
    expect(words.notes.at(-1)).toEqual({ tone: 'muted', text: 'The profile isn’t in Chrome any more. What came over stays.' })
    expect(words.actions).toEqual(['import'])
    expect(row({ record: record(), listed: false, canImport: false }).actions).toEqual([])
  })

  it('from Brave, says so (decision 8)', () => {
    expect(row({ record: record({ browser: 'brave' }) }).lead).toBe('From Brave')
  })

  it('an import that ended before its record arrived reads its parts', () => {
    const progress: ChromeImportProgress = {
      identity: 'i1',
      browser: 'chrome',
      profile: { dir: 'Default', name: 'Anouar' },
      running: false,
      parts: { bookmarks: { state: 'done', done: 12, total: 12 }, history: { state: 'failed', done: 0, total: 50, error: 'History is locked.' } }
    }
    const words = row({ progress })
    expect(words.rest).toBe('· brought over just now: 12 bookmarks.')
    expect(words.retry).toBe('history')
  })

  it('counts each part asked for the same in the progress', () => {
    const base = { identity: 'i', browser: 'chrome', profile: { dir: 'D', name: 'A' }, running: true } as const
    expect(progressPercent({ ...base, parts: {} })).toBe(0)
    expect(progressPercent({ ...base, parts: { signIns: { state: 'denied', done: 0, total: 9 }, history: { state: 'running', done: 1, total: 4 } } })).toBe(63)
  })
})

describe('the words', () => {
  it('says when a profile was used, as Chrome does', () => {
    expect(profileUsed(undefined, NOW)).toBe('Never used')
    expect(profileUsed(NOW - HOUR, NOW)).toBe('Used today')
    expect(profileUsed(NOW - DAY, NOW)).toBe('Used yesterday')
    expect(profileUsed(Date.UTC(2026, 11, 28, 1), NOW)).toBe('Used yesterday')
    expect(profileUsed(NOW - 3 * DAY, NOW)).toBe('Used on Saturday')
    expect(profileUsed(NOW - 9 * DAY, NOW)).toBe('Used last week')
    expect(profileUsed(Date.UTC(2026, 9, 3), NOW)).toBe('Used in October')
    expect(profileUsed(Date.UTC(2025, 9, 3), NOW)).toBe('Used in October 2025')
  })

  it('says a visit and an import’s age', () => {
    expect(visitWords(NOW - HOUR, NOW)).toBe('Today')
    expect(visitWords(Date.UTC(2026, 11, 20), NOW)).toBe('Last week')
    expect(visitWords(Date.UTC(2026, 11, 2), NOW)).toBe('2 December')
    expect(agoWords(NOW - 12 * 60_000, NOW)).toBe('12 minutes ago')
    expect(agoWords(NOW - 40 * DAY, NOW)).toBe('on 19 November')
  })

  it('counts a profile’s contents; an empty one has nothing to bring over (2d)', () => {
    const counts = { sites: 142, bookmarks: 1284, pages: 18420, extensions: 6 }
    expect(profileCounts({ browser: 'chrome', dir: 'D', name: 'A', initial: 'A', counts })).toBe('142 sites signed in · 1,284 bookmarks · 6 extensions')
    expect(profileCounts({ browser: 'chrome', dir: 'D', name: 'A', initial: 'A', counts: { sites: 0, bookmarks: 0, pages: 0, extensions: 0 } })).toBe(
      'Nothing to bring over'
    )
  })

  it('names the extensions, and those that can’t come over', () => {
    const words = extensionsWords(
      [
        { id: 'o', name: '1Password', fromStore: true },
        { id: 'd', name: 'Dark Reader', fromStore: true },
        { id: 'l', name: 'Loom', fromStore: false }
      ],
      'chrome'
    )
    expect(words).toBe(
      '2, added from the Chrome Web Store: 1Password and Dark Reader. Their settings stay in Chrome. 1Password asks you to sign in again. Loom isn’t from the Chrome Web Store: it can’t come over.'
    )
  })

  it('labels the button, hides it with no browser, skips the profiles with one', () => {
    const profile = { browser: 'chrome' as const, dir: 'Default', name: 'A', initial: 'A', counts: { sites: 1, bookmarks: 0, pages: 0, extensions: 0 } }
    const one: ChromeBrowsers = { browsers: [{ browser: 'chrome', profiles: [profile] }] }
    const two: ChromeBrowsers = { browsers: [...one.browsers, { browser: 'brave', profiles: [{ ...profile, browser: 'brave' }] }] }
    expect(importLabel(one)).toBe('Import from Chrome…')
    expect(importLabel(two)).toBe('Import from a browser…')
    expect(importLabel(null)).toBe('Import from Chrome…')
    expect(offersImport({ browsers: [] })).toBe(false)
    expect(offersImport({ error: 'No access' })).toBe(true)
    expect(onlyProfile(one)).toBe(profile)
    expect(onlyProfile(two)).toBeNull()
    expect(profileListed(one, 'chrome', 'Default')).toBe(true)
    expect(profileListed(one, 'chrome', 'Profile 3')).toBe(false)
    expect(profileListed(null, 'chrome', 'Default')).toBeNull()
  })
})
