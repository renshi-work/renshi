import { db, mailConnection } from '@renshi/server'
import { createTransport } from 'nodemailer'
import PostalMime from 'postal-mime'
import { randomUUID } from 'node:crypto'
import { attachmentOf, bodyOf, readSource, sourceOf } from './body'
import { SMTP, imap, isGmail, myAddress, withFolder } from './imap'
import { folderOf, messageRecord, people, person, pref, type MessageRecord } from './store'
import { syncFolder } from './sync'
import { escapeHtml, forwardSubject, htmlText, replySubject, textHtml } from './text'
import { FIRST_ACCOUNT, MAX_ATTACHMENTS_BYTES, personLine, type Draft, type DraftAttachment, type DraftKind, type Person, type Prefs } from './types'

/**
 * Messages being written. Each change is kept here at once (`drafts`), and in the mailbox's Drafts now and then and
 * when it is closed, replacing the copy before. Sending goes over a connection Renshi signs in (`mailConnection`).
 */

export const DEFAULT_PREFS: Prefs = { name: '', signature: '', images: 'ask', imagesFrom: [] }
export const prefs = (): Prefs => ({ ...DEFAULT_PREFS, ...pref<Partial<Prefs>>('prefs', {}) })

interface DraftRecord {
  id: string
  draft: string
  folder: string | null
  uid: number | null
  updatedAt: number
}

function draftRecord(id: string): DraftRecord | undefined {
  return db.query<DraftRecord>('SELECT id, draft, folder, uid, updated_at AS updatedAt FROM drafts WHERE id = ?', [id])[0]
}

function fromRecord(r: DraftRecord): Draft {
  // A draft from before several mailboxes is the first one's.
  return { account: FIRST_ACCOUNT, ...(JSON.parse(r.draft) as Omit<Draft, 'id' | 'account'> & Partial<Pick<Draft, 'account'>>), id: r.id, savedAt: r.updatedAt, saved: r.uid != null }
}

/** Every message being written, the latest first: the bars at the bottom right, after a reload too. */
export function openDrafts(): Draft[] {
  return db.query<DraftRecord>('SELECT id, draft, folder, uid, updated_at AS updatedAt FROM drafts ORDER BY updated_at DESC').map(fromRecord)
}

export function draftOf(id: string): Draft | undefined {
  const r = draftRecord(id)
  return r && fromRecord(r)
}

const me = async () => (await myAddress())?.toLowerCase()
const notMe = (address: string | undefined) => (p: Person) => !address || p.address.toLowerCase() !== address
const signatureHtml = (signature: string) => (signature.trim() ? `<p></p><p class="signature">${escapeHtml(signature.trim()).replace(/\n/g, '<br>')}</p>` : '')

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

/** A new message, a reply, a reply to all or a forward of `about`, kept at once. */
export async function startDraft(kind: DraftKind, about?: number): Promise<Draft> {
  const { signature } = prefs()
  const message = about != null ? messageRecord(about) : undefined
  if (kind !== 'new' && !message) throw new Error('This message is no longer here.')
  const draft: Draft = {
    id: randomUUID(),
    // wave 1: M1 (a reply's mailbox is its message's; a new one's the place's, else the default)
    account: FIRST_ACCOUNT,
    kind,
    ...(message && { thread: message.thread, about: message.id }),
    ...(await fieldsOf(kind, message, await me())),
    bcc: [],
    html: signatureHtml(signature),
    quote: kind !== 'new'
  }
  return saveDraft(draft)
}

/** What a reply, a reply to all and a forward of `about` hold: the writing's corner menu switches between them. */
export async function draftKinds(about: number): Promise<Record<Exclude<DraftKind, 'new'>, KindFields>> {
  const message = messageRecord(about)
  if (!message) throw new Error('This message is no longer here.')
  const address = await me()
  return {
    reply: await fieldsOf('reply', message, address),
    replyAll: await fieldsOf('replyAll', message, address),
    forward: await fieldsOf('forward', message, address)
  }
}

/** Keeps a draft here; `server`: in the mailbox's Drafts too (now and then, and when it is closed). */
export async function saveDraft(draft: Draft, { server = false } = {}): Promise<Draft> {
  const { id, savedAt: _savedAt, saved: _saved, ...rest } = draft
  const now = Date.now()
  // The files added are the database's (`addAttachment` may answer after the page sent this): the page's list keeps
  // their order and the forwarded ones.
  const files = db.query<DraftAttachment>('SELECT id, name, type, size FROM draft_files WHERE draft = ?', [id])
  const kept = rest.attachments.filter((a) => a.id.startsWith('fwd:') || files.some((f) => f.id === a.id))
  const attachments = [...kept, ...files.filter((f) => !kept.some((a) => a.id === f.id))]
  db.run(
    'INSERT INTO drafts (id, draft, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET draft = excluded.draft, updated_at = excluded.updated_at',
    [id, JSON.stringify({ ...rest, attachments }), now]
  )
  if (server) await keepOnServer(id)
  return draftOf(id)!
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
  const folder = folderOf('drafts')?.path
  if (!record || !folder) return
  const messageId = draftMessageId(id)
  const raw = await compose(fromRecord(record), { forDrafts: true, messageId })
  // The copies there before this one: the one saved last, and any a server without UIDPLUS left unnamed.
  const before = await withFolder(folder, (f) => f.search({ header: { 'message-id': messageId } }, { uid: true })).catch(() => [] as number[])
  const flow = await imap()
  const appended = await flow.append(folder, raw, ['\\Draft', '\\Seen'])
  let uid = appended ? (appended.uid ?? null) : null
  if (uid == null) {
    const now = await withFolder(folder, (f) => f.search({ header: { 'message-id': messageId } }, { uid: true })).catch(() => [] as number[])
    uid = (now || []).filter((u) => !(before || []).includes(u)).sort((a, b) => b - a)[0] ?? null
  }
  const old = new Set<number>((before || []).filter((u) => u !== uid))
  if (record.uid != null && record.folder === folder && record.uid !== uid) old.add(record.uid)
  if (old.size) await withFolder(folder, (f) => f.messageDelete([...old].join(','), { uid: true })).catch(() => undefined)
  else if (record.uid != null && record.folder && record.folder !== folder) {
    await withFolder(record.folder, (f) => f.messageDelete(String(record.uid), { uid: true })).catch(() => undefined)
  }
  db.run('UPDATE drafts SET folder = ?, uid = ? WHERE id = ?', [folder, uid, id])
  await syncFolder(folder).catch(() => undefined)
}

/** Discards a draft, here and in the mailbox's Drafts. */
export async function discardDraft(id: string): Promise<void> {
  // A save still going would put a copy back after this.
  await serverSaves.get(id)?.catch(() => undefined)
  const record = draftRecord(id)
  db.run('DELETE FROM drafts WHERE id = ?', [id])
  db.run('DELETE FROM draft_files WHERE draft = ?', [id])
  if (record?.uid != null && record.folder) {
    await withFolder(record.folder, (f) => f.messageDelete(String(record.uid), { uid: true }))
  }
  // Copies a server without UIDPLUS left unnamed.
  const drafts = folderOf('drafts')?.path
  if (record && drafts) {
    const left = await withFolder(drafts, (f) => f.search({ header: { 'message-id': draftMessageId(id) } }, { uid: true })).catch(() => false as const)
    if (left && left.length) await withFolder(drafts, (f) => f.messageDelete(left.join(','), { uid: true })).catch(() => undefined)
  }
  const touched = record?.folder ?? (record ? drafts : undefined)
  if (touched) await syncFolder(touched).catch(() => undefined)
}

/** A draft written elsewhere (in the mailbox's Drafts), opened to go on with it. */
export async function draftFromMessage(messageId: number): Promise<Draft> {
  const kept = db.query<{ id: string }>('SELECT drafts.id FROM drafts JOIN messages ON messages.folder = drafts.folder AND messages.uid = drafts.uid WHERE messages.id = ?', [messageId])[0]
  if (kept) return draftOf(kept.id)!
  const message = messageRecord(messageId)
  if (!message) throw new Error('This draft is no longer here.')
  const source = await sourceOf(message.folder, message.uid)
  const body = await readSource(source)
  const parent = message.inReplyTo ? db.query<{ id: number }>('SELECT id FROM messages WHERE message_id = ? LIMIT 1', [message.inReplyTo])[0] : undefined
  const draft: Draft = {
    id: randomUUID(),
    // wave 1: M1 (the message's mailbox)
    account: FIRST_ACCOUNT,
    kind: parent ? 'reply' : 'new',
    thread: message.thread,
    ...(parent && { about: parent.id }),
    to: people(message.to),
    cc: people(message.cc),
    bcc: people(message.bcc),
    subject: message.subject,
    html: body.html ?? textHtml(body.text ?? ''),
    quote: false,
    attachments: []
  }
  // Its files come along, kept here: the copy in Drafts is replaced at the next save.
  if (body.attachments.length) {
    const email = await PostalMime.parse(source, { attachmentEncoding: 'base64' })
    for (const a of body.attachments) {
      const found = email.attachments[Number(a.ref.slice(1))]
      if (!found) continue
      const data = typeof found.content === 'string' ? Buffer.from(found.content, 'base64') : Buffer.from(found.content as Uint8Array)
      db.run('INSERT INTO draft_files (id, draft, name, type, size, data) VALUES (?, ?, ?, ?, ?, ?)', [randomUUID(), draft.id, a.name, a.type, data.length, data])
    }
  }
  await saveDraft(draft)
  db.run('UPDATE drafts SET folder = ?, uid = ? WHERE id = ?', [message.folder, message.uid, draft.id])
  return draftOf(draft.id)!
}

/** Adds a file to a draft (its bytes as base64: they cross as JSON). */
export function addAttachment(draftId: string, name: string, type: string, base64: string): DraftAttachment {
  const draft = draftOf(draftId)
  if (!draft) throw new Error('This draft is no longer here.')
  const data = Buffer.from(base64, 'base64')
  const total = draft.attachments.reduce((sum, a) => sum + a.size, 0) + data.length
  if (total > MAX_ATTACHMENTS_BYTES) throw new Error('Attachments go up to 25 MB in all.')
  const attachment = { id: randomUUID(), name: name || 'attachment', type: type || 'application/octet-stream', size: data.length }
  db.run('INSERT INTO draft_files (id, draft, name, type, size, data) VALUES (?, ?, ?, ?, ?, ?)', [attachment.id, draftId, attachment.name, attachment.type, attachment.size, data])
  const { id, savedAt: _s, saved: _v, ...rest } = draft
  db.run('UPDATE drafts SET draft = ?, updated_at = ? WHERE id = ?', [JSON.stringify({ ...rest, attachments: [...draft.attachments, attachment] }), Date.now(), id])
  return attachment
}

export function removeAttachment(draftId: string, attachmentId: string) {
  const draft = draftOf(draftId)
  if (!draft) return
  db.run('DELETE FROM draft_files WHERE id = ?', [attachmentId])
  const { id, savedAt: _s, saved: _v, ...rest } = draft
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

/** Sends a draft, then keeps it in Sent (Gmail does it itself) and takes it out of Drafts. */
export async function sendDraft(id: string): Promise<{ said: string; thread?: string }> {
  const record = draftRecord(id)
  if (!record) throw new Error('This draft is no longer here.')
  const draft = fromRecord(record)
  const problem = draftProblem(draft)
  if (problem) throw new Error(problem)
  // One Message-ID and Date for what goes and the copy kept in Sent: a reply to it finds its conversation.
  const address = await myAddress()
  const mail = await mailOptions(draft, { messageId: `<${randomUUID()}@${address?.split('@')[1] || 'mail.renshi'}>`, date: new Date() })
  const transport = createTransport({
    host: 'mail',
    port: 465,
    secure: true,
    getSocket: (_options: unknown, done: (err: Error | null, socket?: unknown) => void) => {
      mailConnection(SMTP).then(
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
  const flow = await imap()
  const sent = folderOf('sent')?.path
  if (sent && !isGmail(flow)) {
    const raw = await build(mail)
    await flow.append(sent, raw, ['\\Seen']).catch(() => undefined)
  }
  if (draft.about != null && draft.kind !== 'forward') {
    const about = messageRecord(draft.about)
    if (about) await withFolder(about.folder, (f) => f.messageFlagsAdd(String(about.uid), ['\\Answered'], { uid: true })).catch(() => undefined)
  }
  await discardDraft(id).catch(() => undefined)
  noteSent([...draft.to, ...draft.cc, ...draft.bcc])
  if (sent) await syncFolder(sent).catch(() => undefined)
  return { said: 'Sent', ...(draft.thread && { thread: draft.thread }) }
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
  const address = await myAddress()
  if (!address) throw new Error('Mail does not know this mailbox’s address yet: try again once it has signed in.')
  const { name } = prefs()
  const about = draft.about != null ? messageRecord(draft.about) : undefined
  let html = draft.html
  if (about && draft.quote && !forDrafts) html += await quoteOf(about, draft.kind === 'forward')
  const attachments = []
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
    text: htmlText(html),
    attachments,
    ...(about?.messageId && draft.kind !== 'forward' && { inReplyTo: `<${about.messageId}>`, references: refs.map((r) => `<${r}>`).join(' ') })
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
