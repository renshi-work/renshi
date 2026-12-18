import { format, isSameDay, isSameYear } from 'date-fns'
import { signatureFields, signaturesOf } from './signature'
import { FIRST_ACCOUNT, mailboxLabel, personName, UNDO_SEND_SECONDS, type AccountId, type AccountView, type Action, type Box, type MailboxPrefs, type MessageView, type Person, type Place, type Prefs } from './types'

/**
 * How the pages write times, sizes and people. Pure (date-fns only), so the tests read it: every function takes `now`
 * where the answer depends on the day.
 */

/** A list row's time: today "14:44", this year "15 Dec", before "15 Dec 2025". */
export function listTime(at: number, now = Date.now()): string {
  const d = new Date(at)
  const today = new Date(now)
  if (isSameDay(d, today)) return format(d, 'HH:mm')
  return format(d, isSameYear(d, today) ? 'd MMM' : 'd MMM yyyy')
}

/** A message being sent, held for Undo: "Sending in 8 s" ("Sending to Rui Tavares in 8 s"), then "Sending…" once its time came. */
export function sendingText(sendAt: number, now = Date.now(), to?: string): string {
  const left = Math.ceil((sendAt - now) / 1000)
  const whom = to?.trim() ? ` to ${to.trim()}` : ''
  return left > 0 ? `Sending${whom} in ${left} s` : `Sending${whom}…`
}

/** How long a message whose `left` ms remain was held in all (its bar's whole): the least Undo send that holds it. */
export function heldFor(left: number): number {
  const seconds = UNDO_SEND_SECONDS.find((s) => s * 1000 >= left) ?? UNDO_SEND_SECONDS[UNDO_SEND_SECONDS.length - 1]
  return seconds * 1000
}

/** A message's time in a conversation: today "11:08", this year "Tue 15 Dec, 14:08", before "15 Dec 2025, 14:08". */
export function messageTime(at: number, now = Date.now()): string {
  const d = new Date(at)
  const today = new Date(now)
  if (isSameDay(d, today)) return format(d, 'HH:mm')
  return format(d, isSameYear(d, today) ? 'EEE d MMM, HH:mm' : 'd MMM yyyy, HH:mm')
}

/** The details' Date: "Wednesday 16 December 2026, 14:44". */
export function fullDate(at: number): string {
  return format(new Date(at), 'EEEE d MMMM yyyy, HH:mm')
}

/** When the local copy was made: "14:02" today, else "15 Dec, 14:02". */
export function copyTime(at: number, now = Date.now()): string {
  const d = new Date(at)
  return isSameDay(d, new Date(now)) ? format(d, 'HH:mm') : format(d, 'd MMM, HH:mm')
}

/** "1.2 MB", "320 KB", "740 bytes". */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} bytes`
}

/** "1 message", "4 messages". */
export function messagesText(n: number): string {
  return n === 1 ? '1 message' : `${n} messages`
}

const same = (a: Person, address?: string) => !!address && a.address.toLowerCase() === address.toLowerCase()

/** One person in a line: "you" for the mailbox's own address. */
function nameIn(p: Person, me?: string): string {
  return same(p, me) ? 'you' : personName(p)
}

/** The line under a message's sender: "to you, Tomás Echeverría, cc Priya Raman, Nadia Haddad". */
export function recipientsLine(m: Pick<MessageView, 'to' | 'cc' | 'bcc'>, me?: string): string {
  const to = m.to.map((p) => nameIn(p, me))
  const parts: string[] = []
  if (to.length) parts.push(`to ${to.join(', ')}`)
  if (m.cc.length) parts.push(`cc ${m.cc.map((p) => nameIn(p, me)).join(', ')}`)
  if (m.bcc.length) parts.push(`bcc ${m.bcc.map((p) => nameIn(p, me)).join(', ')}`)
  return parts.join(', ') || 'to no one'
}

/**
 * Whether Reply all says more than Reply: someone besides the one Reply answers (and besides the user) is on the
 * message. The user's own message answers whom it went to.
 */
export function replyAllUseful(m: Pick<MessageView, 'from' | 'to' | 'cc' | 'replyTo' | 'mine'>, me?: string): boolean {
  const everyone = [m.from, ...m.to, ...m.cc]
  const others = new Set(everyone.filter((p) => !same(p, me) && !(m.mine && p === m.from)).map((p) => p.address.toLowerCase()))
  if (m.mine) return others.size > 1
  const answered = (m.replyTo[0] ?? m.from).address.toLowerCase()
  others.delete(answered)
  others.delete(m.from.address.toLowerCase())
  return others.size > 0
}

// ---- several mailboxes: places, names, initials

/** A page's place from its path's parts (`app.tsx`): `/m/<account>/…` names a mailbox, else every one (v1: the first). */
export function placeFromParams(params: { account?: string; box?: string; folder?: string }): Place {
  const account = params.account !== undefined ? { account: params.account } : {}
  return params.folder != null ? { folder: params.folder, ...account } : { box: (params.box ?? 'inbox') as Box, ...account }
}

/** "a", "a and b", "a, b and c". */
export function andList(words: string[]): string {
  if (words.length <= 1) return words[0] ?? ''
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}

/** A mailbox's initial: its name's first letter ("Work": W), else its address's domain's ("sam@harbourline.example": H). */
export function mailboxInitial(address: string, mailboxName?: string): string {
  const name = mailboxName?.trim()
  const from = name || (address.split('@')[1] ?? address)
  return (from.match(/\p{L}|\p{N}/u)?.[0] ?? '?').toUpperCase()
}

/** What Renshi says of an installation's account (`useAccounts`), never a secret. */
export interface AccountInfo {
  id: AccountId
  label?: string
  values: Record<string, string>
  state: AccountView['state']
  line?: string
}

/**
 * The mailboxes as the pages show them, from Renshi's accounts alone: until (or where) server.ts's `accountsView`
 * answers. Each keeps its place's colour; the default is the first.
 */
export function accountViewsOf(infos: AccountInfo[], prefs?: Pick<Prefs, 'name' | 'signatures' | 'defaultSignature' | 'mailboxName' | 'accounts' | 'defaultAccount'>): AccountView[] {
  const fallback = prefs?.defaultAccount && infos.some((a) => a.id === prefs.defaultAccount) ? prefs.defaultAccount : infos[0]?.id
  return infos.map((a, i) => {
    const own: MailboxPrefs | undefined = a.id === FIRST_ACCOUNT ? prefs && { name: prefs.name, mailboxName: prefs.mailboxName } : prefs?.accounts?.[a.id]
    return {
      id: a.id,
      address: a.label ?? a.values.MAIL_ADDRESS ?? '',
      ...(own?.mailboxName?.trim() && { mailboxName: own.mailboxName.trim() }),
      name: own?.name ?? '',
      ...signatureFields(signaturesOf(prefs ?? {}, a.id)),
      state: a.state,
      ...(a.line !== undefined && { line: a.line }),
      ...(a.values.IMAP_SERVER && { imap: a.values.IMAP_SERVER }),
      ...(a.values.SMTP_SERVER && { smtp: a.values.SMTP_SERVER }),
      default: a.id === fallback,
      color: i % 8
    }
  })
}

/** What a mailbox's page changes through `setPrefs`: its names. Its signatures go through their own calls only. */
export type MailboxNames = Partial<Pick<MailboxPrefs, 'name' | 'mailboxName'>>

/**
 * What `setPrefs` takes to change one mailbox's names (the user's name, its name in Mail): the first mailbox's are the
 * top fields (v1's), the others' their entry in `accounts`, the rest of it kept. The entries never carry signatures
 * (`setPrefs` ignores them: only `saveSignature` and the calls beside it write those).
 */
export function mailboxPatch(prefs: Pick<Prefs, 'accounts'>, account: AccountId, change: MailboxNames): Partial<Prefs> {
  if (account === FIRST_ACCOUNT) return { ...change }
  const names = (own: MailboxPrefs | undefined): MailboxPrefs => ({ name: own?.name ?? '', ...(own?.mailboxName !== undefined && { mailboxName: own.mailboxName }) })
  const accounts = Object.fromEntries(Object.entries(prefs.accounts ?? {}).map(([id, own]) => [id, names(own)]))
  return { accounts: { ...accounts, [account]: { ...names(prefs.accounts?.[account]), ...change } } }
}

/**
 * Where a list looks, in words: the place's name ("Inbox", "Customers"), "All inboxes" for every mailbox's Inbox,
 * with the mailbox (`mailboxLabel`) when several are shown (`scope`: "Inbox · Work", "All mailboxes").
 */
export function scopeOf(place: Place, placeName: string, accounts: Pick<AccountView, 'id' | 'address' | 'mailboxName'>[]): string {
  if (accounts.length < 2) return placeName
  if (place.account === undefined) return 'box' in place && place.box === 'inbox' ? 'All mailboxes' : `${placeName} · All mailboxes`
  const shown = accounts.find((a) => a.id === place.account)
  return shown && mailboxLabel(shown) ? `${placeName} · ${mailboxLabel(shown)}` : placeName
}

/** What a run of `bulk` is doing, for its progress: "Archiving", "Moving to Customers". */
export function actionVerb(action: Action, folderName?: string): string {
  switch (action.kind) {
    case 'archive':
      return 'Archiving'
    case 'delete':
      return 'Moving to Trash'
    case 'deleteForGood':
      return 'Deleting for good'
    case 'spam':
      return 'Reporting spam'
    case 'notSpam':
    case 'inbox':
      return 'Moving to Inbox'
    case 'move':
      return `Moving to ${folderName ?? action.folder}`
    case 'label':
      return `Adding to ${folderName ?? action.folder}`
    case 'read':
      return action.read ? 'Marking as read' : 'Marking as unread'
    case 'star':
      return action.star ? 'Starring' : 'Removing stars'
  }
}

/** A count with its thousands: "2,480". */
export function countText(n: number): string {
  return n.toLocaleString('en-US')
}

/**
 * What a mailbox's state says under its address in Settings, and the one action that helps: any problem is trouble,
 * each in its words as the list's banner says it (a refused password: Sign in again; offline or a server's refusal:
 * Try again).
 */
export function mailboxState(a: Pick<AccountView, 'state' | 'line' | 'problem' | 'progress'>): { text: string; trouble?: 'password' | 'offline' | 'server'; action?: 'sign-in' | 'retry' } {
  if (a.state === 'refused') return { text: a.line ? `Password refused: ${a.line}` : 'Password refused', trouble: 'password', action: 'sign-in' }
  if (a.state === 'missing') return { text: 'Not signed in', trouble: 'password', action: 'sign-in' }
  if (a.problem?.kind === 'password') return { text: a.problem.text, trouble: 'password', action: 'sign-in' }
  if (a.problem?.kind === 'offline') return { text: 'Offline: the copy here stays until the server answers', trouble: 'offline', action: 'retry' }
  if (a.problem) return { text: `Could not sync: ${a.problem.text.replace(/\.$/, '')}`, trouble: 'server', action: 'retry' }
  if (a.progress !== undefined) return { text: `Syncing… ${Math.round(a.progress * 100)}%` }
  if (a.state === 'unchecked') return { text: 'Not checked yet' }
  return { text: 'Connected' }
}

// ---- a mailbox's page: its signatures

/** "Saved 14:46" today, else "Saved 15 Dec, 14:46". */
export function savedText(at: number, now = Date.now()): string {
  return `Saved ${copyTime(at, now)}`
}

/** A new signature's name: "Signature" for a mailbox's first, else "Signature 3", one no other has. */
export function newSignatureName(names: string[]): string {
  const taken = new Set(names.map((n) => n.trim().toLowerCase()))
  if (!names.length) return 'Signature'
  for (let n = names.length + 1; ; n++) if (!taken.has(`signature ${n}`)) return `Signature ${n}`
}

/** The line under a mailbox's Signatures, for its `count` of them. */
export function signaturesHelp(mailbox: string, count: number): string {
  return count > 1
    ? `The default is added to what you write from ${mailbox}: a new message, a reply and a forward. In a message you can switch to another, or to none.`
    : `Added to what you write from ${mailbox}: a new message, a reply and a forward.`
}

/** The title of the note listing what the cleaner took out of a signature. */
export function removedTitle(count: number, pasted = true): string {
  return `Mail removed ${count === 1 ? '1 thing' : `${count} things`} from the ${pasted ? 'pasted ' : ''}signature`
}

/** The note for a paste's web pictures that were not added (`RichTextPictures.onWebPictures`). */
export function webPicturesNote(failed: { name: string; error: string }[]): { title: string; description: string } {
  const one = failed.length === 1
  const why = failed.map((f) => `${f.error.trim().replace(/[.\s]+$/, '')} for ${f.name}.`).join(' ')
  return {
    title: one ? 'The picture was not added' : `${failed.length} pictures were not added`,
    description: `${why} Messages go without ${one ? 'it until it is' : 'them until they are'} added.`
  }
}

/** Tags a signature's HTML is laid out by: each on its own line in the HTML tab, what is inside them indented. */
const SOURCE_BLOCKS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'colgroup', 'col', 'div', 'p', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'center'])
const SOURCE_VOID = new Set(['col', 'hr'])
/** A tag (its attributes' quoted values may hold `>`), a comment, or text. */
const SOURCE_TOKEN = /<!--[\s\S]*?-->|<\/?([a-zA-Z][^\s/>]*)(?:[^>"']|"[^"]*"|'[^']*')*>|[^<]+|</g

/**
 * A signature's HTML as the HTML tab shows it, when it is all on one line (as the editor and the cleaner write it):
 * each table, row, cell and block on its own line, indented by depth, a line ending after each `<br>`. Only whitespace
 * where a line starts or ends is changed, which the HTML does not show. HTML that already has lines comes back as it is.
 */
export function sourceOf(html: string): string {
  if (html.includes('\n')) return html
  const lines: string[] = []
  let depth = 0
  let inline = ''
  const flush = () => {
    const text = inline.trim()
    if (text) lines.push(`${'  '.repeat(depth)}${text}`)
    inline = ''
  }
  for (const m of html.matchAll(SOURCE_TOKEN)) {
    const token = m[0]
    const tag = m[1]?.toLowerCase()
    if (!tag || !SOURCE_BLOCKS.has(tag)) {
      inline += token
      if (tag === 'br' && !token.startsWith('</')) flush()
      continue
    }
    flush()
    if (token.startsWith('</')) {
      depth = Math.max(0, depth - 1)
      lines.push(`${'  '.repeat(depth)}${token}`)
    } else {
      lines.push(`${'  '.repeat(depth)}${token}`)
      if (!SOURCE_VOID.has(tag) && !token.endsWith('/>')) depth++
    }
  }
  flush()
  return lines.join('\n')
}

const SOURCE_IMG = /<img\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi
const SOURCE_SRC = /\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i

/** Each `<img>`'s address in an HTML text, in order, with where its value starts and ends (none: an empty one there). */
function pictureAddresses(html: string): { src: string; start: number; end: number }[] {
  const found: { src: string; start: number; end: number }[] = []
  for (const tag of html.matchAll(SOURCE_IMG)) {
    const src = SOURCE_SRC.exec(tag[0])
    if (!src) {
      found.push({ src: '', start: -1, end: -1 })
      continue
    }
    const value = src[1] ?? src[2] ?? src[3] ?? ''
    const start = tag.index + src.index + src[0].length - value.length - (src[3] === undefined ? 1 : 0)
    found.push({ src: value, start, end: start + value.length })
  }
  return found
}

/**
 * The HTML tab's text once a save made its `data:` pictures the mailbox's (`saveSignature`): each `data:` address
 * replaced by the saved one's `cid:` at the same place, the rest as typed, so the next save sends `cid:` and the caret
 * stays near. When the saved pictures do not line up with the typed ones (one dropped), the saved HTML (`sourceOf`).
 * Undefined when the text wrote no `data:` picture.
 */
export function withSavedPictures(source: string, saved: string): string | undefined {
  const typed = pictureAddresses(source)
  if (!typed.some((p) => /^\s*data:/i.test(p.src))) return undefined
  const kept = pictureAddresses(saved)
  if (kept.length !== typed.length) return sourceOf(saved)
  let text = source
  for (let i = typed.length - 1; i >= 0; i--) {
    const { src, start, end } = typed[i]
    if (!/^\s*data:/i.test(src)) continue
    if (!/^cid:/i.test(kept[i].src)) return sourceOf(saved)
    text = `${text.slice(0, start)}${kept[i].src}${text.slice(end)}`
  }
  return text
}

/** Where a caret at `at` in `before` goes once the text is `after`: kept before the change, as far from the end after it. */
export function movedCaret(before: string, after: string, at: number): number {
  let head = 0
  while (head < before.length && head < after.length && before[head] === after[head]) head++
  let tail = 0
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++
  if (at <= head) return at
  if (at >= before.length - tail) return after.length - (before.length - at)
  return after.length - tail
}
