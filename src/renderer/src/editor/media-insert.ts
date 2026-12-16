import { closeHistory } from '@tiptap/pm/history'
import { Fragment, type Node as PmNode, type ResolvedPos, type Slice } from '@tiptap/pm/model'
import { PluginKey, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { MediaAttrs } from './media-view'

/*
 * Media added to a document while its file is being copied: the place is held from the paste or drop on, through
 * whatever is typed or loaded meanwhile, then one transaction puts the media there. Pure: media-paste.ts drives it.
 */

/** Where media goes: beside the text block holding `pos`, or in its text. */
export interface Spot {
  pos: number
  as: 'before' | 'after' | 'inline'
}

/** Media on its way into the document. */
export interface Adding extends Spot {
  id: number
  /** What was selected when it was pasted, which it takes the place of. */
  over: { from: number; to: number; was: Slice } | null
  /** What its placeholder says; "" shows none yet. */
  label: string
  /** The caret is still where it was pasted: it goes on after the media. */
  here: boolean
}

export type AddingAction = { start: Adding } | { label: string; id: number } | { end: number; after?: number }

/** The media on its way (`followAdding`), a plugin's state. */
export const addingKey = new PluginKey<readonly Adding[]>('addingMedia')

const isEmptyParagraph = (node: PmNode | null) => node?.type.name === 'paragraph' && node.content.size === 0

const inCell = ($pos: ResolvedPos) => Array.from({ length: $pos.depth }, (_, i) => $pos.node(i + 1)).some(({ type }) => /cell$/.test((type.spec.tableRole as string | undefined) ?? ''))

/** The spot a caret at `pos` means: in the middle of a text it is in the text, at either end a line of its own. */
export function spotAt(doc: PmNode, pos: number): Spot {
  const $pos = doc.resolve(pos)
  const { parent, parentOffset } = $pos
  if (!parent.isTextblock) return { pos, as: 'before' }
  const blank = (from: number, to: number) => !parent.textBetween(from, to, '', '￼').trim()
  // What is typed on in an empty line comes after the media.
  if (parent.type.spec.code || (parent.content.size > 0 && blank(parentOffset, parent.content.size))) return { pos, as: 'after' }
  return { pos, as: blank(0, parentOffset) ? 'before' : 'inline' }
}

/** Where a spot is now. `fill`: in the empty paragraph at `at`; `block`: between the blocks at `at`; `text`: in a text at `at`. */
export type Landing = { in: 'fill' | 'block' | 'text'; at: number }

export function landingOf(doc: PmNode, { pos, as }: Spot): Landing {
  const $pos = doc.resolve(Math.min(pos, doc.content.size))
  const { paragraph } = doc.type.schema.nodes
  if (!$pos.parent.isTextblock) {
    if (isEmptyParagraph($pos.nodeAfter)) return { in: 'fill', at: $pos.pos }
    if (isEmptyParagraph($pos.nodeBefore)) return { in: 'fill', at: $pos.pos - $pos.nodeBefore!.nodeSize }
    if (!inCell($pos) && $pos.parent.canReplaceWith($pos.index(), $pos.index(), paragraph)) return { in: 'block', at: $pos.pos }
    // Between two items, two rows: the text nearby.
    const { $head } = Selection.near($pos, -1)
    return $head.parent.isTextblock ? landingOf(doc, { pos: $head.pos, as: 'after' }) : { in: 'block', at: doc.content.size }
  }
  // A cell of a markdown table holds one line.
  if (inCell($pos)) return { in: 'text', at: $pos.pos }
  if (isEmptyParagraph($pos.parent)) return { in: 'fill', at: $pos.before() }
  if (as === 'inline' && !$pos.parent.type.spec.code) return { in: 'text', at: $pos.pos }
  for (let depth = $pos.depth; depth > 0; depth--) {
    const index = as === 'before' ? $pos.index(depth - 1) : $pos.indexAfter(depth - 1)
    if ($pos.node(depth - 1).canReplaceWith(index, index, paragraph)) return { in: 'block', at: as === 'before' ? $pos.before(depth) : $pos.after(depth) }
  }
  return { in: 'block', at: doc.content.size }
}

/** A place in a text that was replaced as a whole: the same one where the text around it or its block stayed, else the end. */
function inNewText(before: PmNode, after: PmNode, pos: number): number {
  const start = before.content.findDiffStart(after.content)
  const end = before.content.findDiffEnd(after.content)
  if (start === null || !end || pos <= start) return pos
  if (pos >= end.a) return pos + end.b - end.a
  const $pos = before.resolve(pos)
  const block = $pos.depth ? $pos.node(1) : null
  let found = -1
  if (block?.content.size) after.forEach((node, at) => found < 0 && node.eq(block) && (found = at))
  return found < 0 ? after.content.size : found + pos - $pos.before(1)
}

/** The media on its way after a transaction. */
export function followAdding(adding: readonly Adding[], tr: Transaction): readonly Adding[] {
  const action = tr.getMeta(addingKey) as AddingAction | undefined
  let next = adding
  if (adding.length && (tr.docChanged || tr.selectionSet)) {
    const ended = action && 'end' in action ? adding.find((a) => a.id === action.end) : undefined
    let whole = false
    tr.mapping.maps[0]?.forEach((from, to) => (whole = from === 0 && to === tr.before.content.size))
    const follow = (pos: number, side: -1 | 1) => (whole ? inNewText(tr.before, tr.doc, pos) : tr.mapping.map(pos, side))
    next = adding.map((a): Adding => {
      const moved = { ...a, here: a.here && !!action && !('start' in action), over: a.over && { ...a.over, from: follow(a.over.from, 1), to: follow(a.over.to, -1) } }
      // Pasted after the one that just came, at the same place: it stays after it.
      if (ended && action && 'end' in action && action.after !== undefined && a.id > ended.id && a.pos === ended.pos) return { ...moved, pos: action.after, as: a.as === 'inline' ? 'inline' : 'after' }
      return { ...moved, pos: follow(a.pos, -1) }
    })
  }
  if (!action) return next
  if ('start' in action) return [...next, action.start]
  if ('end' in action) return next.filter((a) => a.id !== action.end)
  return next.map((a) => (a.id === action.id ? { ...a, label: action.label } : a))
}

/** What a paste takes the place of: a text or a block selected, never whole cells. */
export function selectedOver({ selection, doc }: Pick<EditorState, 'selection' | 'doc'>): Adding['over'] {
  const { from, to } = selection
  if (from === to || 'isColSelection' in selection) return null
  return { from, to, was: doc.slice(from, to) }
}

/** The media put in its place, as a step of undo of its own. */
export function insertMediaTr(state: EditorState, adding: Adding, media: readonly MediaAttrs[]): Transaction {
  const { image, paragraph } = state.schema.nodes
  const tr = closeHistory(state.tr)
  const { over } = adding
  let spot: Spot = adding
  if (over && over.from < over.to && over.to <= tr.doc.content.size && tr.doc.slice(over.from, over.to).eq(over.was)) {
    tr.deleteRange(over.from, over.to)
    spot = spotAt(tr.doc, tr.mapping.map(over.from, -1))
  }
  const landing = landingOf(tr.doc, spot)
  const nodes = media.map((attrs) => image.create(attrs))
  const paragraphs = nodes.map((node) => paragraph.create(null, node))
  let after: number
  if (landing.in === 'text') {
    const content = Fragment.from(nodes.flatMap((node, i) => (i ? [state.schema.text(' '), node] : [node])))
    tr.insert(landing.at, content)
    after = landing.at + content.size
  } else {
    const at = landing.in === 'fill' ? landing.at + 1 : landing.at
    const [first, ...rest] = landing.in === 'fill' ? [nodes[0], ...paragraphs.slice(1)] : paragraphs
    tr.insert(at, first)
    if (landing.in === 'fill') tr.insert(at + first.nodeSize + 1, rest)
    else tr.insert(at + first.nodeSize, rest)
    // In the last one's paragraph.
    after = landing.at + paragraphs.reduce((size, node) => size + node.nodeSize, 0) - 1
  }
  if (adding.here) tr.setSelection(TextSelection.create(tr.doc, after))
  return tr.setMeta(addingKey, { end: adding.id, after } satisfies AddingAction)
}
