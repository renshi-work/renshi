import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { matchAppLink, type AppManifest, type PlainValues } from '../../shared'

/** How much of an answer is read (a list of a thousand issues names its first ones), and how many links come out. */
const MAX_TEXT = 200_000
const MAX_LINKS = 50
/** The longest address looked at, in characters: no item's is longer. */
const MAX_ADDRESS = 2_000

/** An address up to what ends it in prose, Markdown, HTML or JSON; a comma only when another address follows. */
const ADDRESS = /https?:\/\/(?:(?!,https?:)[^\s"'`<>\\[\]{}|^])+/gi

/** Without the punctuation after it: a sentence's, Markdown's emphasis, the `)` that closes `[ENG-1](…)`. */
function trimmed(address: string): string {
  let end = address.length
  // How many `)` have no `(` before them.
  let extra = address.split(')').length - address.split('(').length
  for (; end > 0; end--) {
    const last = address[end - 1]
    if ('.,;:!?*_~'.includes(last)) continue
    if (last !== ')' || extra <= 0) break
    extra--
  }
  return address.slice(0, end)
}

/** The addresses in a text that are an item the app shows (its manifest's `pages`), each once, at most `max`. */
export function itemLinks(text: string, pages: AppManifest['pages'], values: PlainValues, max = MAX_LINKS): string[] {
  if (!pages?.length) return []
  const cut = text.length > MAX_TEXT
  // JSON in a text: "https:\/\/linear.app\/acme", "?id=1&x=2".
  const read = (cut ? text.slice(0, MAX_TEXT) : text).replaceAll('\\/', '/').replaceAll('\\u0026', '&')
  const links = new Set<string>()
  const seen = new Set<string>()
  for (const found of read.matchAll(ADDRESS)) {
    // Cut in its middle, ENG-123 would read as ENG-12.
    if (cut && found.index + found[0].length === read.length) break
    if (found[0].length > MAX_ADDRESS) continue
    const address = trimmed(found[0])
    if (seen.has(address)) continue
    seen.add(address)
    if (matchAppLink(pages, address, values)) links.add(address)
    if (links.size === max) break
  }
  return [...links]
}

/** The app's items a tool's answer names by address: in its texts, else in its structured content. */
export function answerLinks(answer: Pick<CallToolResult, 'content' | 'structuredContent'>, pages: AppManifest['pages'], values: PlainValues): string[] {
  if (!pages?.some((page) => page.url)) return []
  const texts = (answer.content ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : []))
  const links = itemLinks(texts.join('\n'), pages, values)
  return links.length || !answer.structuredContent ? links : itemLinks(JSON.stringify(answer.structuredContent), pages, values)
}
