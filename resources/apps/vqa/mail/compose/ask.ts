import { splitQuotedText } from '../safe-html'
import { htmlText } from '../text'
import { FIRST_ACCOUNT, personLine, type Person, type Prefs } from '../types'

/**
 * What the writing help (`write`, SDK 1.6) is told besides the user's words: the subject, the message answered and the
 * reply so far, as plain text. Never the quoted history under them, nor a signature: the agent writes the new words only.
 * Pure, so `mail-compose.test.ts` reads it.
 */

/** The message answered: at most this much of its text. */
export const ANSWERED_MAX = 20_000
/** The reply around the caret or the selection. */
export const REPLY_MAX = 15_000
/** `WriteRequest.context`'s limit, all parts together (labels included). */
export const CONTEXT_MAX = 40_000

/** Where the usual clients start the quoted part of an HTML reply. */
const HTML_QUOTE_START = [
  /<div[^>]*class="[^"]*\bgmail_quote/i,
  /<blockquote[^>]*type="cite"/i,
  /<div[^>]*id="divRplyFwdMsg"/i,
  /<hr[^>]*>\s*<div[^>]*id="divRplyFwdMsg"/i,
  /<div[^>]*id="appendonsend"/i,
  /<div[^>]*class="[^"]*\bmoz-cite-prefix/i,
  /<div[^>]*class="[^"]*\byahoo_quoted/i,
  /<div[^>]*class="[^"]*\bprotonmail_quote/i,
  /<div[^>]*id="mail-editor-reference-message-container"/i
]

/** "-- " alone on a line (RFC 3676), and the phones' sign-offs: where a signature starts. */
const SIGNATURE_START = /^(?:-- ?|—{1,2}|_{3,}|Sent from my \w[\w ]*|Get Outlook for \w+)\s*$/

/** A message's own words as text: its HTML's (or text's) start, before the quoted history and its signature. */
export function ownText(body: { html?: string; text?: string }): string {
  let text: string
  if (body.text?.trim()) text = body.text
  else {
    let html = body.html ?? ''
    const cut = Math.min(...HTML_QUOTE_START.map((re) => html.search(re)).filter((i) => i > 0), html.length)
    html = html.slice(0, cut)
    text = htmlText(html)
  }
  return withoutSignature(splitQuotedText(text.replace(/\r\n?/g, '\n').trim()).text)
}

/** A text without the signature at its end (from its "-- " line), else as it is. */
export function withoutSignature(text: string, signature?: string): string {
  let out = text.replace(/\r\n?/g, '\n')
  const lines = out.split('\n')
  const at = lines.findIndex((line, i) => i > 0 && SIGNATURE_START.test(line))
  if (at > 0) out = lines.slice(0, at).join('\n')
  const own = signature?.replace(/\r\n?/g, '\n').trim()
  if (own) {
    const end = out.trimEnd()
    if (end.endsWith(own)) out = end.slice(0, end.length - own.length)
  }
  return out.trim()
}

/** At most `max` characters, cut at a word, said so. */
export function capText(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max - 2)
  const space = cut.lastIndexOf(' ')
  return `${space > 0 ? cut.slice(0, space) : cut} …`
}

/** The signature a draft of this mailbox gets (the first mailbox's in `prefs`, the others' in `prefs.accounts`). */
export function signatureOf(prefs: Pick<Prefs, 'signature' | 'accounts'>, account: string | undefined): string {
  // STUB (mail-signatures plan, task C): v1's text until the block replaces it.
  if (!account || account === FIRST_ACCOUNT) return prefs.signature ?? ''
  return prefs.accounts?.[account]?.signature ?? ''
}

export interface WriteContextInput {
  subject: string
  /** The message answered (none for a new message). */
  answered?: { from?: Person; at?: number; body: { html?: string; text?: string } }
  /** The draft's HTML as it is now. */
  reply?: string
  /** The user's signature, left out of the reply. */
  signature?: string
}

/**
 * `WriteRequest.context`: the subject, the message answered (its own words, ≤20,000 characters) and the reply so far
 * (without the signature), under 40,000 characters in all.
 */
export function writeContext({ subject, answered, reply, signature }: WriteContextInput, when: (at: number) => string = (at) => new Date(at).toUTCString()): { label: string; text: string }[] {
  const parts: { label: string; text: string }[] = []
  if (subject.trim()) parts.push({ label: 'Subject', text: capText(subject.trim(), 1_000) })
  if (answered) {
    const words = ownText(answered.body)
    if (words) {
      const label = `The email being answered${answered.from ? `, from ${personLine(answered.from)}` : ''}${answered.at != null ? `, ${when(answered.at)}` : ''}`
      parts.push({ label: capText(label, 200), text: capText(words, ANSWERED_MAX) })
    }
  }
  if (reply) {
    const words = withoutSignature(htmlText(reply), signature)
    if (words) parts.push({ label: 'The reply so far', text: capText(words, REPLY_MAX) })
  }
  // Within the limit whatever the labels: the last parts give way first.
  let total = 0
  return parts.flatMap((p) => {
    const room = CONTEXT_MAX - total - p.label.length
    if (room < 50) return []
    const text = capText(p.text, room)
    total += p.label.length + text.length
    return [{ label: p.label, text }]
  })
}
