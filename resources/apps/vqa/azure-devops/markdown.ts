import { decodeEntities } from './items'

/**
 * Azure DevOps' Markdown fields. A rich text field is Markdown when the work item's `multilineFieldsFormat` says so (its
 * Markdown editor), else HTML. Azure DevOps keeps that Markdown HTML-escaped (`&quot;`, `&gt;`, even in code) and its
 * people mentions as `@<id>`: `readMarkdown` gives it as written, mentions by name. A page draws it in parts
 * (`markdownParts`): a picture on its own line is Azure DevOps' attachment, fetched signed in between the text's parts,
 * and each line break stays one, as Azure DevOps shows it (plain Markdown would join the lines into one paragraph).
 */

/** A person mentioned: `@<6E1F…>`. */
const MENTION = /@<([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})>/gi
/** A picture: `![alt](address "title")`. */
const PICTURE = /!\[([^\]]*)\]\((\S+?)(?:\s+"[^"]*")?\)/g
const ALONE = new RegExp(`^\\s*${PICTURE.source}\\s*$`)
const FENCE = /^\s*(```|~~~)/

/** Whether a field of the work item is Markdown, by its `multilineFieldsFormat`. */
export const isMarkdown = (formats: unknown, ref: string) => /^markdown$/i.test(String((formats as Record<string, unknown> | undefined)?.[ref] ?? ''))

/** The ids of the people the Markdown mentions, lower case. */
export const mentionedIds = (markdown: string) => [...decodeEntities(markdown).matchAll(MENTION)].map((m) => m[1].toLowerCase())

/** The Markdown as written, each mention named from `names` (by lower-case id). */
export const readMarkdown = (markdown: string, names: Map<string, string> = new Map()) =>
  decodeEntities(markdown).replace(MENTION, (_, id: string) => `**@${names.get(id.toLowerCase()) ?? 'someone'}**`)

export type MarkdownPart = { markdown: string } | { picture: string; alt: string }

/**
 * The Markdown cut at the pictures on a line of their own (outside code); a picture within text becomes a link to it,
 * and a line ends in a hard break (two spaces) so that the next one starts below it.
 */
export function markdownParts(markdown: string): MarkdownPart[] {
  const parts: MarkdownPart[] = []
  let text: string[] = []
  let code = false
  const flush = () => {
    if (text.join('').trim()) parts.push({ markdown: text.join('\n') })
    text = []
  }
  for (const line of markdown.split('\n')) {
    const fence = FENCE.test(line)
    if (fence) code = !code
    const picture = !code && ALONE.exec(line)
    if (!picture) {
      const written = line.replace(PICTURE, (_, alt: string, address: string) => `[${alt.trim() || 'Picture'}](${address})`)
      text.push(code || fence ? line : written.trim() ? `${written.trimEnd()}  ` : written)
      continue
    }
    flush()
    parts.push({ picture: picture[2], alt: picture[1].trim() })
  }
  flush()
  return parts
}
