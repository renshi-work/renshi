import type { Adf } from './types'

/** Atlassian's document format: as Markdown for chats, as words for snippets, and what a tester reads first in it. */

const children = (node: Adf) => node.content ?? []
const inline = (node: Adf): string => children(node).map(inlineText).join('')

function inlineText(node: Adf): string {
  const a = node.attrs ?? {}
  switch (node.type) {
    case 'text':
      return (node.marks ?? []).reduce(marked, node.text ?? '')
    case 'hardBreak':
      return '\n'
    case 'mention':
      return `@${String(a.text ?? 'someone').replace(/^@/, '')}`
    case 'emoji':
      return a.text ?? a.shortName ?? ''
    case 'status':
      return a.text ?? ''
    case 'date':
      return new Date(Number(a.timestamp)).toISOString().slice(0, 10)
    case 'inlineCard':
      return a.url ?? ''
    default:
      return inline(node)
  }
}

function marked(text: string, mark: { type: string; attrs?: Record<string, any> }): string {
  // Markdown's marks do not work around spaces.
  const around = (sign: string) => text.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_all, before, words, after) => (words ? `${before}${sign}${words}${sign}${after}` : text))
  if (mark.type === 'strong') return around('**')
  if (mark.type === 'em') return around('*')
  if (mark.type === 'strike') return around('~~')
  if (mark.type === 'code') return around('`')
  if (mark.type === 'link' && mark.attrs?.href && mark.attrs.href !== text) return `[${text}](${mark.attrs.href})`
  return text
}

const indent = (text: string, first: string) => first + text.replace(/\n(?=.)/g, `\n${' '.repeat(first.length)}`)
const quote = (text: string) => text.replace(/^/gm, '> ')
const blocks = (nodes: Adf[], between = '\n\n') => nodes.map(block).filter(Boolean).join(between)
const list = (node: Adf, sign: (item: Adf, n: number) => string) => children(node).map((item, n) => indent(blocks([item], '\n'), sign(item, n))).join('\n')

function block(node: Adf): string {
  const a = node.attrs ?? {}
  switch (node.type) {
    case 'heading':
      return `${'#'.repeat(a.level ?? 1)} ${inline(node)}`
    case 'bulletList':
      return list(node, () => '- ')
    case 'orderedList':
      return list(node, (_item, n) => `${(a.order ?? 1) + n}. `)
    case 'taskList':
      return list(node, (item) => (item.attrs?.state === 'DONE' ? '- [x] ' : '- [ ] '))
    case 'decisionList':
      return list(node, () => '- ')
    case 'listItem':
      return blocks(children(node), '\n')
    case 'codeBlock':
      return `\`\`\`${a.language ?? ''}\n${children(node).map((c) => c.text ?? '').join('')}\n\`\`\``
    case 'blockquote':
    case 'panel':
      return quote(blocks(children(node)))
    case 'expand':
    case 'nestedExpand':
      return [a.title && `**${a.title}**`, blocks(children(node))].filter(Boolean).join('\n\n')
    case 'rule':
      return '---'
    case 'table':
      return table(node)
    case 'media':
    case 'mediaInline':
      return `[File: ${a.alt ?? 'attached'}]`
    case 'blockCard':
    case 'embedCard':
      return a.url ?? ''
    case 'extension':
    case 'bodiedExtension':
    case 'inlineExtension':
      return blocks(children(node)) || '[Shown in Jira only]'
    case 'doc':
    case 'mediaSingle':
    case 'mediaGroup':
    case 'layoutSection':
    case 'layoutColumn':
      return blocks(children(node))
    default:
      // Paragraphs, and whatever Atlassian adds later.
      return inlineText(node).trim()
  }
}

function table(node: Adf): string {
  const rows = children(node).map((row) => children(row).map((cell) => blocks(children(cell), ' ').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|')))
  if (!rows.length) return ''
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`
  return [line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n')
}

export const adfToMarkdown = (doc: Adf | null): string => (doc ? block(doc) : '')

/** Every line of words in it, without any marks. */
export function adfLines(doc: Adf | null): string[] {
  if (!doc) return []
  if (children(doc).some((c) => c.type === 'text' || c.type === 'mention')) {
    return children(doc)
      .map((c) => (c.type === 'text' ? (c.text ?? '') : inlineText(c)))
      .join('')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  }
  return children(doc).flatMap(adfLines)
}

/** What someone typed, as a document: an empty line starts a paragraph, addresses become links. */
export function textToAdf(text: string): Adf & { version: number } {
  const words = (line: string): Adf[] =>
    line
      .split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)])/)
      .filter(Boolean)
      .map((part) => ({ type: 'text', text: part, ...(/^https?:\/\//.test(part) && { marks: [{ type: 'link', attrs: { href: part } }] }) }))
  const paragraphs = text.trim().split(/\n\s*\n/)
  return {
    type: 'doc',
    version: 1,
    content: paragraphs.map((p) => ({ type: 'paragraph', content: p.split('\n').flatMap((line, n) => [...(n ? [{ type: 'hardBreak' }] : []), ...words(line)]) }))
  }
}

export const mentions = (doc: Adf | null, accountId: string): boolean =>
  !!doc && ((doc.type === 'mention' && doc.attrs?.id === accountId) || children(doc).some((c) => mentions(c, accountId)))

// ---- what to check first ----

export type BriefKind = 'criteria' | 'steps'

/** How companies call it: a field's name or a heading. Jira has no standard one. */
export const BRIEF_NAMES: Record<BriefKind, RegExp> = {
  criteria: /accept\w* (criteria|criterion|tests?)|^a\.?c\.?$|definition of done|crit[eè]res? d['’]accept|akzeptanzkriteri/i,
  steps: /(steps|how) to (reproduce|repro)|^(steps|repro(duction)?( steps)?)$|[eé]tapes (de|pour) reprodu|reproduktion|schritte zu[mr]/i
}
/** Sections that belong with a bug's steps. */
const OUTCOME = /expected|actual|observed|attendu|obtenu|erwartet|tats[aä]chlich/i

/** The heading a block is: a real one, an unfolded section's title, or a line all in bold. */
function headingOf(node: Adf): { text: string; level: number } | undefined {
  const text = (value: string) => value.trim().replace(/\s*:$/, '')
  if (node.type === 'heading') return { text: text(adfLines(node).join(' ')), level: node.attrs?.level ?? 1 }
  if (node.type !== 'paragraph') return undefined
  const words = children(node).filter((c) => c.type !== 'hardBreak' && c.text?.trim() !== '')
  if (!words.length || !words.every((c) => c.type === 'text' && c.marks?.some((m) => m.type === 'strong'))) return undefined
  return { text: text(words.map((c) => c.text).join('')), level: 7 }
}

/** The section of a description that holds it, and the description without it. */
export function sectionOf(doc: Adf | null, kind: BriefKind): { body: Adf; rest: Adf | null } | undefined {
  const nodes = doc ? children(doc) : []
  const names = BRIEF_NAMES[kind]
  for (const [start, node] of nodes.entries()) {
    const folded = node.type === 'expand' && names.test(node.attrs?.title ?? '')
    const heading = headingOf(node)
    if (!folded && !(heading && names.test(heading.text))) continue
    let end = start + 1
    if (!folded) {
      const ends = (next: Adf) => {
        const h = headingOf(next)
        return !!h && h.level <= heading!.level && !(kind === 'steps' && OUTCOME.test(h.text))
      }
      while (end < nodes.length && !ends(nodes[end])) end++
    }
    const content = folded ? children(node) : nodes.slice(start + 1, end)
    if (!content.length) continue
    const rest = [...nodes.slice(0, start), ...nodes.slice(end)]
    return { body: { type: 'doc', content }, rest: rest.length ? { ...doc!, content: rest } : null }
  }
  return undefined
}

// ---- search ----

/** The line that holds most of the words, cut around the first of them. */
export function matchingLine(lines: string[], words: string[]): string | undefined {
  const at = (line: string, word: string) => line.toLowerCase().indexOf(word)
  const score = (line: string) => words.filter((w) => at(line, w) >= 0).length
  const best = lines.reduce<string | undefined>((found, line) => (score(line) > (found ? score(found) : 0) ? line : found), undefined)
  if (!best) return undefined
  const first = Math.min(...words.map((w) => at(best, w)).filter((n) => n >= 0))
  const start = first > 60 ? best.lastIndexOf(' ', first - 30) + 1 : 0
  return `${start ? '…' : ''}${shorten(best.slice(start), 160)}`
}

export const shorten = (text: string, length: number) => (text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text)
