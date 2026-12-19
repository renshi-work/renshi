import { db } from '@renshi/server'
import type { MessageStructureObject } from 'imapflow'
import PostalMime from 'postal-mime'
import { withFolder } from './imap'
import { messageRecord, type MessageRecord } from './store'
import { findMoved } from './sync'
import { htmlText } from './text'
import type { AccountId, AttachmentInfo, MessageBody } from './types'

/**
 * A message's body, fetched when it is opened and kept (`bodies`). A message up to `WHOLE_BYTES` is fetched whole and
 * read by PostalMime; a larger one part by part (its text, its attachments when asked).
 */

const WHOLE_BYTES = 4 * 1024 * 1024
/** An inline image shown in the HTML (`cid:`) up to this size; a larger one shows as an attachment. */
const INLINE_BYTES = 2 * 1024 * 1024
/** What the agent gets of one message at most. */
const PLAIN_CHARS = 20_000

/** The kept body, else fetched. */
export async function bodyOf(id: number): Promise<MessageBody> {
  const kept = db.query<{ body: string }>('SELECT body FROM bodies WHERE message_id = ?', [id])[0]
  if (kept) return JSON.parse(kept.body) as MessageBody
  const body = await fromServer(id, (m) => (m.size <= WHOLE_BYTES ? wholeBody(m.account, m.folder, m.uid) : partBody(m.account, m.folder, m.uid)))
  const plain = (body.text?.trim() ? body.text : body.html ? htmlText(body.html) : '').slice(0, PLAIN_CHARS)
  db.run('INSERT INTO bodies (message_id, body, plain, fetched_at) VALUES (?, ?, ?, ?) ON CONFLICT(message_id) DO UPDATE SET body = excluded.body, plain = excluded.plain', [
    id,
    JSON.stringify(body),
    plain,
    Date.now()
  ])
  return body
}

/** The kept text of a message for the agent ('' before its body was fetched). */
export function plainOf(id: number): string | undefined {
  return db.query<{ plain: string }>('SELECT plain FROM bodies WHERE message_id = ?', [id])[0]?.plain
}

/** Not where its row says on the server: deleted, or moved by another client. */
class NotThere extends Error {}

/**
 * Reads a message on its server where its row says, else where another client moved it (`findMoved`, its row moved
 * there), else throws that it is no longer on the server.
 */
async function fromServer<T>(id: number, read: (message: MessageRecord) => Promise<T>): Promise<T> {
  const message = messageRecord(id)
  if (!message) throw new Error('This message is no longer here.')
  try {
    return await read(message)
  } catch (err) {
    if (!(err instanceof NotThere)) throw err
    const moved = await findMoved(message).catch(() => undefined)
    if (!moved) throw new Error(err.message)
    return read(moved)
  }
}

/** A message's whole source, from wherever it is on its mailbox's server now. */
export const messageSourceOf = (id: number): Promise<Buffer> => fromServer(id, (m) => sourceOf(m.account, m.folder, m.uid))

/** The whole message's source, as its mailbox's server has it. */
async function sourceOf(account: AccountId, folder: string, uid: number): Promise<Buffer> {
  return withFolder(account, folder, async (flow) => {
    const msg = await flow.fetchOne(String(uid), { uid: true, source: true }, { uid: true })
    if (!msg || !msg.source) throw new NotThere('This message is no longer on the server.')
    return msg.source
  })
}

async function wholeBody(account: AccountId, folder: string, uid: number): Promise<MessageBody> {
  const source = await sourceOf(account, folder, uid)
  return readSource(source)
}

/** A message's source as Mail shows it: inline images as `data:` addresses, the rest as attachments. */
export async function readSource(source: Buffer | Uint8Array | string): Promise<MessageBody> {
  let email: Awaited<ReturnType<typeof PostalMime.parse>>
  try {
    email = await PostalMime.parse(source, { attachmentEncoding: 'base64' })
  } catch {
    return { text: Buffer.from(source).toString('latin1'), attachments: [], remote: false, unreadable: true }
  }
  let html = email.html
  const attachments: AttachmentInfo[] = []
  email.attachments.forEach((a, index) => {
    const content = typeof a.content === 'string' ? a.content : Buffer.from(a.content as Uint8Array).toString('base64')
    const size = Math.floor((content.length * 3) / 4)
    const cid = a.contentId?.replace(/^<|>$/g, '')
    if (html && cid && a.mimeType.startsWith('image/') && size <= INLINE_BYTES && html.includes(`cid:${cid}`)) {
      html = html.split(`cid:${cid}`).join(`data:${a.mimeType};base64,${content}`)
      return
    }
    attachments.push({ ref: `w${index}`, name: a.filename || `attachment-${index + 1}`, type: a.mimeType || 'application/octet-stream', size })
  })
  const remote = !!html && /(?:src|background|srcset)\s*=\s*["']?\s*(?:https?:)?\/\/|url\(\s*["']?\s*(?:https?:)?\/\//i.test(html)
  return { ...(html && { html }), ...(email.text && { text: email.text }), attachments, remote }
}

async function partBody(account: AccountId, folder: string, uid: number): Promise<MessageBody> {
  return withFolder(account, folder, async (flow) => {
    const msg = await flow.fetchOne(String(uid), { uid: true, bodyStructure: true }, { uid: true })
    if (!msg || !msg.bodyStructure) throw new NotThere('This message is no longer on the server.')
    const leaves: MessageStructureObject[] = []
    const walk = (n: MessageStructureObject) => (n.childNodes?.length ? n.childNodes.forEach(walk) : leaves.push(n))
    walk(msg.bodyStructure)
    const isText = (n: MessageStructureObject) => n.disposition !== 'attachment' && (n.type === 'text/plain' || n.type === 'text/html')
    const read = async (n: MessageStructureObject | undefined) => {
      if (!n) return undefined
      const { content } = await flow.download(String(uid), n.part ?? '1', { uid: true })
      if (!content) return undefined
      const chunks: Buffer[] = []
      for await (const chunk of content) chunks.push(chunk as Buffer)
      return Buffer.concat(chunks).toString('utf8')
    }
    const html = await read(leaves.find((n) => isText(n) && n.type === 'text/html'))
    const text = await read(leaves.find((n) => isText(n) && n.type === 'text/plain'))
    const attachments = leaves
      .filter((n) => !isText(n))
      .map((n, index) => ({
        ref: `p${n.part ?? '1'}`,
        name: n.dispositionParameters?.filename ?? n.parameters?.name ?? `attachment-${index + 1}`,
        type: n.type,
        size: n.encoding === 'base64' ? Math.floor(((n.size ?? 0) * 3) / 4) : (n.size ?? 0)
      }))
    const remote = !!html && /(?:src|background)\s*=\s*["']?\s*(?:https?:)?\/\//i.test(html)
    return { ...(html && { html }), ...(text && { text }), attachments, remote }
  })
}

/** One attachment's bytes, as base64 (they cross to the page as JSON). */
export async function attachmentOf(id: number, ref: string): Promise<{ name: string; type: string; data: string }> {
  if (!messageRecord(id)) throw new Error('This message is no longer here.')
  const body = await bodyOf(id)
  const info = body.attachments.find((a) => a.ref === ref)
  if (!info) throw new Error('This attachment is no longer here.')
  if (ref.startsWith('w')) {
    const email = await PostalMime.parse(await messageSourceOf(id), { attachmentEncoding: 'base64' })
    const found = email.attachments[Number(ref.slice(1))]
    if (!found) throw new Error('This attachment is no longer here.')
    const data = typeof found.content === 'string' ? found.content : Buffer.from(found.content as Uint8Array).toString('base64')
    return { name: info.name, type: info.type, data }
  }
  return fromServer(id, (message) =>
    withFolder(message.account, message.folder, async (flow) => {
      const { content } = await flow.download(String(message.uid), ref.slice(1), { uid: true })
      if (!content) throw new NotThere('This attachment is no longer on the server.')
      const chunks: Buffer[] = []
      for await (const chunk of content) chunks.push(chunk as Buffer)
      return { name: info.name, type: info.type, data: Buffer.concat(chunks).toString('base64') }
    })
  )
}
