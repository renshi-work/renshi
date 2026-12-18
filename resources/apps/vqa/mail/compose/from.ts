import { escapeHtml } from '../text'
import { mailboxLabel, type AccountId, type AccountView } from '../types'

/**
 * A new message's From (several mailboxes): the menu's choices, and the signature that follows the mailbox picked. Pure,
 * so `mail-compose.test.ts` reads it.
 */

export interface FromChoice {
  id: AccountId
  /** Its name in Mail ("Work"), else its address (`mailboxLabel`); the address beside it when they differ. */
  label: string
  address: string
  /** Its name in Mail, for its initial. */
  mailboxName?: string
  /** Its initial's colour, 0–7. */
  color: number
  /** It cannot send: its password was refused. */
  disabled: boolean
  /** Why it is disabled, said beside it. */
  note?: string
}

/** The menu's mailboxes, as `accountsView` lists them; none when there is only one (no From row then). */
export function fromChoices(accounts: AccountView[]): FromChoice[] {
  if (accounts.length < 2) return []
  return accounts.map((a) => ({
    id: a.id,
    label: mailboxLabel(a),
    address: a.address,
    ...(a.mailboxName && { mailboxName: a.mailboxName }),
    color: a.color,
    disabled: a.state === 'refused',
    ...(a.state === 'refused' && { note: 'Password refused' })
  }))
}

/** A character as the editor or the server may have written it in HTML. */
const CHAR: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '(?:"|&quot;|&#34;)', "'": "(?:'|&#39;|&apos;|&#x27;)" }

/** A signature as it is found in a draft's HTML: its lines joined by `<br>`, however the editor escaped it. */
function signaturePattern(signature: string): RegExp {
  const lines = signature
    .trim()
    .split(/\r?\n/)
    .map((line) => [...line].map((c) => CHAR[c] ?? c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(''))
  return new RegExp(lines.join('\\s*<br\\s*/?>\\s*'), 'g')
}

/** A signature as the server writes it at a draft's start. */
const signatureHtml = (signature: string) => `<p></p><p class="signature">${escapeHtml(signature.trim()).replace(/\n/g, '<br>')}</p>`

/**
 * The draft's HTML with the old mailbox's signature (its last occurrence) changed to the new one's. Without the old one
 * in it, the new one is added at the end; an empty new one removes the old.
 */
export function swapSignature(html: string, from: string, to: string): string {
  const next = to.trim() ? escapeHtml(to.trim()).replace(/\n/g, '<br>') : ''
  if (from.trim()) {
    const matches = [...html.matchAll(signaturePattern(from))]
    const last = matches.at(-1)
    if (last?.index != null) {
      const out = html.slice(0, last.index) + next + html.slice(last.index + last[0].length)
      // An emptied paragraph goes with it.
      return next ? out : out.replace(/<p(?:\s[^>]*)?>\s*<\/p>\s*$/, '').replace(/<p><\/p>\s*$/, '')
    }
  }
  return next ? html + signatureHtml(to) : html
}
