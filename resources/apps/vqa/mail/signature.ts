import { FIRST_ACCOUNT, SIGNATURE_BLOCK_ATTRIBUTE, SIGNATURE_NAME_ATTRIBUTE, type AccountId, type MailboxSignatures, type Prefs, type SignatureChoice } from './types'
import { escapeHtml } from './text'

/**
 * A mailbox's signatures (`docs/architecture/mail-signatures-plan.md`): where each mailbox keeps them in `Prefs`, the
 * block a message holds one in, v1's text made HTML, and the cleaner a signature goes through at each save. Pure, so
 * server.ts, the pages and the tests read it alike.
 *
 * STUBS: `cleanSignature`, `splitSignatureBlock` and `migrateSignatures` throw until task B builds them.
 */

/** A mailbox's signatures and default, from `Prefs` (the first mailbox's are its top fields, as its name is). */
export function signaturesOf(prefs: Pick<Prefs, 'signatures' | 'defaultSignature' | 'accounts'>, account: AccountId): MailboxSignatures {
  const own = account === FIRST_ACCOUNT ? prefs : prefs.accounts?.[account]
  const signatures = own?.signatures ?? []
  const chosen = own?.defaultSignature
  const defaultSignature = signatures.some((s) => s.id === chosen) ? chosen : signatures[0]?.id
  return { signatures, ...(defaultSignature && { defaultSignature }) }
}

/** An `AccountView`'s signature fields: the names in order (no HTML), and the default's id. */
export function signatureFields(list: MailboxSignatures): { signatures: SignatureChoice[]; defaultSignature?: string } {
  return { signatures: list.signatures.map(({ id, name }) => ({ id, name })), ...(list.defaultSignature && { defaultSignature: list.defaultSignature }) }
}

/** v1's plain-text signature as a signature's HTML: its lines escaped, joined by `<br>`, in one paragraph. */
export function textSignatureHtml(text: string): string {
  const trimmed = text.replace(/\r\n?/g, '\n').trim()
  return trimmed ? `<p>${escapeHtml(trimmed).replace(/\n/g, '<br>')}</p>` : ''
}

/**
 * The block a message holds its signature in (SDK 1.6 `RichTextSignatures`): `inner` exactly as given, the id and the
 * name as attributes. The editor writes the same.
 */
export function signatureBlockHtml(id: string, name: string, inner: string): string {
  return `<div ${SIGNATURE_BLOCK_ATTRIBUTE}="${escapeHtml(id)}" ${SIGNATURE_NAME_ATTRIBUTE}="${escapeHtml(name)}">${inner}</div>`
}

/** What `cleanSignature` keeps and says. */
export interface CleanedSignature {
  html: string
  /** What went, one line each for the user: "a script (sigmaker.example/track.js)", "a form with a “Subscribe” field". */
  removed: string[]
}

/** How `cleanSignature` treats pictures. */
export interface CleanOptions {
  /**
   * `save` (Settings): `cid:` pictures of the mailbox's (`pictures`) and `https:` ones not fetched yet are kept, `data:`
   * ones made the mailbox's by `own` (else their alt as text). `send`: only `cid:` pictures of `pictures` (the draft's).
   */
  for: 'save' | 'send'
  /** The Content-IDs a picture may name. */
  pictures: ReadonlySet<string>
  /** `save`: keeps a `data:` picture (its type and base64) and gives the `cid:` address its text writes, else undefined. */
  own?: (type: string, base64: string) => string | undefined
}

/**
 * A signature's HTML reduced to its own allow-list (task B; tags, attributes, CSS properties and addresses in the plan),
 * read tag by tag as `mailHtml` is, and what was removed, in words. Idempotent: cleaning its output changes nothing.
 */
export function cleanSignature(_html: string, _options: CleanOptions): CleanedSignature {
  throw new Error('cleanSignature is not built yet.')
}

/**
 * A draft's HTML split around its signature block (the last one): the text before and after it, and the block's id,
 * name and inside; `block` absent when it has none. Balanced on `<div>`s, never a pattern replaced in place.
 */
export function splitSignatureBlock(_html: string): { before: string; after: string; block?: { id: string; name: string; inner: string } } {
  throw new Error('splitSignatureBlock is not built yet.')
}

/**
 * v1's prefs brought to signatures, once: each mailbox's plain `signature` becomes `signatures: [{ id: 'v1', name:
 * 'Signature', html: textSignatureHtml(text) }]` and its default (none for an empty one), `signature` dropped. Prefs
 * already migrated come back as they are.
 */
export function migrateSignatures(_prefs: Prefs): Prefs {
  throw new Error('migrateSignatures is not built yet.')
}
