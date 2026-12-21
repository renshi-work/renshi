import { db, mailConnection, notifications } from '@renshi/server'
import { createTransport } from 'nodemailer'
import PostalMime from 'postal-mime'
import { randomUUID } from 'node:crypto'
import { attachmentOf, bodyOf, messageSourceOf, readSource } from './body'
import { SMTP, accountIds, firstAccount, imap, isGmail, mailAccounts, myAddress, toward, withFolder } from './imap'
import { folderOf, messageRecord, people, person, pref, setPref, type MessageRecord } from './store'
import { defaultSignatureBlock } from './signature-store'
import { cleanSignature, migrateSignatures, splitSignatureBlock } from './signature'
import { syncFolder } from './sync'
import { cidOf, cidUrl, decodeEntities, escapeHtml, forwardSubject, mailHtml, ownDataPictures, pictureCids, pictureText, replySubject, textHtml } from './text'
import {
  DEFAULT_UNDO_SEND,
  FIRST_ACCOUNT,
  MAX_ATTACHMENTS_BYTES,
  MAX_PICTURE_BYTES,
  PICTURE_TYPES,
  UNDO_SEND_SECONDS,
  mailboxLabel,
  personLine,
  type AccountId,
  type Draft,
  type DraftAttachment,
  type DraftKind,
  type HeldSend,
  type MailboxPrefs,
  type Person,
  type Prefs
} from './types'

/**
 * Messages being written, each from one mailbox (`account`). Each change is kept here at once (`drafts`), and in that
 * mailbox's Drafts now and then and when it is closed (the agent's at once), replacing the copy before. Sending holds
 * it for Undo (`sendDraft`), then it goes over a connection Renshi signs in to that mailbox's server (`mailConnection`).
 */

export const DEFAULT_PREFS: Prefs = { name: '', images: 'ask', imagesFrom: [], undoSend: DEFAULT_UNDO_SEND }

/** Mail's prefs; v1's plain-text signatures made signatures on the first read (`migrateSignatures`), written back once. */
export function prefs(): Prefs {
  const stored: Prefs = { ...DEFAULT_PREFS, ...pref<Partial<Prefs>>('prefs', {}) }
  const next = migrateSignatures(stored)
  if (next !== stored) setPref('prefs', next)
  return next
}

/**
 * A mailbox's prefs (the user's name, its name in Mail): the first one's are `Prefs`' top fields. Its signatures:
 * `signature.ts` `signaturesOf`.
 */
export function accountPrefs(account: AccountId, all = prefs()): { name: string; mailboxName: string } {
  if (account === FIRST_ACCOUNT) return { name: all.name, mailboxName: all.mailboxName ?? '' }
  const own: MailboxPrefs | undefined = all.accounts?.[account]
  return { name: own?.name ?? '', mailboxName: own?.mailboxName ?? '' }
}

/** A mailbox as texts name it (`mailboxLabel`: its name in Mail, else its address); undefined when it has neither. */
export function mailboxLabelOf(account: AccountId, all = prefs()): string | undefined {
  const known = mailAccounts().find((a) => a.id === account)
  return mailboxLabel({ mailboxName: accountPrefs(account, all).mailboxName, address: known?.label || known?.values.MAIL_ADDRESS || '' }) || undefined
}

/** Where a new message goes from outside a mailbox's place: the Default mark, else the first mailbox. */
export function defaultAccount(): AccountId {
  const chosen = prefs().defaultAccount
  return chosen && accountIds().includes(chosen) ? chosen : firstAccount()
}

/** Why a mailbox cannot send now (its password refused, a key missing), else undefined. */
export function cannotSend(account: AccountId): string | undefined {
  const known = mailAccounts().find((a) => a.id === account)
  if (!known) return 'This mailbox is no longer in Mail.'
  const address = mailboxLabelOf(account) || 'This mailbox'
  if (known.state === 'refused') return `The password of ${address} was refused: change it in Settings, Mail.`
  if (known.state === 'missing') return `${address} is missing its password: add it in Settings, Mail.`
  return undefined
}

interface DraftRecord {
  id: string
  /** The mailbox whose Drafts keep its copy (`folder`, `uid`). */
  account: AccountId
  draft: string
  folder: string | null
  uid: number | null
  updatedAt: number
  revision: number
  by: 'user' | 'agent'
  previous: string | null
  sendAt: number | null
  sendError: string | null
}

const DRAFT_COLUMNS = 'id, account, draft, folder, uid, updated_at AS updatedAt, revision, by, previous, send_at AS sendAt, send_error AS sendError'

function draftRecord(id: string): DraftRecord | undefined {
  return db.query<DraftRecord>(`SELECT ${DRAFT_COLUMNS} FROM drafts WHERE id = ?`, [id])[0]
}

function fromRecord(r: DraftRecord): Draft {
  // A draft from before several mailboxes is the first one's; what is the row's is never the JSON's.
  const { sendAt: _a, sendError: _e, ...kept } = JSON.parse(r.draft) as Omit<Draft, 'id' | 'account'> & Partial<Pick<Draft, 'account'>>
  return {
    account: r.account,
    ...kept,
    id: r.id,
    savedAt: r.updatedAt,
    saved: r.uid != null,
    revision: r.revision,
    by: r.by,
    ...(r.previous != null && { previous: r.previous }),
    ...(r.sendAt != null && { sendAt: r.sendAt }),
    ...(r.sendError && { sendError: r.sendError })
  }
}

/** What a change of a draft being sent is told: it is locked until Undo, or until it went. */
export const HELD = 'This message is being sent: undo it first.'

/** Refuses a change of a draft being sent (held for Undo). */
function unlocked(r: { sendAt?: number | null } | undefined) {
  if (r?.sendAt != null) throw new Error(HELD)
}

/** Every message being written, the latest first: the bars at the bottom right, after a reload too. */
export function openDrafts(): Draft[] {
  return db.query<DraftRecord>(`SELECT ${DRAFT_COLUMNS} FROM drafts ORDER BY updated_at DESC`).map(fromRecord)
}

export function draftOf(id: string): Draft | undefined {
  const r = draftRecord(id)
  return r && fromRecord(r)
}

const me = async (account: AccountId) => (await myAddress(account))?.toLowerCase()
const notMe = (address: string | undefined) => (p: Person) => !address || p.address.toLowerCase() !== address

/** What a draft of each kind holds before anything is written: its recipients, subject and forwarded files. */
type KindFields = Pick<Draft, 'to' | 'cc' | 'subject' | 'attachments'>

async function fieldsOf(kind: DraftKind, message: MessageRecord | undefined, address: string | undefined): Promise<KindFields> {
  let to: Person[] = []
  let cc: Person[] = []
  let subject = ''
  const attachments: DraftAttachment[] = []
  if (message) {
    const from = person(message.from)
    const replyTo = people(message.replyTo)
    const mine = !!address && from.address.toLowerCase() === address
    if (kind === 'reply' || kind === 'replyAll') {
      to = mine ? people(message.to) : replyTo.length ? replyTo : [from]
      if (kind === 'replyAll') {
        const others = [...(mine ? [] : people(message.to)), ...people(message.cc)].filter(notMe(address))
        const known = new Set(to.map((p) => p.address.toLowerCase()))
        cc = others.filter((p) => !known.has(p.address.toLowerCase()) && (known.add(p.address.toLowerCase()), true))
      }
      subject = replySubject(message.subject)
    } else if (kind === 'forward') {
      subject = forwardSubject(message.subject)
      for (const a of (await bodyOf(message.id)).attachments) attachments.push({ id: `fwd:${message.id}:${a.ref}`, name: a.name, type: a.type, size: a.size })
    }
  }
  return { to, cc, subject, attachments }
}

/**
 * A new message, a reply, a reply to all or a forward of `about`, kept at once. Its mailbox: the answered message's,
 * else `account` (the place's), else the default.
 */
export function startDraft(kind: DraftKind, about?: number, account?: AccountId): Promise<Draft> {
  return newDraft(kind, about, account)
}

async function newDraft(kind: DraftKind, about?: number, account?: AccountId, agent?: string): Promise<Draft> {
  const message = about != null ? messageRecord(about) : undefined
  if (kind !== 'new' && !message) throw new Error('This message is no longer here.')
  const from = message?.account ?? (account && accountIds().includes(account) ? account : defaultAccount())
  const id = randomUUID()
  const fields = await fieldsOf(kind, message, await me(from))
  // The mailbox's default signature as one block at the text's end (its pictures copied into the draft's files), under
  // the agent's text, or under an empty line for the user's.
  const block = defaultSignatureBlock(id, from)
  const draft: Draft = {
    id,
    account: from,
    kind,
    ...(message && { thread: message.thread, about: message.id }),
    ...fields,
    bcc: [],
    html: block ? `${agent ?? '<p></p>'}${block}` : (agent ?? ''),
    quote: kind !== 'new'
  }
  if (agent === undefined) return saveDraft(draft)
  await saveDraft(draft)
  db.run("UPDATE drafts SET by = 'agent' WHERE id = ?", [draft.id])
  await keepOnServer(draft.id)
  return draftOf(draft.id)!
}

/**
 * The agent's reply in a conversation: to its last message the user can answer, the recipients from the thread (never
 * the agent's choice), the agent's text over the mailbox's default signature. Kept in the mailbox's Drafts at once.
 */
export async function agentReply(thread: string, html: string, { all = false } = {}): Promise<Draft> {
  const last = db.query<{ id: number }>(
    `SELECT m.id FROM messages m WHERE m.thread = ? AND m.draft = 0
       AND NOT EXISTS (SELECT 1 FROM folders f WHERE f.account = m.account AND f.path = m.folder AND f.role IN ('drafts', 'trash', 'spam'))
     ORDER BY m.date DESC, m.id DESC LIMIT 1`,
    [thread]
  )[0]
  if (!last) throw new Error(`Conversation ${thread} has no message to answer here.`)
  return newDraft(all ? 'replyAll' : 'reply', last.id, undefined, html)
}

/** What a reply, a reply to all and a forward of `about` hold: the writing's corner menu switches between them. */
export async function draftKinds(about: number): Promise<Record<Exclude<DraftKind, 'new'>, KindFields>> {
  const message = messageRecord(about)
  if (!message) throw new Error('This message is no longer here.')
  const address = await me(message.account)
  return {
    reply: await fieldsOf('reply', message, address),
    replyAll: await fieldsOf('replyAll', message, address),
    forward: await fieldsOf('forward', message, address)
  }
}

/**
 * Keeps a draft as the page has it; `server`: in the mailbox's Drafts too (now and then, and when it is closed). Its
 * `by` and `previous` are kept as given (the review's Keep sends no `previous`); its `revision` is the server's: every
 * save that changes it adds one, the user's too, so the agent's `update_draft` on the revision it read is refused.
 */
export async function saveDraft(draft: Draft, { server = false } = {}): Promise<Draft> {
  const { id, savedAt: _savedAt, saved: _saved, revision: _revision, by, previous, sendAt: _sendAt, sendError: _sendError, ...rest } = draft
  const before = draftOf(id)
  unlocked(before)
  const now = Date.now()
  // The files added are the database's (`addAttachment` may answer after the page sent this): the page's list keeps
  // their order and the forwarded ones. The text's pictures are no attachment.
  const files = db.query<DraftAttachment>('SELECT id, name, type, size FROM draft_files WHERE draft = ? AND cid IS NULL', [id])
  const kept = rest.attachments.filter((a) => a.id.startsWith('fwd:') || files.some((f) => f.id === a.id))
  const attachments = [...kept, ...files.filter((f) => !kept.some((a) => a.id === f.id))]
  const account = rest.account && accountIds().includes(rest.account) ? rest.account : (before?.account ?? defaultAccount())
  db.run(
    `INSERT INTO drafts (id, account, draft, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET draft = excluded.draft, updated_at = excluded.updated_at, revision = drafts.revision + (drafts.draft IS NOT excluded.draft)`,
    [id, account, JSON.stringify({ ...rest, account, attachments }), now]
  )
  db.run('UPDATE drafts SET by = ?, previous = ?, send_error = NULL WHERE id = ?', [by ?? before?.by ?? 'user', previous ?? null, id])
  if (server) await keepOnServer(id)
  return draftOf(id)!
}

/**
 * A change of a draft's text or subject, a new revision: by the agent (`update_draft`, kept with the text before, for
 * the review's diff and Revert) or the user (Revert). `revision`: the one the change was made on; another one since
 * (the user's edit, or the agent's) refuses it.
 */
export async function writeDraft(id: string, change: { html?: string; subject?: string }, { by, revision, server = by === 'agent' }: { by: 'user' | 'agent'; revision?: number; server?: boolean }): Promise<Draft> {
  const record = draftRecord(id)
  if (!record) throw new Error('This draft is no longer here: it was sent or discarded.')
  unlocked(record)
  if (revision !== undefined && revision !== record.revision) {
    const who = record.by === 'user' ? 'the user changed it' : 'it was changed'
    throw new Error(`This draft changed since revision ${revision} (${who}; it is at ${record.revision}): read it again with review_status, then make the change on that text.`)
  }
  const draft = fromRecord(record)
  const { id: _id, savedAt: _s, saved: _v, revision: _r, by: _b, previous: _p, sendAt: _a, sendError: _e, ...rest } = draft
  const next = { ...rest, ...(change.html !== undefined && { html: change.html }), ...(change.subject !== undefined && { subject: change.subject }) }
  db.run('UPDATE drafts SET draft = ?, updated_at = ?, revision = revision + 1, by = ?, previous = ?, send_error = NULL WHERE id = ?', [
    JSON.stringify(next),
    Date.now(),
    by,
    by === 'agent' ? draft.html : null,
    id
  ])
  if (server) await keepOnServer(id)
  return draftOf(id)!
}

/** Puts back the text before the agent's last change (the review's Revert). */
export async function revertDraft(id: string): Promise<Draft> {
  const draft = draftOf(id)
  if (!draft) throw new Error('This draft is no longer here: it was sent or discarded.')
  if (draft.previous === undefined) return draft
  return writeDraft(id, { html: draft.previous }, { by: 'user', server: true })
}

/** Each draft's saves to the server, one after the other: two at once would each leave a copy. */
const serverSaves = new Map<string, Promise<void>>()

/** The draft's copy in the mailbox's Drafts, replacing the one before. */
function keepOnServer(id: string): Promise<void> {
  const next = (serverSaves.get(id) ?? Promise.resolve()).catch(() => undefined).then(() => replaceOnServer(id))
  serverSaves.set(id, next)
  void next.finally(() => serverSaves.get(id) === next && serverSaves.delete(id)).catch(() => undefined)
  return next
}

/** The Message-ID every copy of a draft carries in Drafts: how its old copies are found without UIDPLUS. */
const draftMessageId = (id: string) => `<draft-${id}@mail.renshi>`

async function replaceOnServer(id: string) {
  const record = draftRecord(id)
  if (!record) return
  const draft = fromRecord(record)
  const account = draft.account
  const folder = folderOf(account, 'drafts')?.path
  if (!folder) return
  const messageId = draftMessageId(id)
  const raw = await compose(draft, { forDrafts: true, messageId })
  // The copies there before this one: the one saved last, and any a server without UIDPLUS left unnamed.
  const before = await withFolder(account, folder, (f) => f.search({ header: { 'message-id': messageId } }, { uid: true })).catch(() => [] as number[])
  const flow = await imap(account)
  const appended = await flow.append(folder, raw, ['\\Draft', '\\Seen'])
  let uid = appended ? (appended.uid ?? null) : null
  if (uid == null) {
    const now = await withFolder(account, folder, (f) => f.search({ header: { 'message-id': messageId } }, { uid: true })).catch(() => [] as number[])
    uid = (now || []).filter((u) => !(before || []).includes(u)).sort((a, b) => b - a)[0] ?? null
  }
  const old = new Set<number>((before || []).filter((u) => u !== uid))
  const same = record.account === account && record.folder === folder
  if (record.uid != null && same && record.uid !== uid) old.add(record.uid)
  if (old.size) await withFolder(account, folder, (f) => f.messageDelete([...old].join(','), { uid: true })).catch(() => undefined)
  if (record.uid != null && record.folder && !same) {
    // Written elsewhere, or its From changed to another mailbox: the copy there goes.
    await withFolder(record.account, record.folder, (f) => f.messageDelete(String(record.uid), { uid: true })).catch(() => undefined)
    await syncFolder(record.account, record.folder).catch(() => undefined)
  }
  db.run('UPDATE drafts SET account = ?, folder = ?, uid = ? WHERE id = ?', [account, folder, uid, id])
  await syncFolder(account, folder).catch(() => undefined)
}

/** Discards a draft, here and in the mailbox's Drafts (not one being sent: Undo first). */
export async function discardDraft(id: string): Promise<void> {
  unlocked(draftRecord(id))
  return dropDraft(id)
}

async function dropDraft(id: string): Promise<void> {
  // A save still going would put a copy back after this.
  await serverSaves.get(id)?.catch(() => undefined)
  await dropCopies(forgetDraft(id))
}

/** Takes a draft and its files out of the database (at once): what it was, for its copies in Drafts (`dropCopies`). */
function forgetDraft(id: string): DraftRecord | undefined {
  const record = draftRecord(id)
  db.run('DELETE FROM drafts WHERE id = ?', [id])
  db.run('DELETE FROM draft_files WHERE draft = ?', [id])
  return record
}

/** A forgotten draft's copies in its mailbox's Drafts, deleted once any save still going ended. */
async function dropCopies(record: DraftRecord | undefined): Promise<void> {
  if (!record) return
  await serverSaves.get(record.id)?.catch(() => undefined)
  const id = record.id
  const account = record.account
  if (record.uid != null && record.folder) {
    await withFolder(account, record.folder, (f) => f.messageDelete(String(record.uid), { uid: true }))
  }
  // Copies a server without UIDPLUS left unnamed.
  const drafts = folderOf(account, 'drafts')?.path
  if (drafts) {
    const left = await withFolder(account, drafts, (f) => f.search({ header: { 'message-id': draftMessageId(id) } }, { uid: true })).catch(() => false as const)
    if (left && left.length) await withFolder(account, drafts, (f) => f.messageDelete(left.join(','), { uid: true })).catch(() => undefined)
  }
  const touched = record.folder ?? drafts
  if (touched) await syncFolder(account, touched).catch(() => undefined)
}

/** A draft written elsewhere (in the mailbox's Drafts), opened to go on with it. */
export async function draftFromMessage(messageId: number): Promise<Draft> {
  const kept = db.query<{ id: string }>(
    'SELECT drafts.id FROM drafts JOIN messages ON messages.account = drafts.account AND messages.folder = drafts.folder AND messages.uid = drafts.uid WHERE messages.id = ?',
    [messageId]
  )[0]
  if (kept) return draftOf(kept.id)!
  const found = messageRecord(messageId)
  if (!found) throw new Error('This draft is no longer here.')
  const source = await messageSourceOf(messageId)
  // Its row may have followed it to another folder: the draft names where it is now.
  const message = messageRecord(messageId) ?? found
  const body = await readSource(source)
  // Its own text, its pictures still `cid:` (`readSource` shows them as `data:`), and its files.
  const email = body.unreadable ? undefined : await PostalMime.parse(source, { attachmentEncoding: 'base64' })
  const html = email?.html ?? body.html ?? textHtml(body.text ?? '')
  const parent = message.inReplyTo ? db.query<{ id: number }>('SELECT id FROM messages WHERE account = ? AND message_id = ? LIMIT 1', [message.account, message.inReplyTo])[0] : undefined
  const draft: Draft = {
    id: randomUUID(),
    account: message.account,
    kind: parent ? 'reply' : 'new',
    thread: message.thread,
    ...(parent && { about: parent.id }),
    to: people(message.to),
    cc: people(message.cc),
    bcc: people(message.bcc),
    subject: message.subject,
    html,
    quote: false,
    attachments: []
  }
  // Its files come along, kept here (the copy in Drafts is replaced at the next save); the pictures its text shows as
  // pictures again, with their Content-IDs, so the text stays as it was.
  const shown = new Set(pictureCids(html))
  email?.attachments.forEach((a, index) => {
    const data = typeof a.content === 'string' ? Buffer.from(a.content, 'base64') : Buffer.from(a.content as Uint8Array)
    const type = a.mimeType || 'application/octet-stream'
    const cid = a.contentId?.trim().replace(/^<|>$/g, '')
    const picture = cid && shown.has(cid) && PICTURE_TYPES.includes(type) ? cid : null
    const name = a.filename || `${picture ? 'picture' : 'attachment'}-${index + 1}`
    db.run('INSERT INTO draft_files (id, draft, name, type, size, data, cid, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [randomUUID(), draft.id, name, type, data.length, data, picture, Date.now()])
  })
  // Pictures written into its text (`data:`, as some mail programs do) are made its own, so they show and go.
  draft.html = ownPictures(draft.id, html)
  await saveDraft(draft)
  db.run('UPDATE drafts SET account = ?, folder = ?, uid = ? WHERE id = ?', [message.account, message.folder, message.uid, draft.id])
  return draftOf(draft.id)!
}

/** What a draft's files and pictures may weigh in all, and what is said past it. */
const TOO_LARGE = 'Attachments and pictures go up to 25 MB in all.'

/**
 * How long a picture just added counts toward the size limit before the saved text shows it (the page saves a second
 * after a change): after that, only the pictures the text shows count.
 */
const PICTURE_GRACE_MS = 5 * 60_000

/**
 * What a draft weighs now: its files, the forwarded ones, and the pictures its saved text shows or that were just
 * added. A picture taken out of the text stays (Undo in the editor brings it back) until the draft goes or is
 * discarded, but no longer counts.
 */
function draftBytes(draft: Draft): number {
  const forwarded = draft.attachments.filter((a) => a.id.startsWith('fwd:')).reduce((sum, a) => sum + a.size, 0)
  const shown = new Set(pictureCids(draft.html))
  const recent = Date.now() - PICTURE_GRACE_MS
  const files = db.query<{ size: number; cid: string | null; addedAt: number | null }>('SELECT size, cid, added_at AS addedAt FROM draft_files WHERE draft = ?', [draft.id])
  return forwarded + files.filter((f) => f.cid == null || shown.has(f.cid) || (f.addedAt ?? 0) > recent).reduce((sum, f) => sum + f.size, 0)
}

/** Adds a file to a draft (its bytes as base64: they cross as JSON). */
export function addAttachment(draftId: string, name: string, type: string, base64: string): DraftAttachment {
  const draft = draftOf(draftId)
  if (!draft) throw new Error('This draft is no longer here.')
  unlocked(draft)
  const data = Buffer.from(base64, 'base64')
  if (draftBytes(draft) + data.length > MAX_ATTACHMENTS_BYTES) throw new Error(TOO_LARGE)
  const attachment = { id: randomUUID(), name: name || 'attachment', type: type || 'application/octet-stream', size: data.length }
  db.run('INSERT INTO draft_files (id, draft, name, type, size, data, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [attachment.id, draftId, attachment.name, attachment.type, attachment.size, data, Date.now()])
  const { id, savedAt: _s, saved: _v, sendError: _e, ...rest } = draft
  db.run('UPDATE drafts SET draft = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ ...rest, attachments: [...draft.attachments, attachment] }), Date.now(), id])
  return attachment
}

/**
 * Keeps a picture the editor took (pasted, dropped or picked) in a draft's files, marked as the text's (`cid`), and
 * gives the address its text writes: `cid:<uuid>@renshi`, its Content-ID when it is sent. Refused in words for the
 * user: a kind mail programs do not all show, too large, or the draft being sent.
 */
export function addPicture(draftId: string, picture: { name: string; type: string; data: string }): { src: string } {
  const draft = draftOf(draftId)
  if (!draft) throw new Error('This draft is no longer here.')
  unlocked(draft)
  const type = picture.type.toLowerCase()
  if (!PICTURE_TYPES.includes(type)) throw new Error('A picture in a message is a PNG, JPEG, GIF or WebP: attach this file instead.')
  const data = Buffer.from(picture.data, 'base64')
  if (!data.length) throw new Error('This picture could not be read.')
  if (data.length > MAX_PICTURE_BYTES) throw new Error('A picture goes up to 10 MB.')
  if (draftBytes(draft) + data.length > MAX_ATTACHMENTS_BYTES) throw new Error(TOO_LARGE)
  return { src: keepPicture(draftId, picture.name, type, data) }
}

/** A picture kept in a draft's files as its text's (a new `cid`): the address its text writes. */
function keepPicture(draftId: string, name: string, type: string, data: Buffer): string {
  const cid = `${randomUUID()}@renshi`
  const named = name.trim() || `picture.${type.slice('image/'.length).replace('jpeg', 'jpg')}`
  db.run('INSERT INTO draft_files (id, draft, name, type, size, data, cid, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [randomUUID(), draftId, named, type, data.length, data, cid, Date.now()])
  return cidUrl(cid)
}

/**
 * A draft's text read in from elsewhere, its `data:` pictures made its own (`keepPicture`, as `addPicture` keeps them)
 * within the limits `addPicture` holds to: one past them is dropped, its alt left as text. Its text then shows `cid:`
 * only, as the editor writes it: what it shows is what goes (`mailHtml`).
 */
function ownPictures(draftId: string, html: string): string {
  let bytes = db.query<{ bytes: number | null }>('SELECT SUM(size) AS bytes FROM draft_files WHERE draft = ?', [draftId])[0]?.bytes ?? 0
  return ownDataPictures(html, (type, base64) => {
    const data = Buffer.from(base64, 'base64')
    if (!data.length || data.length > MAX_PICTURE_BYTES || bytes + data.length > MAX_ATTACHMENTS_BYTES) return undefined
    bytes += data.length
    return keepPicture(draftId, '', type, data)
  })
}

/**
 * A picture of a draft's text as the editor shows it: its `cid:` read from the draft's own files as a `data:` address;
 * '' for anything else (another draft's, a remote address: nothing loads from the web while writing).
 */
export function pictureOf(draftId: string, src: string): string {
  const cid = cidOf(src)
  if (!cid) return ''
  const row = db.query<{ type: string; data: Uint8Array }>('SELECT type, data FROM draft_files WHERE draft = ? AND cid = ?', [draftId, cid])[0]
  if (!row || !PICTURE_TYPES.includes(row.type)) return ''
  return `data:${row.type};base64,${Buffer.from(row.data).toString('base64')}`
}

/** The Content-IDs of a draft's own pictures: the only ones its text may show when sent (`mailHtml`). */
export function draftPictures(draftId: string): Set<string> {
  return new Set(db.query<{ cid: string }>('SELECT cid FROM draft_files WHERE draft = ? AND cid IS NOT NULL', [draftId]).map((r) => r.cid))
}

export function removeAttachment(draftId: string, attachmentId: string) {
  const draft = draftOf(draftId)
  if (!draft) return
  unlocked(draft)
  db.run('DELETE FROM draft_files WHERE id = ?', [attachmentId])
  const { id, savedAt: _s, saved: _v, sendError: _e, ...rest } = draft
  db.run('UPDATE drafts SET draft = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ ...rest, attachments: draft.attachments.filter((a) => a.id !== attachmentId) }), Date.now(), id])
}

/** What a draft's recipients must be before it goes. */
export function draftProblem(draft: Draft): string | undefined {
  const all = [...draft.to, ...draft.cc, ...draft.bcc]
  if (!all.length) return 'Add someone to send it to.'
  const bad = all.find((p) => !/^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+$/.test(p.address))
  if (bad) return `${bad.address} is not an email address.`
  return undefined
}

/** What the one who sends a draft saw of it: its revision, and (the agent's `send_draft`) its recipients and subject. */
export interface SeenDraft {
  revision: number
  /** Every recipient's address: To, Cc and Bcc. */
  to?: string[]
  subject?: string
}

/** Why a draft is not the one `seen` describes, else undefined. */
export function notAsSeen(draft: Draft, seen: SeenDraft): string | undefined {
  if ((draft.revision ?? 1) !== seen.revision) return `This draft changed since revision ${seen.revision} (it is at ${draft.revision ?? 1}): read it again.`
  if (seen.to) {
    const norm = (list: string[]) => [...new Set(list.map((a) => a.trim().toLowerCase()))].sort().join(',')
    const has = [...draft.to, ...draft.cc, ...draft.bcc].map((p) => p.address)
    if (norm(seen.to) !== norm(has)) return `This draft goes to ${has.join(', ') || 'nobody'}, not ${seen.to.join(', ') || 'nobody'}: read it again.`
  }
  if (seen.subject !== undefined && seen.subject !== draft.subject) return `This draft's subject is “${draft.subject}”, not “${seen.subject}”: read it again.`
  return undefined
}

/** How long a message sent is held for Undo: the user's choice in Settings, else 10 s. */
export function undoSeconds(all = prefs()): number {
  return UNDO_SEND_SECONDS.find((n) => n === all.undoSend) ?? DEFAULT_UNDO_SEND
}

/**
 * Sends a draft: held `undoSeconds()` for Undo (`undoSend`), locked meanwhile, then sent by this process's timer
 * (`sendDue`), whoever pressed Send. `seen`: what the sender was shown of it (the review's revision, the agent's restated
 * recipients and subject); a draft that differs is refused.
 */
export async function sendDraft(id: string, seen?: SeenDraft): Promise<HeldSend> {
  const record = draftRecord(id)
  if (!record) throw new Error('This draft is no longer here.')
  unlocked(record)
  const draft = fromRecord(record)
  const differs = seen && notAsSeen(draft, seen)
  if (differs) throw new Error(differs)
  const refused = cannotSend(draft.account)
  if (refused) throw new Error(refused)
  const problem = draftProblem(draft)
  if (problem) throw new Error(problem)
  const seconds = undoSeconds()
  const sendAt = Date.now() + seconds * 1000
  db.run('UPDATE drafts SET send_at = ?, send_error = NULL WHERE id = ?', [sendAt, id])
  schedule(id, sendAt)
  return { said: 'Sending', draft: id, sendAt, seconds, ...(draft.thread && { thread: draft.thread }) }
}

/** The timers of the drafts held, and those going now (Undo is too late for them). */
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const going = new Map<string, Promise<void>>()

function schedule(id: string, at: number) {
  clearTimeout(timers.get(id))
  const timer = setTimeout(
    () => {
      timers.delete(id)
      void goNow(id)
    },
    Math.max(0, at - Date.now())
  )
  timer.unref?.()
  timers.set(id, timer)
}

/**
 * Takes back a draft being sent (Undo): unlocked, as it was. Too late once it went, or while it is going: "It was
 * already sent."
 */
export function undoSend(id: string): Draft {
  const record = draftRecord(id)
  if (!record || going.has(id)) throw new Error('It was already sent.')
  if (record.sendAt != null) {
    clearTimeout(timers.get(id))
    timers.delete(id)
    db.run('UPDATE drafts SET send_at = NULL WHERE id = ?', [id])
  }
  return draftOf(id)!
}

/**
 * Sends the drafts held whose time came by `until` (now), and sets a timer for the others: at each start (the app quit
 * during the delay: they go then, as Gmail does) and each minute (`background`).
 */
export async function sendDue(until = Date.now()): Promise<void> {
  const held = db.query<{ id: string; sendAt: number }>('SELECT id, send_at AS sendAt FROM drafts WHERE send_at IS NOT NULL')
  const due: Promise<void>[] = []
  for (const h of held) {
    if (h.sendAt <= until) due.push(goNow(h.id))
    else if (!timers.has(h.id)) schedule(h.id, h.sendAt)
  }
  await Promise.all(due)
}

/** Sends a held draft now, once. A failure brings it back to Drafts, unlocked, its error kept and notified. */
function goNow(id: string): Promise<void> {
  const already = going.get(id)
  if (already) return already
  let run: Promise<void> | undefined
  /** This run no longer holds the draft: a Send after it is a hold of its own (another run, its own Undo). */
  const release = () => {
    if (run && going.get(id) === run) going.delete(id)
  }
  run = (async () => {
    clearTimeout(timers.get(id))
    timers.delete(id)
    const record = draftRecord(id)
    // Undone, or gone with its mailbox.
    if (record?.sendAt == null) return
    try {
      await deliver(fromRecord(record))
    } catch (err) {
      await failed(record, err instanceof Error ? err.message : String(err), release)
    }
  })().finally(release)
  going.set(id, run)
  return run
}

/** Brings a draft back unlocked with its error; `release`d at once, before its copy in Drafts is saved and told. */
async function failed(record: DraftRecord, why: string, release: () => void) {
  const draft = fromRecord(record)
  db.run('UPDATE drafts SET send_at = NULL, send_error = ? WHERE id = ?', [why, record.id])
  release()
  await keepOnServer(record.id).catch(() => undefined)
  const from = accountIds().length > 1 ? mailboxLabelOf(draft.account) : undefined
  notifications.send({
    id: `unsent:${record.id}`,
    kind: 'unsent',
    title: from ? `Not sent from ${from}` : 'Not sent',
    text: `${draft.subject.trim() || 'No subject'}: ${why} It is in Drafts.`,
    page: draft.kind !== 'new' && draft.thread ? `/inbox/${draft.thread}` : '/drafts'
  })
}

/** Sends a draft, takes it out of the database at once, then keeps it in Sent and takes it out of Drafts (`tidySent`). */
async function deliver(draft: Draft): Promise<void> {
  const id = draft.id
  const account = draft.account
  // What changed in the delay: its mailbox refused, removed.
  const refused = cannotSend(account)
  if (refused) throw new Error(refused)
  // One Message-ID and Date for what goes and the copy kept in Sent: a reply to it finds its conversation.
  const address = await myAddress(account)
  const mail = await mailOptions(draft, { messageId: `<${randomUUID()}@${address?.split('@')[1] || 'mail.renshi'}>`, date: new Date() })
  const transport = createTransport({
    host: 'mail',
    port: 465,
    secure: true,
    getSocket: (_options: unknown, done: (err: Error | null, socket?: unknown) => void) => {
      mailConnection(toward(SMTP, account)).then(
        (connection) => done(null, { connection, secured: true }),
        (err: Error) => done(err)
      )
    }
  })
  try {
    await transport.sendMail(mail)
  } finally {
    transport.close()
  }
  // It went: kept so at once, before anything slower. The draft and its files leave the database now, so nothing sends
  // it again (the next start, the minute's `sendDue`), even when this process stops while it tidies; `mail` holds what
  // the copy in Sent needs. What follows only tidies, never throws and never brings it back.
  const record = forgetDraft(id)
  // Every agent's set that holds it says so (`agent-sets.ts`).
  db.run("UPDATE agent_set_items SET state = 'sent' WHERE draft = ?", [id])
  noteSent([...draft.to, ...draft.cc, ...draft.bcc])
  await tidySent(draft, mail, record).catch(() => undefined)
}

/** After a draft went: its copy in Sent (Gmail keeps its own), its message `\Answered`, its copies in Drafts gone. */
async function tidySent(draft: Draft, mail: Awaited<ReturnType<typeof mailOptions>>, record: DraftRecord | undefined) {
  const account = draft.account
  const sent = folderOf(account, 'sent')?.path
  try {
    const flow = await imap(account)
    if (sent && !isGmail(flow)) await flow.append(sent, await build(mail), ['\\Seen']).catch(() => undefined)
  } catch {
    // Not reached now: the next sync shows Sent as the server has it.
  }
  if (draft.about != null && draft.kind !== 'forward') {
    const about = messageRecord(draft.about)
    if (about) await withFolder(about.account, about.folder, (f) => f.messageFlagsAdd(String(about.uid), ['\\Answered'], { uid: true })).catch(() => undefined)
  }
  await dropCopies(record).catch(() => undefined)
  if (sent) await syncFolder(account, sent).catch(() => undefined)
}

function noteSent(to: Person[]) {
  for (const p of to) {
    db.run(
      `INSERT INTO contacts (address, name, sent, last_at) VALUES (?, ?, 1, ?)
       ON CONFLICT(address) DO UPDATE SET sent = sent + 1, name = COALESCE(excluded.name, name), last_at = excluded.last_at`,
      [p.address.toLowerCase(), p.name ?? null, Date.now()]
    )
  }
}

/** Nodemailer's message: the From with the name shown to others, the quote and the forwarded files. */
async function mailOptions(draft: Draft, { forDrafts = false, messageId, date }: MailOptions) {
  const address = await myAddress(draft.account)
  if (!address) throw new Error('Mail does not know this mailbox’s address yet: try again once it has signed in.')
  const { name } = accountPrefs(draft.account)
  const about = draft.about != null ? messageRecord(draft.about) : undefined
  // What goes is what the editor shows (`mailHtml`: its tags only, and the draft's own pictures), read by other mail
  // programs: the editor's spacing written on each paragraph, quote and list (the quoted message stays as its sender
  // wrote it). Drafts keep the editor's HTML, read back into it.
  const pictures = db.query<{ id: string; name: string; type: string; cid: string }>('SELECT id, name, type, cid FROM draft_files WHERE draft = ? AND cid IS NOT NULL', [draft.id])
  const { html: body, shown } = forDrafts ? { html: draft.html, shown: new Set(pictureCids(draft.html)) } : sentHtml(draft.html, new Set(pictures.map((p) => p.cid)))
  let html = body
  if (about && draft.quote && !forDrafts) html += await quoteOf(about, draft.kind === 'forward')
  const attachments = []
  // The pictures the text still shows (the signature's too), by their Content-ID: with the HTML in a
  // multipart/related. One taken out of the text does not go.
  for (const p of pictures) {
    if (!shown.has(p.cid)) continue
    const row = db.query<{ data: Uint8Array }>('SELECT data FROM draft_files WHERE id = ?', [p.id])[0]
    if (row) attachments.push({ filename: p.name, contentType: p.type, content: Buffer.from(row.data), cid: p.cid, contentDisposition: 'inline' })
  }
  for (const a of draft.attachments) {
    if (a.id.startsWith('fwd:')) {
      if (forDrafts) continue
      const [, message, ref] = a.id.split(':')
      const got = await attachmentOf(Number(message), ref)
      attachments.push({ filename: a.name, contentType: a.type, content: Buffer.from(got.data, 'base64') })
    } else {
      const row = db.query<{ data: Uint8Array }>('SELECT data FROM draft_files WHERE id = ?', [a.id])[0]
      if (row) attachments.push({ filename: a.name, contentType: a.type, content: Buffer.from(row.data) })
    }
  }
  const refs = about ? [...(about.refs ? about.refs.split(' ') : []), ...(about.messageId ? [about.messageId] : [])] : []
  return {
    from: name.trim() ? { name: name.trim(), address } : address,
    // As objects: a name with a comma or a quote ("Doe, John") written as a line would split into two addresses.
    to: draft.to.map(recipient),
    cc: draft.cc.map(recipient),
    bcc: draft.bcc.map(recipient),
    ...(messageId && { messageId }),
    ...(date && { date }),
    subject: draft.subject,
    html,
    text: emailText(html),
    attachments,
    ...(about?.messageId && draft.kind !== 'forward' && { inReplyTo: `<${about.messageId}>`, references: refs.map((r) => `<${r}>`).join(' ') })
  }
}

/**
 * A draft's HTML as it goes, and the Content-IDs of the pictures it shows. The text before and after the signature
 * block as the editor shows it (`mailHtml`, then `emailHtml`); the block's inside beside it, never through `mailHtml`
 * (which drops tables and styles), cleaned once more for sending (`cleanSignature`, only the draft's own pictures), in
 * `<div class="signature">`.
 */
export function sentHtml(draftHtml: string, pictures: ReadonlySet<string>): { html: string; shown: Set<string> } {
  const { before, after, block } = splitSignatureBlock(draftHtml)
  const head = mailHtml(before, { pictures })
  const tail = mailHtml(after, { pictures })
  const signature = block ? cleanSignature(block.inner, { for: 'send', pictures }).html : ''
  return {
    html: `${emailHtml(head)}${block ? `<div class="signature">${signature}</div>` : ''}${emailHtml(tail)}`,
    shown: new Set(pictureCids(head + signature + tail))
  }
}

/** The message as bytes, for Drafts and Sent. */
async function build(mail: Awaited<ReturnType<typeof mailOptions>>): Promise<Buffer> {
  const info = await createTransport({ streamTransport: true, buffer: true, newline: 'windows' }).sendMail(mail)
  return info.message as Buffer
}

interface MailOptions {
  forDrafts?: boolean
  messageId?: string
  date?: Date
}

const recipient = (p: Person) => (p.name ? { name: p.name, address: p.address } : p.address)

async function compose(draft: Draft, options: MailOptions): Promise<Buffer> {
  return build(await mailOptions(draft, options))
}

/** "On ‹date›, ‹who› wrote:" and the answered message, or the forwarded one's header. */
async function quoteOf(about: MessageRecord, forward: boolean): Promise<string> {
  const body = await bodyOf(about.id).catch(() => undefined)
  const inner = (body?.html ?? textHtml(body?.text ?? about.snippet)).replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
  const from = person(about.from)
  const when = new Date(about.date).toUTCString()
  if (forward) {
    const to = people(about.to).map(personLine).join(', ')
    return `<br><div class="forward">---------- Forwarded message ---------<br>From: ${escapeHtml(personLine(from))}<br>Date: ${escapeHtml(when)}<br>Subject: ${escapeHtml(about.subject)}<br>To: ${escapeHtml(to)}<br><br>${inner}</div>`
  }
  return `<br><div class="quote">On ${escapeHtml(when)}, ${escapeHtml(personLine(from))} wrote:<br><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${inner}</blockquote></div>`
}

const BLOCK_STYLE: Record<string, string> = {
  p: 'margin:0',
  blockquote: 'margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex',
  ul: 'margin:0;padding-left:1.5em',
  ol: 'margin:0;padding-left:1.5em'
}

/**
 * The editor's HTML as mail programs show it alike: each paragraph, quote and list with its margins inline (they drop a
 * style sheet, and give `p` a margin of their own), an empty paragraph kept as a line, a picture no wider than the text.
 */
export function emailHtml(html: string): string {
  return html
    .replace(/<img\b/gi, '<img style="max-width:100%;height:auto"')
    .replace(/<p(\s[^>]*)?>\s*<\/p>/gi, (_whole, attrs: string | undefined) => `<p${attrs ?? ''}><br></p>`)
    .replace(/<(p|blockquote|ul|ol)(\s[^>]*)?>/gi, (_whole, tag: string, attrs: string | undefined) => {
      const style = BLOCK_STYLE[tag.toLowerCase()]
      const rest = attrs ?? ''
      const own = /\sstyle\s*=\s*("([^"]*)"|'([^']*)')/i.exec(rest)
      if (!own) return `<${tag}${rest} style="${style}">`
      const value = (own[2] ?? own[3] ?? '').trim()
      return `<${tag}${rest.replace(own[0], ` style="${style};${value.replace(/"/g, '&quot;')}"`)}>`
    })
}

/**
 * The plain-text part sent beside the HTML: paragraphs and line breaks as lines, a list's items as "- " or "1. ", a
 * link as "words (address)", a quote's lines after "> ", a picture as "[image: its alt]", a table's row as a line
 * (its cells, and the lines inside a cell, two spaces apart).
 */
export function emailText(html: string): string {
  const lines: string[] = ['']
  const lists: { ordered: boolean; n: number }[] = []
  /** The tables open, innermost last: how many cells its row has had, and whether one is open. */
  const tables: { cells: number; inCell: boolean }[] = []
  let depth = 0
  let link: { href: string; words: string } | undefined
  const prefix = () => '> '.repeat(depth)
  const last = () => lines[lines.length - 1]
  /** Nothing written on the line yet (but the quote's marks), or only a list item's mark. */
  const blank = (markOk = false) => (markOk ? /^(> ?)*\s*((\d+\.|-) )?$/ : /^(> ?)*\s*$/).test(last())
  /** Text on the line as it comes (a link's words too, its address added at its end): spaces starting a line dropped. */
  const write = (text: string) => {
    const shown = blank(true) ? text.replace(/^[ \t\u00a0]+/, '') : text
    lines[lines.length - 1] += shown
    if (link) link.words += shown
  }
  /** A link's end (or the next link's start: one never closed loses no text): its address after its words. */
  const endLink = () => {
    if (!link) return
    const { href, words } = link
    link = undefined
    const shown = href.replace(/^mailto:/i, '')
    if (!href || !words.trim() || words.trim() === shown || words.trim() === href) return
    // After its last words: a block that ended since left a fresh line.
    const at = blank() && lines.length > 1 ? lines.length - 2 : lines.length - 1
    lines[at] += ` (${shown})`
  }
  const newLine = () => {
    if (blank()) lines[lines.length - 1] = prefix()
    else lines.push(prefix())
  }
  /** Inside a table's cell, a line break or a block is two spaces: its row stays one line. */
  const inCell = () => !!tables.at(-1)?.inCell
  const gap = () => {
    if (!blank(true) && !/ {2}$/.test(last())) lines[lines.length - 1] += '  '
  }
  const body = html.replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
  for (const part of body.split(/(<[^>]*>)/)) {
    const tag = /^<(\/?)([a-z][a-z0-9]*)\b([^>]*)>$/i.exec(part)
    if (!tag) {
      if (!part.startsWith('<')) write(decodeEntities(part.replace(/\s+/g, ' ')))
      continue
    }
    const [, closing, name, attrs] = tag
    switch (name.toLowerCase()) {
      case 'br':
        if (inCell()) gap()
        else lines.push(prefix())
        break
      case 'img':
        write(pictureText(attrs))
        break
      case 'p':
      case 'div':
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4':
      case 'h5':
      case 'h6':
        if (inCell()) gap()
        else if (closing) lines.push(prefix())
        else if (!blank(true)) newLine()
        break
      case 'table':
        if (closing) tables.pop()
        else tables.push({ cells: 0, inCell: false })
        if (!blank(true)) newLine()
        break
      case 'tr': {
        const table = tables.at(-1)
        if (table) {
          table.cells = 0
          table.inCell = false
        }
        if (!blank(true)) newLine()
        break
      }
      case 'td':
      case 'th': {
        const table = tables.at(-1)
        if (!table) break
        if (closing) table.inCell = false
        else {
          if (table.cells++ > 0) gap()
          table.inCell = true
        }
        break
      }
      case 'blockquote':
        depth = Math.max(0, depth + (closing ? -1 : 1))
        newLine()
        break
      case 'ul':
      case 'ol':
        if (closing) lists.pop()
        else lists.push({ ordered: name.toLowerCase() === 'ol', n: 0 })
        newLine()
        break
      case 'li': {
        if (closing) break
        newLine()
        const list = lists.at(-1)
        const indent = '  '.repeat(Math.max(0, lists.length - 1))
        lines[lines.length - 1] += list?.ordered ? `${indent}${++list.n}. ` : `${indent}- `
        break
      }
      case 'a':
        endLink()
        if (!closing) {
          const href = /\shref\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs)
          link = { href: decodeEntities(href?.[2] ?? href?.[3] ?? '').trim(), words: '' }
        }
        break
    }
  }
  endLink()
  // Spaces that start a line went as it was written (`write`): a nested item's indent stays.
  return lines
    .map((line) => line.replace(/[ \t\u00a0]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** People to suggest in To: those written to most, then from. */
export function contactsLike(q: string, limit = 8): Person[] {
  const like = `%${q.trim().toLowerCase().replace(/[%_]/g, (c) => `\\${c}`)}%`
  return db
    .query<{ address: string; name: string | null }>(
      "SELECT address, name FROM contacts WHERE address LIKE ? ESCAPE '\\' OR lower(name) LIKE ? ESCAPE '\\' ORDER BY sent DESC, received DESC, last_at DESC LIMIT ?",
      [like, like, limit]
    )
    .map((c) => ({ address: c.address, ...(c.name && { name: c.name }) }))
}
