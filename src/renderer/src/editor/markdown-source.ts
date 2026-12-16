import type { Editor, JSONContent } from '@tiptap/react'
import type { MarkdownManager } from '@tiptap/markdown'
import type { Node as PmNode } from '@tiptap/pm/model'
import { diffArrays } from 'diff'
import { mergeEdit } from './markdown-merge'

/*
 * Saving markdown without reformatting it. The editor reads a file into a document and can write that document, but its
 * markdown is its own: indentation, escapes, list markers and references change, and what it has no node for (HTML
 * comments, reference definitions) is gone. So the text as it was read is kept, cut into its blocks, each with the
 * nodes it became; a save copies the blocks whose nodes are still in the document and writes only the others.
 */

export interface MarkdownSource {
  /** The text of `doc`, an edited state of the document that was opened: the text itself when nothing differs. */
  save: (doc: PmNode) => string
}

type Manager = Pick<MarkdownManager, 'parse' | 'serialize' | 'instance'>

/** A block of the text, blank lines around it left out. */
interface Block {
  from: number
  to: number
  /** The nodes it became: none for what the editor has no node for, several for a list of bullets and checkboxes. */
  nodes: PmNode[]
}

/** A block of the text being saved. */
interface Part {
  /** The blank lines before it. */
  gap: string
  text: string
  nodes: PmNode[]
  /** Its place in the text that was read, or of what it takes the place of. */
  at: number
  /** It is the text that was read. */
  copied?: boolean
  /** Beside something that changed: the blank lines around it have to be checked. */
  touched: boolean
}

const PARAGRAPH = '\n\n'
const BLANK_LINE = /\n[ \t]*\n/
const COMMENT = /<!--[^]*?-->/g

/** Where the block ends once the blank lines after it are left out. */
function endOfBlock(raw: string): number {
  let end = raw.length
  while (end > 0 && ' \t\n'.includes(raw[end - 1])) end--
  return end
}

/** The editor writes lists with `-`: the marker of `source`, as another one starts a new list. */
const withMarkerOf = (source: string, markdown: string) => {
  const marker = /^[ \t>]*([*+-])[ \t]/m.exec(source)?.[1] ?? '-'
  return marker === '-' ? markdown : markdown.replace(/^([ \t>]*)- /gm, `$1${marker} `)
}

/** Line breaks as `source` writes them when it does with `<br>`: the line break after one is not one more, which the merge would take for it. */
const withBreaksOf = (source: string, markdown: string) => {
  const tag = /<br\s*\/?>/i.exec(source)?.[0]
  return tag ? markdown.replace(/ {2}\n/g, tag) : markdown
}

/** Tables without the spaces that align their columns: one wider cell would count as a change of every row. */
const unpadded = (markdown: string) =>
  markdown.replace(/^[ \t>]*\|.*\|$/gm, (row) => row.replace(/ {2,}(?=\S)/g, (spaces, at: number) => (row.slice(0, at).includes('|') ? ' ' : spaces)).replace(/-{4,}(?=[ :]*\|)/g, '---'))

const isBlank = (node: PmNode) => node.type.name === 'paragraph' && node.content.size === 0
const withoutEnd = (nodes: readonly PmNode[]) => nodes.slice(0, nodes.findLastIndex((n) => !isBlank(n)) + 1)

/**
 * A block as it can be written: a heading (made from a paragraph) on one line, where markdown ends it, and no line break
 * left at the edge of a paragraph (split there), which would cut it from its list marker.
 */
function writable(node: JSONContent): JSONContent {
  if (!node.content || (node.type !== 'paragraph' && node.type !== 'heading')) return node.content ? { ...node, content: node.content.map(writable) } : node
  const last = node.content.length - 1
  const content = node.content.map((child, i) => {
    if (!child.text) return child
    let text = node.type === 'heading' ? child.text.replace(/\s*\n\s*/g, ' ') : child.text
    if (i === 0) text = text.replace(/^\s*\n\s*/, '')
    if (i === last) text = text.replace(/\s*\n\s*$/, '')
    return { ...child, text }
  })
  return { ...node, content: content.filter((child) => child.text !== '') }
}

/**
 * The editor shows some entities as they are written (`&nbsp;`) and would write them as that text (`&amp;nbsp;`): those of
 * `source` stay entities, unless it has the text too.
 */
function withEntitiesOf(source: string, markdown: string): string {
  const written = new Set(source.match(/&(?!amp;)(?:#\w+|[a-z]\w*);/gi) ?? [])
  if (!written.size) return markdown
  return markdown.replace(/&amp;((?:#\w+|[a-z]\w*);)/gi, (text, name: string) => (written.has(`&${name}`) && !source.includes(text) ? `&${name}` : text))
}

const marksOf = (node: PmNode) => JSON.stringify(node.marks.map((m) => [m.type.name, m.attrs]))
// Around JSON, whose strings never hold a control character: no two nodes give the same key.
const keyOf = (node: PmNode, content: string[]) => `${node.type.name}${JSON.stringify(node.attrs)}${marksOf(node)}\u0001${content.join('\u0002')}\u0003`

/** Nodes never change, and an edited document shares the ones it did not touch: each is read once. */
const keys = new WeakMap<PmNode, string>()

/** A node as a string: text in pieces reads as text in one (an edit joins them). */
function canonical(node: PmNode): string {
  const cached = keys.get(node)
  if (cached !== undefined) return cached
  const content: string[] = []
  let run = { marks: '', text: '' }
  const endRun = () => {
    if (run.text) content.push(run.marks + JSON.stringify(run.text))
    run = { marks: '', text: '' }
  }
  node.forEach((child) => {
    const marks = marksOf(child)
    if (!child.isText || marks !== run.marks) endRun()
    if (child.isText) run = { marks, text: run.text + child.text }
    else content.push(canonical(child))
  })
  endRun()
  const key = keyOf(node, content)
  keys.set(node, key)
  return key
}

/**
 * What a node says once written and read again: markdown keeps no space around a paragraph nor a line break, one between
 * words, and puts a mark's delimiters against its first and last word.
 */
function says(node: PmNode): string {
  if (!node.childCount || node.type.spec.code) return canonical(node)
  if (!node.isTextblock) return keyOf(node, node.children.map(says))
  const words: string[] = []
  let lineStart = false
  node.forEach((child) => {
    if (!child.isText) {
      if (child.type.name === 'hardBreak' && words.at(-1) === ' ') words.pop()
      lineStart = child.type.name === 'hardBreak'
      return void words.push(canonical(child))
    }
    const marks = marksOf(child)
    for (const word of child.text!.split(/(\s+)/)) {
      if (word.trim()) {
        words.push(marks + JSON.stringify(word))
        lineStart = false
      } else if (word && words.length && !lineStart && words.at(-1) !== ' ') words.push(' ')
    }
  })
  if (words.at(-1) === ' ') words.pop()
  return keyOf(node, words)
}

const sameNodes = (a: PmNode[], b: PmNode[]) => a.length === b.length && a.every((n, i) => n === b[i] || canonical(n) === canonical(b[i]))

/** The editor's document as the text it was given, to call right after `text` was put in it. */
export function openedMarkdown(editor: Editor, text: string): MarkdownSource {
  return markdownSource(editor.markdown!, text, editor.state.doc)
}

/** What the editor is not given of a file: YAML front matter, a byte order mark. Put back as it was on save. */
export function splitFrontMatter(text: string): { frontMatter: string; body: string } {
  const frontMatter = /^\uFEFF?(?:---\r?\n[^]*?\r?\n---[ \t]*(?:\r?\n|$))?/.exec(text)![0]
  return { frontMatter, body: text.slice(frontMatter.length) }
}

export function joinFrontMatter(frontMatter: string, body: string): string {
  // Front matter that was the whole file may end without a line break.
  const apart = body && frontMatter.trimEnd().endsWith('---') && !frontMatter.endsWith('\n')
  return frontMatter + (apart ? (frontMatter.includes('\r\n') ? '\r\n' : '\n') : '') + body
}

/**
 * `text` is what the editor was given, `opened` its document right after (the editor changes some by itself: a ragged
 * table is completed, an empty line is added at the end). Both must be of the same moment.
 */
export function markdownSource(manager: Manager, text: string, opened: PmNode): MarkdownSource {
  let reading: Reading | null = null
  return {
    save(doc) {
      if (doc === opened) return text
      reading ??= new Reading(manager, text, opened)
      return reading.save(doc)
    }
  }
}

/** The text as it was read, block by block. Made at the first edit. */
class Reading {
  /** The text with `\n` at the end of every line, as the parser sees it: `from` and `to` are places in this one. */
  private readonly lines: string
  private readonly eol: string
  private readonly places: number[] | null
  private readonly blocks: Block[]
  /** The reference definitions, which a block is read with: TipTap reads a numbered list with those above it only. */
  private definitions: { at: number; text: string }[] = []

  constructor(
    private readonly manager: Manager,
    private readonly text: string,
    private readonly opened: PmNode
  ) {
    this.lines = text.replace(/\r\n|\r/g, '\n')
    this.eol = (text.match(/\r\n/g)?.length ?? 0) * 2 > (this.lines.match(/\n/g)?.length ?? 0) ? '\r\n' : '\n'
    this.places = this.lines.length === text.length ? null : placesIn(text)
    this.blocks = this.matchOpened(this.read())
  }

  // ---- reading -----------------------------------------------------------------------------

  private read(): Block[] {
    const { Lexer, defaults } = this.manager.instance
    const lexer = new Lexer(defaults)
    const tokens = lexer.lex(this.lines)
    const raws: { raw: string; at: number; defines: boolean }[] = []
    let at = 0
    const add = (raw: string, defines: boolean) => {
      raws.push({ raw, at, defines })
      at += raw.length
    }
    // A definition given twice is in no token.
    const repeated = () => lexer.options.tokenizer?.def(this.lines.slice(at))?.raw
    for (const { raw, type } of tokens) {
      for (let skipped; !this.lines.startsWith(raw, at) && (skipped = repeated()); ) add(skipped, true)
      // Never seen. The tokens' places are then unknown, and the text is one block.
      if (!this.lines.startsWith(raw, at)) return [{ from: 0, to: endOfBlock(this.lines), nodes: this.children(this.opened) }]
      add(raw, type === 'def')
    }
    for (let skipped; at < this.lines.length && (skipped = repeated()); ) add(skipped, true)

    this.definitions = Object.entries(tokens.links).map(([tag, { href, title }]) => ({
      at: tokens.find((t) => t.type === 'def' && t.tag === tag) ? raws.find((r) => r.defines && lexer.options.tokenizer?.def(r.raw)?.tag === tag)!.at : Infinity,
      text: `[${tag}]: <${href ?? ''}>${title ? ` "${title.replace(/"/g, '\\"')}"` : ''}`
    }))
    const blocks: Block[] = []
    for (const { raw, at, defines } of raws) {
      const end = endOfBlock(raw)
      if (!end) continue
      const from = at + (/^(?:[ \t]*\n)*/.exec(raw)?.[0].length ?? 0)
      const nodes = defines ? [] : (this.parse(this.lines.slice(from, at + end), from) ?? [])
      blocks.push(...this.blankLines(blocks.at(-1)?.to ?? null, from), { from, to: at + end, nodes })
    }
    return blocks
  }

  /** Several blank lines show as empty lines in the editor: a block too, whose source is what is left of them. */
  private blankLines(after: number | null, before: number): Block[] {
    const gap = this.lines.slice(after ?? 0, before)
    if (!gap.includes(PARAGRAPH)) return []
    const nodes = this.parse(`${after === null ? '' : 'x'}${gap}x`, null)?.filter(isBlank) ?? []
    if (!nodes.length) return []
    const from = (after ?? 0) + (after === null || !gap.startsWith(PARAGRAPH) ? 0 : PARAGRAPH.length)
    return [{ from, to: Math.max(from, before - (gap.endsWith(PARAGRAPH) ? PARAGRAPH.length : 0)), nodes }]
  }

  /** The blocks with the nodes they have in the document that was opened. */
  private matchOpened(blocks: Block[]): Block[] {
    // Empty lines at the end are the editor's or of no account: the end of the text stays as it is.
    for (let i = blocks.length - 1; i >= 0 && blocks[i].nodes.every(isBlank); i--) blocks[i].nodes = []
    const nodes = this.children(this.opened)
    const read = blocks.flatMap((b) => b.nodes)
    if (sameNodes(read, nodes)) return blocks
    // The editor completed some (a ragged table): one for one, they are the same blocks.
    if (read.length === nodes.length && read.every((n, i) => n.type === nodes[i].type)) {
      let at = 0
      return blocks.map((b) => ({ ...b, nodes: nodes.slice(at, (at += b.nodes.length)) }))
    }
    // What cannot be told apart is one block, between the ones that can.
    const matches = (b: Block, from: number) => from >= 0 && sameNodes(b.nodes, nodes.slice(from, from + b.nodes.length))
    let start = 0
    let first = 0
    while (start < blocks.length && matches(blocks[start], first)) first += blocks[start++].nodes.length
    let end = blocks.length
    let last = nodes.length
    while (end > start && last - blocks[end - 1].nodes.length >= first && matches(blocks[end - 1], last - blocks[end - 1].nodes.length)) last -= blocks[--end].nodes.length
    const from = blocks[start]?.from ?? endOfBlock(this.lines)
    const middle = { from, to: end > start ? blocks[end - 1].to : from, nodes: nodes.slice(first, last) }
    return [...blocks.slice(0, start), middle, ...blocks.slice(end)]
  }

  /** The document's blocks, without the empty lines at its end. */
  private children(doc: PmNode): PmNode[] {
    return withoutEnd(doc.children)
  }

  /**
   * What a piece of markdown means at a place of the text (null: without its definitions): its nodes, or null when the
   * schema has no place for them.
   */
  private parse(markdown: string, at: number | null): PmNode[] | null {
    const defined = (above: boolean) => (at === null ? [] : this.definitions.filter((d) => d.at < at === above).map((d) => d.text))
    try {
      const { content = [] } = this.manager.parse([defined(true).join('\n'), markdown, defined(false).join('\n')].filter(Boolean).join(PARAGRAPH))
      return content.map((node) => this.opened.type.schema.nodeFromJSON(node))
    } catch {
      return null
    }
  }

  // ---- writing -----------------------------------------------------------------------------

  save(doc: PmNode): string {
    const now = this.children(doc)
    if (sameNodes(this.blocks.flatMap((b) => b.nodes), now)) return this.text
    const parts = this.arrange(now)
    for (let i = 1; i < parts.length; i++) if (parts[i - 1].touched || parts[i].touched) this.separate(parts[i - 1], parts[i])
    const written = (lines: string) => (this.eol === '\n' ? lines : lines.replace(/\n/g, this.eol))
    const end = this.blocks.at(-1)?.to ?? 0
    const body = parts.map((p) => {
      const text = p.copied ? this.copy(p.at, p.at + p.text.length) : written(p.text)
      // The blank lines before a copied block are copied with it when they are its own.
      const own = p.copied && this.lines.startsWith(p.gap, p.at - p.gap.length)
      return (own ? this.copy(p.at - p.gap.length, p.at) : written(p.gap)) + text
    })
    return body.join('') + this.copy(end, this.lines.length)
  }

  private copy(from: number, to: number): string {
    return this.places ? this.text.slice(this.places[from], this.places[to]) : this.lines.slice(from, to)
  }

  /** The document's blocks in order: copied where they are unchanged, written where they are not. */
  private arrange(now: PmNode[]): Part[] {
    const { blocks } = this
    const places = placesOf(blocks.flatMap((b) => b.nodes).map(canonical), now.map(canonical))
    const parts: Part[] = []
    // Blocks gone from their place, which may be in another.
    const moved = new Map<string, Part>()
    // The first block keeps what is above it, whichever it now is.
    const top = this.lines.slice(0, blocks[0]?.from ?? 0)
    const gapOf = (i: number) => (!parts.length ? top : i > 0 ? this.lines.slice(blocks[i - 1].to, blocks[i].from) : PARAGRAPH)
    const copied = (i: number, touched = false): Part => ({
      gap: gapOf(i),
      text: this.lines.slice(blocks[i].from, blocks[i].to),
      nodes: blocks[i].nodes,
      at: blocks[i].from,
      copied: true,
      touched
    })

    // The unchanged blocks, with where they are in the document.
    const kept: { block: number; at: number }[] = []
    let node = 0
    blocks.forEach(({ nodes }, block) => {
      const at = places[node]
      if (nodes.length && at >= 0 && nodes.every((_, i) => places[node + i] === at + i)) kept.push({ block, at })
      else if (nodes.length === 1 && !isBlank(nodes[0])) moved.set(canonical(nodes[0]), copied(block, true))
      node += nodes.length
    })

    let block = 0
    let at = 0
    for (const next of [...kept, { block: blocks.length, at: now.length }]) {
      const between = Array.from({ length: next.block - block }, (_, i) => block + i)
      const nodes = now.slice(at, next.at)
      const shown = between.filter((i) => this.shows(blocks[i]))
      const changed = nodes.length > 0 || shown.length > 0
      const write = (part: Omit<Part, 'touched'>) => parts.push({ ...part, touched: true })
      const insert = () => this.write(nodes, moved, blocks[block]?.from ?? this.lines.length).forEach((p) => write({ ...p, gap: parts.length ? PARAGRAPH : top }))

      if (!changed) between.forEach((i) => parts.push(copied(i)))
      else if (!shown.length) {
        // New blocks go right after the one before them; at the top, under what the editor does not show.
        const first = !parts.length
        if (!first) insert()
        between.forEach((i) => parts.push(copied(i, true)))
        if (first) insert()
      } else if (!nodes.length || (shown.length === nodes.length && shown.every((i) => blocks[i].nodes.length === 1))) {
        // One for one, or all removed.
        for (const i of between) {
          const index = shown.indexOf(i)
          if (index < 0) parts.push(copied(i, true))
          else if (nodes.length) write({ gap: copied(i).gap, ...this.rewrite(i, i, [nodes[index]]) })
        }
      } else {
        for (const i of between) {
          if (i < shown[0] || i > shown[shown.length - 1]) parts.push(copied(i, true))
          else if (i === shown[0]) write({ gap: copied(i).gap, ...this.rewrite(i, shown[shown.length - 1], nodes) })
        }
      }
      if (next.block < blocks.length) parts.push(copied(next.block, changed))
      block = next.block + 1
      at = next.at + (blocks[next.block]?.nodes.length ?? 0)
    }
    return parts
  }

  /** Whether the editor shows something of a block; else it stays, whatever is done around it. */
  private shows({ from, to, nodes }: Block): boolean {
    if (!nodes.length) return false
    const source = this.lines.slice(from, to).trim()
    return !nodes.every(isBlank) || source === '' || source === '&nbsp;'
  }

  /** The blocks `first` to `last` as `nodes` now are: their own text with the edit made in it, when that can be told. */
  private rewrite(first: number, last: number, nodes: PmNode[]): Omit<Part, 'gap' | 'touched'> {
    const { blocks } = this
    const source = this.lines.slice(blocks[first].from, blocks[last].to)
    const edited = withEntitiesOf(source, this.serialize(nodes))
    const before = blocks.slice(first, last + 1).flatMap((b) => b.nodes)
    // What the editor does not show stays, after the rest if need be.
    const unseen = blocks.slice(first, last + 1).flatMap((block) => {
      const text = this.lines.slice(block.from, block.to)
      return this.shows(block) ? (text.match(COMMENT) ?? []).filter((comment) => !block.nodes.some((n) => n.textContent.includes(comment))) : [text]
    })
    if (source && edited && !nodes.every(isBlank)) {
      const at = blocks[first].from
      const said = (read: PmNode[] | null) => read && withoutEnd(read).map(says).join('')
      const wanted = [said(nodes), said(this.parse(edited, at))]
      const right = (text: string) => {
        const read = unseen.every((piece) => text.includes(piece)) && said(this.parse(text, at))
        return !!read && wanted.includes(read)
      }
      const [was, now] = [withEntitiesOf(source, this.serialize(before)), edited].map((markdown) => withMarkerOf(source, markdown))
      // The last one a merge gives is the edited lines as the editor writes them: only once nothing better is right.
      const tries = [mergeEdit(unpadded(was), source, unpadded(now))]
      if (withBreaksOf(source, was) !== was) tries.push(mergeEdit(withBreaksOf(source, was), source, withBreaksOf(source, now)))
      const merged = [...tries.flatMap((found) => found.slice(0, -1)), ...tries.map((found) => found[found.length - 1])].find(right) ?? [...mergeEdit(was, source, now), now].find(right)
      if (merged !== undefined) return { text: merged, nodes, at }
    }
    return { text: [edited, ...unseen].join(PARAGRAPH), nodes, at: blocks[first].from }
  }

  /** New blocks: moved ones with the text they had, the others as the editor writes them. */
  private write(nodes: PmNode[], moved: Map<string, Part>, at: number): Omit<Part, 'gap' | 'touched'>[] {
    const parts: Omit<Part, 'gap' | 'touched'>[] = []
    let run: PmNode[] = []
    const flush = () => {
      if (run.length) parts.push({ text: this.serialize(run), nodes: run, at })
      run = []
    }
    for (const node of nodes) {
      const was = moved.get(canonical(node))
      if (!was) run.push(node)
      else {
        flush()
        moved.delete(canonical(node))
        parts.push({ text: was.text, nodes: was.nodes, at: was.at, copied: true })
      }
    }
    flush()
    return parts
  }

  private serialize(nodes: PmNode[]): string {
    // Empty lines alone are blank lines (the editor's serializer writes none, or `&nbsp;`).
    if (nodes.every(isBlank)) return PARAGRAPH.repeat(Math.max(nodes.length - 1, 0))
    return this.manager.serialize({ type: 'doc', content: nodes.map((n) => writable(n.toJSON() as JSONContent)) }).replace(/\n+$/, '')
  }

  /** Enough between two blocks that each still reads as it does alone. */
  private separate(before: Part, after: Part) {
    const blank = [before, after].some((p) => p.nodes.length > 0 && p.nodes.every(isBlank) && !p.text.trim())
    if (blank) {
      if (!after.gap.includes(PARAGRAPH)) after.gap = PARAGRAPH
      return
    }
    const read = (text: string) => (this.parse(text, after.at) ?? []).filter((n) => !isBlank(n))
    const alone = read(before.text)
    const apart = () => sameNodes(read(before.text + after.gap + after.text), [...alone, ...read(after.text)])
    if (apart()) return
    if (!BLANK_LINE.test(after.gap)) {
      after.gap = PARAGRAPH
      if (apart()) return
    }
    if (!after.copied || !after.nodes.length) return
    const { text } = after
    Object.assign(after, { text: this.serialize(after.nodes), copied: false })
    if (!apart()) Object.assign(after, { text, copied: true })
  }
}

/** For each key of `before`, its place in `after`, or -1. */
function placesOf(before: string[], after: string[]): number[] {
  const places: number[] = []
  let at = 0
  for (const part of diffArrays(before, after)) {
    if (part.added) at += part.value.length
    else part.value.forEach(() => places.push(part.removed ? -1 : at++))
  }
  return places
}

/** For each place of `text` once its line ends are `\n`, the place in `text`. */
function placesIn(text: string): number[] {
  const places: number[] = []
  for (let i = 0; i < text.length; i++) {
    places.push(i)
    if (text[i] === '\r' && text[i + 1] === '\n') i++
  }
  places.push(text.length)
  return places
}
