import { db } from '@renshi/server'
import { randomUUID } from 'node:crypto'
import { prefs } from './compose'
import { accountIds } from './imap'
import { setPref } from './store'
import { MAX_SIGNATURE_BYTES, cleanSignature, signatureBlockHtml, signaturesOf } from './signature'
import { cidOf, cidUrl, pictureCids } from './text'
import { FIRST_ACCOUNT, MAX_PICTURE_BYTES, PICTURE_TYPES, type AccountId, type MailboxSignatures, type SavedSignature, type SaveSignatureOptions, type Signature } from './types'

/**
 * A mailbox's signatures as Mail keeps them: their HTML in its prefs (the first mailbox's at the top, the others' in
 * `accounts`), their pictures in `signature_files`. Only these calls write them (`setPrefs` ignores them), so every
 * signature saved went through `cleanSignature`. A message's block copies its pictures into the draft's own files.
 */

/** A signature's pictures together (each one 10 MB too, as a message's). */
export const MAX_SIGNATURE_PICTURES_BYTES = 10 * 1024 * 1024
/**
 * How long a picture is kept once no signature shows it (`unused_at`, set at the save or delete that left it unshown):
 * a deleted signature's Undo brings its pictures back within it. One added but not saved yet is not unused until a
 * save or delete finds it so.
 */
export const UNSHOWN_KEPT_MS = 10 * 60_000

function known(account: AccountId) {
  if (!accountIds().includes(account)) throw new Error('This mailbox is not in Mail.')
}

/** Writes a mailbox's list and default where its prefs keep them. */
function writeSignatures(account: AccountId, list: MailboxSignatures) {
  const all = prefs()
  const fields = { signatures: list.signatures, defaultSignature: list.signatures.some((s) => s.id === list.defaultSignature) ? list.defaultSignature : list.signatures[0]?.id }
  if (account === FIRST_ACCOUNT) setPref('prefs', { ...all, ...fields })
  else setPref('prefs', { ...all, accounts: { ...all.accounts, [account]: { name: '', ...all.accounts?.[account], ...fields } } })
}

/** The Content-IDs of a mailbox's pictures. */
const mailboxPictures = (account: AccountId) => new Set(db.query<{ cid: string }>('SELECT cid FROM signature_files WHERE account = ?', [account]).map((r) => r.cid))

/**
 * Keeps a picture with a mailbox's signatures: the `cid:` address their HTML writes. The same bytes kept already give
 * that one's address (and it is in use again), so a `data:` picture saved again and again is kept once.
 */
function keepPicture(account: AccountId, name: string, type: string, data: Buffer): string {
  const same = db.query<{ id: string; cid: string }>('SELECT id, cid FROM signature_files WHERE account = ? AND type = ? AND size = ? AND data = ? LIMIT 1', [account, type, data.length, data])[0]
  if (same) {
    db.run('UPDATE signature_files SET unused_at = NULL WHERE id = ?', [same.id])
    return cidUrl(same.cid)
  }
  const cid = `${randomUUID()}@renshi`
  const named = name.trim() || `picture.${type.slice('image/'.length).replace('jpeg', 'jpg')}`
  db.run('INSERT INTO signature_files (id, account, cid, name, type, size, data, source, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
    randomUUID(),
    account,
    cid,
    named,
    type,
    data.length,
    data,
    null,
    Date.now()
  ])
  return cidUrl(cid)
}

/**
 * Saves one signature of a mailbox, cleaned (`cleanSignature`, `save`): its `data:` pictures made the mailbox's, its
 * `savedAt` now. A new id goes at `at` (else at the end); the first signature, or one saved `makeDefault`, is the
 * default. Refused in words past 100 KB, or past 10 MB of pictures. Pictures no signature has shown for 10 minutes go
 * (`pruneSignaturePictures`).
 */
export function saveSignature(account: AccountId, signature: Signature, { at, makeDefault = false }: SaveSignatureOptions = {}): SavedSignature {
  known(account)
  const list = signaturesOf(prefs(), account)
  const id = signature.id?.trim() || randomUUID()
  const before = list.signatures.find((s) => s.id === id)
  const name = signature.name?.trim() || before?.name || 'Signature'
  const { html, removed } = cleanSignature(signature.html ?? '', {
    for: 'save',
    pictures: mailboxPictures(account),
    own: (type, base64) => {
      const data = Buffer.from(base64, 'base64')
      return data.length && data.length <= MAX_PICTURE_BYTES ? keepPicture(account, '', type, data) : undefined
    }
  })
  if (new TextEncoder().encode(html).length > MAX_SIGNATURE_BYTES) {
    throw new Error('This signature is larger than 100 KB once cleaned: take out part of it, or a picture written into its HTML.')
  }
  const shown = pictureCids(html)
  if (shown.length) {
    const sizes = db.query<{ size: number; cid: string }>(`SELECT size, cid FROM signature_files WHERE account = ? AND cid IN (${shown.map(() => '?').join(', ')})`, [account, ...shown])
    if (sizes.reduce((sum, r) => sum + r.size, 0) > MAX_SIGNATURE_PICTURES_BYTES) throw new Error('A signature’s pictures go up to 10 MB together.')
  }
  const saved: Signature = { id, name, html, savedAt: Date.now() }
  const signatures = [...list.signatures]
  const index = signatures.findIndex((s) => s.id === id)
  if (index >= 0) signatures[index] = saved
  else signatures.splice(at === undefined ? signatures.length : Math.max(0, Math.min(at, signatures.length)), 0, saved)
  const defaultSignature = makeDefault || !list.defaultSignature ? id : list.defaultSignature
  writeSignatures(account, { signatures, defaultSignature })
  pruneSignaturePictures(account)
  return { signature: saved, removed, list: signaturesOf(prefs(), account) }
}

/**
 * A mailbox's pictures against what its signatures show now: one shown is in use (`unused_at` cleared), one no longer
 * shown is unused from now, one unused for 10 minutes goes. Run at each save and delete.
 */
function pruneSignaturePictures(account: AccountId) {
  const shown = new Set(signaturesOf(prefs(), account).signatures.flatMap((s) => pictureCids(s.html)))
  const now = Date.now()
  for (const row of db.query<{ id: string; cid: string; unused_at: number | null }>('SELECT id, cid, unused_at FROM signature_files WHERE account = ?', [account])) {
    if (shown.has(row.cid)) {
      if (row.unused_at !== null) db.run('UPDATE signature_files SET unused_at = NULL WHERE id = ?', [row.id])
    } else if (row.unused_at === null) db.run('UPDATE signature_files SET unused_at = ? WHERE id = ?', [now, row.id])
    else if (row.unused_at <= now - UNSHOWN_KEPT_MS) db.run('DELETE FROM signature_files WHERE id = ?', [row.id])
  }
}

/** Deletes one (the page's Undo saves it again, at its place); the default goes to the first one left. */
export function deleteSignature(account: AccountId, id: string): MailboxSignatures {
  known(account)
  const list = signaturesOf(prefs(), account)
  if (!list.signatures.some((s) => s.id === id)) return list
  const signatures = list.signatures.filter((s) => s.id !== id)
  writeSignatures(account, { signatures, defaultSignature: list.defaultSignature === id ? signatures[0]?.id : list.defaultSignature })
  pruneSignaturePictures(account)
  return signaturesOf(prefs(), account)
}

/** Makes one the default: the one a new message, reply and forward from this mailbox start with. */
export function setDefaultSignature(account: AccountId, id: string): MailboxSignatures {
  known(account)
  const list = signaturesOf(prefs(), account)
  if (!list.signatures.some((s) => s.id === id)) throw new Error('This signature is no longer here.')
  writeSignatures(account, { ...list, defaultSignature: id })
  return signaturesOf(prefs(), account)
}

/** Keeps a picture of a signature with the mailbox: PNG, JPEG, GIF or WebP up to 10 MB; refused in words. */
export function addSignaturePicture(account: AccountId, picture: { name: string; type: string; data: string }): { src: string } {
  known(account)
  const type = picture.type.toLowerCase()
  if (!PICTURE_TYPES.includes(type)) throw new Error('A picture in a signature is a PNG, JPEG, GIF or WebP.')
  const data = Buffer.from(picture.data, 'base64')
  if (!data.length) throw new Error('This picture could not be read.')
  if (data.length > MAX_PICTURE_BYTES) throw new Error('A picture goes up to 10 MB.')
  return { src: keepPicture(account, picture.name, type, data) }
}

/** A signature's picture as the Settings editor shows it: its `cid:` read from the mailbox's as a `data:` address, else ''. */
export function signaturePicture(account: AccountId, src: string): string {
  const cid = cidOf(src)
  if (!cid) return ''
  const row = db.query<{ type: string; data: Uint8Array }>('SELECT type, data FROM signature_files WHERE account = ? AND cid = ? LIMIT 1', [account, cid])[0]
  if (!row || !PICTURE_TYPES.includes(row.type)) return ''
  return `data:${row.type};base64,${Buffer.from(row.data).toString('base64')}`
}

/**
 * The inside of a message's block for signature `id` of a mailbox, cleaned for sending (only the mailbox's `cid:`
 * pictures: one not fetched from the web yet goes), its pictures copied into draft `draftId`'s files with the same
 * `cid`s (once); null when it is gone.
 */
export function signatureInner(draftId: string, account: AccountId, id: string): { id: string; name: string; inner: string } | null {
  const signature = signaturesOf(prefs(), account).signatures.find((s) => s.id === id)
  if (!signature) return null
  const { html } = cleanSignature(signature.html, { for: 'send', pictures: mailboxPictures(account) })
  const shown = pictureCids(html)
  const had = new Set(db.query<{ cid: string }>('SELECT cid FROM draft_files WHERE draft = ? AND cid IS NOT NULL', [draftId]).map((r) => r.cid))
  for (const cid of shown) {
    if (had.has(cid)) continue
    const row = db.query<{ name: string; type: string; size: number; data: Uint8Array }>('SELECT name, type, size, data FROM signature_files WHERE account = ? AND cid = ? LIMIT 1', [account, cid])[0]
    if (!row) continue
    db.run('INSERT INTO draft_files (id, draft, name, type, size, data, cid, added_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [randomUUID(), draftId, row.name, row.type, row.size, row.data, cid, Date.now()])
  }
  return { id: signature.id, name: signature.name, inner: html }
}

/** A new draft's block: the mailbox's default signature (`signatureBlockHtml`), its pictures the draft's; '' without one. */
export function defaultSignatureBlock(draftId: string, account: AccountId): string {
  const { defaultSignature } = signaturesOf(prefs(), account)
  const found = defaultSignature ? signatureInner(draftId, account, defaultSignature) : null
  return found ? signatureBlockHtml(found.id, found.name, found.inner) : ''
}

/** A removed mailbox's pictures. */
export function forgetSignaturePictures(account: AccountId) {
  db.run('DELETE FROM signature_files WHERE account = ?', [account])
}
