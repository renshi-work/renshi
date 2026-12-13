import { decodeEntities } from './items'
import type { MarkdownSource } from './types'

/**
 * Azure DevOps' Markdown fields. A rich text field is Markdown when the work item's `multilineFieldsFormat` says so (its
 * Markdown editor), else HTML. Azure DevOps keeps that Markdown HTML-escaped (`&quot;`, `&gt;`, even in code) and its
 * people mentions as `@<id>`; it shows each line break as one. `editableMarkdown` gives it to the item page's editor
 * (`@renshi/ui`'s RichTextEditor) as written, mentions by name and line breaks hard; `writeMarkdown` gives it back.
 */

/** A person mentioned: `@<6E1F…>`. */
const MENTION = /@<([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})>/gi
const FENCE = /^\s*(```|~~~)/

/** Whether a field of the work item is Markdown, by its `multilineFieldsFormat`. */
export const isMarkdown = (formats: unknown, ref: string) => /^markdown$/i.test(String((formats as Record<string, unknown> | undefined)?.[ref] ?? ''))

/** The ids of the people the Markdown mentions, lower case. */
export const mentionedIds = (markdown: string) => [...decodeEntities(markdown).matchAll(MENTION)].map((m) => m[1].toLowerCase())

/**
 * The Markdown as its editor reads it: each mention as `@Name` and who it is, for `writeMarkdown` (someone Azure DevOps
 * did not name is "someone", "someone 2"…: `@<id>` would read as an HTML tag), and each line ending in a hard break, as
 * Azure DevOps shows it.
 */
export function editableMarkdown(markdown: string, names: Map<string, string> = new Map()): MarkdownSource {
  const mentions = new Map<string, string>()
  const byId = new Map<string, string>()
  const text = decodeEntities(markdown).replace(MENTION, (_, id: string) => {
    const known = byId.get(id.toLowerCase())
    if (known) return `@${known}`
    let name = names.get(id.toLowerCase()) ?? 'someone'
    for (let n = 2; mentions.has(name) && mentions.get(name) !== id; n++) name = `${names.get(id.toLowerCase()) ?? 'someone'} ${n}`
    mentions.set(name, id)
    byId.set(id.toLowerCase(), name)
    return `@${name}`
  })
  return { text: hardBreaks(text), mentions: [...mentions] }
}

/** Each line of text (outside code) ending in a hard break, unless it ends one already. */
function hardBreaks(markdown: string): string {
  let code = false
  return markdown
    .split('\n')
    .map((line) => {
      const fence = FENCE.test(line)
      if (fence) code = !code
      if (code || fence || !line.trim() || / {2}$|\\$/.test(line)) return line
      return `${line.trimEnd()}  `
    })
    .join('\n')
}

/** What the editor holds, as Azure DevOps keeps it: each `@Name` it still has as the mention it was. */
export function writeMarkdown({ text, mentions }: MarkdownSource): string {
  // The longest names first: "@Ann Lee" before "@Ann".
  const sorted = [...mentions].sort((a, b) => b[0].length - a[0].length)
  return sorted.reduce((out, [name, id]) => out.replace(new RegExp(`@${literally(name)}(?![\\p{L}\\p{N}])`, 'gu'), `@<${id}>`), text)
}

/** Text that a RegExp matches as it is. */
const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

