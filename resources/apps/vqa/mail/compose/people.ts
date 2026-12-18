import { splitSignatureBlock } from '../signature'
import { personName, SIGNATURE_BLOCK_ATTRIBUTE, type Draft, type Person } from '../types'

/**
 * Writing's pure parts: the people typed or pasted in a recipients row, what Send refuses, the attachment a text
 * mentions. Imports nothing of the browser, so `src/features/apps/main/server/mail-compose.test.ts` runs them in Node.
 */

/** The same rule as the server's `draftProblem`. */
const ADDRESS = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]+$/

export const isAddress = (address: string) => ADDRESS.test(address)

export const samePerson = (a: Person, b: Person) => a.address.toLowerCase() === b.address.toLowerCase()

/** `list` with `more` after it, each address once. */
export function withPeople(list: Person[], more: Person[]): Person[] {
  const out = [...list]
  for (const p of more) if (!out.some((q) => samePerson(p, q))) out.push(p)
  return out
}

/** One person as written: `Name <address>`, `"Name" <address>`, `address` or `mailto:address`. */
export function personOf(raw: string): Person | undefined {
  const text = raw.trim()
  if (!text) return undefined
  const angled = /^(.*?)<([^<>]*)>\s*$/.exec(text)
  if (angled) {
    const address = angled[2].trim().replace(/^mailto:/i, '')
    const name = angled[1].trim().replace(/^"(.*)"$/, '$1').trim()
    if (!address) return name ? { address: name } : undefined
    return { address, ...(name && name !== address && { name }) }
  }
  return { address: text.replace(/^mailto:/i, '').replace(/^"(.*)"$/, '$1') }
}

/**
 * The people a line holds, as a paste brings them: separated by commas, semicolons or new lines (not inside quotes or
 * angle brackets), or by spaces when every part is an address ("a@x.example b@y.example").
 */
export function parsePeople(text: string): Person[] {
  const parts: string[] = []
  let current = ''
  let quoted = false
  let angled = false
  for (const c of text) {
    if (c === '"') quoted = !quoted
    else if (c === '<' && !quoted) angled = true
    else if (c === '>' && !quoted) angled = false
    if (!quoted && !angled && (c === ',' || c === ';' || c === '\n' || c === '\r')) {
      parts.push(current)
      current = ''
    } else current += c
  }
  parts.push(current)
  return parts.flatMap((part) => {
    const words = part.trim().split(/\s+/)
    if (words.length > 1 && !/[<"]/.test(part) && words.every((w) => w.includes('@'))) return words.map((w) => personOf(w)!)
    const p = personOf(part)
    return p ? [p] : []
  })
}

export type Row = 'to' | 'cc' | 'bcc'
export const ROWS: Row[] = ['to', 'cc', 'bcc']

/** What keeps a draft from going, by row, as said under it; undefined when it can go. */
export function problemsOf(draft: Pick<Draft, Row>): Partial<Record<Row, string>> | undefined {
  const out: Partial<Record<Row, string>> = {}
  for (const row of ROWS) {
    const bad = draft[row].find((p) => !isAddress(p.address))
    if (bad) out[row] = `“${bad.address}” is not an email address`
  }
  if (!ROWS.some((row) => draft[row].length)) out.to = 'Add a recipient'
  return Object.keys(out).length ? out : undefined
}

/** HTML's words, without its tags. */
export function wordsOf(html: string): string {
  return html
    .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * A draft's HTML without its signature block (`signature.ts` `splitSignatureBlock`): the user's own words, and the
 * quote's, around it. As it is when it holds none.
 */
export function withoutSignatureBlock(html: string): string {
  if (!html.includes(SIGNATURE_BLOCK_ATTRIBUTE)) return html
  const { before, after, block } = splitSignatureBlock(html)
  return block ? before + after : html
}

/** The text says something is attached ("the report is attached", "see the attachment"); its signature is not read. */
export function mentionsAttachment(html: string): boolean {
  return /\b(attached|attaching|attachments?|enclosed)\b/i.test(wordsOf(withoutSignatureBlock(html)))
}

/** "1.2 MB", "340 KB". */
export function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

/** "Aleksandra" of "Aleksandra Wiśniewska-Kowalczyk", for "to Aleksandra". */
export const firstName = (p: Person) => personName(p).split(/\s+/)[0]
