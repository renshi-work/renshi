import { chromiumBrowserName, type ChromeImportProgress, type ChromeImportRecord, type ChromiumBrowser, type ImportPart, type ImportPartState } from '../../shared'
import { agoWords, browserOf, counted, formatCount, formatDay, listWords } from './words'

/**
 * The identity page's Chrome row (1b, 4, 4a–4e, 5, 6a, 6c, 6d), as words: what it says and which buttons it has, from
 * the identity's last import (`BrowserIdentity.fromChrome`) and the import underway (`ChromeImportProgress`).
 */

export type ChromeRowAction = 'import' | 'cancel' | 'retry' | 'again'

export interface ChromeRowNote {
  tone: 'muted' | 'warning' | 'destructive'
  text: string
}

export type ChromeRowWords =
  /** Before any import (1b): what it does, and the button. */
  | { kind: 'none'; text: string; actions: ChromeRowAction[] }
  | {
      kind: 'from'
      browser: ChromiumBrowser
      profile: { dir: string; name: string }
      /** "Bringing over from" while it runs, else "From"; then the browser's name when it isn't Chrome, the profile. */
      lead: string
      /** After the profile's name: "· sign-ins, 96 of 142 sites", "· brought over just now: …". */
      rest: string
      /** While it runs: 0–100. */
      progress?: number
      notes: ChromeRowNote[]
      actions: ChromeRowAction[]
      /** Try again's part (4a: the sign-ins after a denied Keychain; 4e: the part that failed). */
      retry?: ImportPart
    }

export interface ChromeRowInput {
  identity: string
  record?: ChromeImportRecord
  progress?: ChromeImportProgress
  /** Whether the browsers still list the record's profile (6d when false); null while unknown. */
  listed: boolean | null
  /** Whether any browser can be imported from (the button shows). */
  canImport: boolean
  now?: number
}

const PARTS: ImportPart[] = ['signIns', 'bookmarks', 'history', 'extensions']
const PART_NAMES: Record<ImportPart, string> = { signIns: 'the sign-ins', bookmarks: 'the bookmarks', history: 'the history', extensions: 'the extensions' }

/** "sign-ins, 96 of 142 sites" for the part running (or about to); "sign-ins…" while it is not yet counted. */
function partWords(part: ImportPart, state: ImportPartState): string {
  if (!state.total) return `${PART_NAMES[part].replace(/^the /, '')}…`
  const of = `${formatCount(state.done)} of ${formatCount(state.total)}`
  switch (part) {
    case 'signIns':
      return `sign-ins, ${of} ${state.total === 1 ? 'site' : 'sites'}`
    case 'bookmarks':
      return `bookmarks, ${of}`
    case 'history':
      return `history, ${of} ${state.total === 1 ? 'page' : 'pages'}`
    case 'extensions':
      return `extensions, ${of}`
  }
}

/** How far the import is, 0–100: each part asked for counts the same; one that ended counts whole. */
export function progressPercent(progress: ChromeImportProgress): number {
  const parts = PARTS.flatMap((p) => (progress.parts[p] ? [progress.parts[p]] : []))
  if (!parts.length) return 0
  const sum = parts.reduce((n, s) => {
    if (s.state === 'waiting') return n
    if (s.state === 'running') return n + (s.total > 0 ? Math.min(1, s.done / s.total) : 0)
    return n + 1
  }, 0)
  return Math.round((sum / parts.length) * 100)
}

const lead = (word: string, browser: ChromiumBrowser) => (browser === 'chrome' ? word : `${word} ${chromiumBrowserName(browser)}`)

/** What came over, as the row lists it: "139 sign-ins, 1,284 bookmarks, 18,420 pages, 6 extensions". */
export function countsWords(counts: ChromeImportRecord['counts']): string {
  const parts = [
    counts.signIns ? counted(counts.signIns, 'sign-in') : '',
    counts.bookmarks ? counted(counts.bookmarks, 'bookmark') : '',
    counts.pages ? counted(counts.pages, 'page') : '',
    counts.extensions ? counted(counts.extensions, 'extension') : ''
  ].filter(Boolean)
  return parts.join(', ')
}

function runningWords(progress: ChromeImportProgress): ChromeRowWords {
  const part = PARTS.find((p) => progress.parts[p]?.state === 'running') ?? PARTS.find((p) => progress.parts[p]?.state === 'waiting')
  const notes: ChromeRowNote[] = []
  const name = chromiumBrowserName(progress.browser)
  if (progress.parts.signIns?.state === 'denied') notes.push(keychainNote(name))
  for (const p of PARTS) {
    const error = progress.parts[p]?.state === 'failed' ? progress.parts[p]?.error : undefined
    if (error) notes.push({ tone: 'destructive', text: error })
  }
  return {
    kind: 'from',
    browser: progress.browser,
    profile: progress.profile,
    lead: lead('Bringing over from', progress.browser),
    rest: part ? `· ${partWords(part, progress.parts[part]!)}` : '',
    progress: progressPercent(progress),
    notes,
    actions: ['cancel']
  }
}

const keychainNote = (browser: string): ChromeRowNote => ({
  tone: 'warning',
  text: `No sign-ins: macOS refused Renshi the key to ${browser}’s sign-ins (you chose Deny). Try again to be asked once more.`
})

/** An import that ended before its record reached settings: what its parts say. */
function recordOf(progress: ChromeImportProgress, now: number): ChromeImportRecord {
  const done = (p: ImportPart) => (progress.parts[p] ? progress.parts[p].done : 0)
  return {
    browser: progress.browser,
    profile: progress.profile,
    at: now,
    counts: { signIns: done('signIns'), bookmarks: done('bookmarks'), pages: done('history'), extensions: done('extensions') },
    sites: [],
    missed: {
      keychain: progress.parts.signIns?.state === 'denied' ? 'denied' : undefined,
      errors: PARTS.flatMap((p) => (progress.parts[p]?.state === 'failed' ? [{ part: p, message: progress.parts[p]?.error ?? 'It failed.' }] : [])),
      cancelled: PARTS.filter((p) => progress.parts[p]?.state === 'cancelled')
    }
  }
}

/** "12 sign-ins of 3 sites couldn’t be read (a.com, b.com, c.com): sign in to them in Renshi." Cookies not decrypted or refused. */
function unreadableWords(unreadable: ChromeImportRecord['missed']['unreadable']): string | null {
  if (!unreadable?.cookies) return null
  const { cookies, hosts } = unreadable
  const signIns = counted(cookies, 'sign-in')
  if (!hosts.length) return `${signIns} couldn’t be read: sign in again in Renshi where a site asks.`
  const named = hosts.length > 3 ? `${hosts.slice(0, 3).join(', ')} and ${formatCount(hosts.length - 3)} more` : hosts.join(', ')
  return `${signIns} of ${counted(hosts.length, 'site')} couldn’t be read (${named}): sign in to ${hosts.length === 1 ? 'it' : 'them'} in Renshi.`
}

function endedWords(input: ChromeRowInput, record: ChromeImportRecord, now: number): ChromeRowWords {
  const name = chromiumBrowserName(record.browser)
  const { missed } = record
  const ago = agoWords(record.at, now)
  const counts = countsWords(record.counts)
  let rest: string
  if (missed.cancelled?.length) {
    const came = counts ? `${listWords(counts.split(', '))} came over` : 'nothing came over'
    rest = `· stopped by you ${ago}: ${came}; ${listWords(missed.cancelled.map((p) => PART_NAMES[p]))} didn’t.`
  } else {
    rest = `· brought over ${ago}: ${counts || 'nothing new'}.`
    if (record.previousAt) rest += ` Last before that: ${formatDay(record.previousAt)}.`
    if (missed.windows) rest += ` Sign-ins stay in ${name} on Windows: sign in to the sites in ${browserOf(input.identity)}.`
  }

  const notes: ChromeRowNote[] = []
  let retry: ImportPart | undefined
  if (missed.keychain === 'denied') {
    notes.push(keychainNote(name))
    retry = 'signIns'
  }
  const kept: string[] = []
  const partitioned = missed.partitioned ?? []
  if (partitioned.length) {
    const hosts = partitioned.length > 3 ? `${partitioned.slice(0, 3).join(', ')} and ${formatCount(partitioned.length - 3)} more` : partitioned.join(', ')
    kept.push(`${partitioned.length === 1 ? '1 site’s' : `${formatCount(partitioned.length)} sites’`} sign-ins couldn’t be set (${hosts}: ${name} keeps them apart).`)
  }
  if (missed.google) kept.push('Google: sign in again in Renshi.')
  if (kept.length) notes.push({ tone: 'muted', text: kept.join(' ') })
  const unreadable = unreadableWords(missed.unreadable)
  if (unreadable) notes.push({ tone: 'muted', text: unreadable })
  const folder = missed.extensionsNotFromStore ?? []
  if (folder.length) {
    notes.push({
      tone: 'muted',
      text: `${listWords(folder)} ${folder.length === 1 ? 'wasn’t' : 'weren’t'} added: ${name} had ${folder.length === 1 ? 'it' : 'them'} from a folder, not the Chrome Web Store.`
    })
  }
  for (const error of missed.errors ?? []) {
    notes.push({ tone: 'destructive', text: error.message })
    retry ??= error.part
  }

  const gone = input.listed === false
  if (gone) notes.push({ tone: 'muted', text: `The profile isn’t in ${name} any more. What came over stays.` })
  const actions: ChromeRowAction[] = gone ? (input.canImport ? ['import'] : []) : [...(retry ? (['retry'] as const) : []), 'again']
  return {
    kind: 'from',
    browser: record.browser,
    profile: record.profile,
    lead: lead('From', record.browser),
    rest,
    notes,
    actions,
    ...(retry && !gone ? { retry } : {})
  }
}

/** The row's words, or null when it doesn't show (no browser to import from and nothing imported: 1f). */
export function chromeRowWords(input: ChromeRowInput): ChromeRowWords | null {
  const now = input.now ?? Date.now()
  if (input.progress?.running) return runningWords(input.progress)
  const record = input.record ?? (input.progress ? recordOf(input.progress, now) : undefined)
  if (record) return endedWords(input, record, now)
  if (!input.canImport) return null
  return { kind: 'none', text: `Bring a Chrome profile’s sign-ins, bookmarks, history and extensions into ${input.identity}.`, actions: ['import'] }
}
