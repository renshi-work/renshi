import { Extension, type Editor } from '@tiptap/react'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { CommentAnchor } from '../../shared'
import { docText, type DocText } from '@/editor'

/*
 * The document editor's comment plumbing: anchors (a quoted passage found again by its text) and
 * the highlight decorations (never marks, so nothing reaches the markdown).
 */

// ---- anchors -------------------------------------------------------------------------------

const CONTEXT = 32

export type TextAnchor = Extract<CommentAnchor, { type: 'text' }>

/** A text anchor for the selection `from`–`to`: the quoted text and what surrounds it. */
export function quoteAnchor(doc: PmNode, from: number, to: number): TextAnchor {
  const dt = docText(doc)
  const start = dt.pos.findIndex((p) => p >= from)
  let end = dt.pos.findIndex((p) => p >= to)
  if (end < 0) end = dt.pos.length
  const quote = start < 0 ? doc.textBetween(from, to, '\n') : dt.text.slice(start, end)
  return {
    type: 'text',
    quote,
    prefix: start < 0 ? '' : dt.text.slice(Math.max(0, start - CONTEXT), start),
    suffix: start < 0 ? '' : dt.text.slice(end, end + CONTEXT)
  }
}

const overlap = (a: string, b: string, fromEnd: boolean) => {
  let n = 0
  while (n < a.length && n < b.length) {
    const ca = fromEnd ? a[a.length - 1 - n] : a[n]
    const cb = fromEnd ? b[b.length - 1 - n] : b[n]
    if (ca !== cb) break
    n++
  }
  return n
}

/** Characters of the surroundings that must still match on one side for a short quote to count as the same passage. */
const MIN_CONTEXT = 8
/** From this length a quote is distinctive enough to be found again even when its surroundings changed. */
const DISTINCT_QUOTE = 24

/**
 * Where a quoted passage is now, or null when its text is gone. The same words elsewhere in the
 * document do not count: a short quote must still sit in (part of) its old surroundings, so a
 * comment whose passage was deleted is detached rather than moved to another "and". Several
 * matches: the one whose surroundings fit best.
 */
export function resolveTextAnchor(dt: DocText, anchor: TextAnchor): { from: number; to: number } | null {
  if (!anchor.quote) return null
  let best: { index: number; score: number } | null = null
  let index = dt.text.indexOf(anchor.quote)
  while (index >= 0) {
    const before = dt.text.slice(Math.max(0, index - CONTEXT), index)
    const after = dt.text.slice(index + anchor.quote.length, index + anchor.quote.length + CONTEXT)
    const left = overlap(anchor.prefix, before, true)
    const right = overlap(anchor.suffix, after, false)
    // A side with little recorded context (the start or end of the document) counts when all of it matches.
    const fits = (n: number, context: string) => n >= Math.min(MIN_CONTEXT, context.length)
    const anchored = anchor.quote.length >= DISTINCT_QUOTE || fits(left, anchor.prefix) || fits(right, anchor.suffix)
    if (anchored && (!best || left + right > best.score)) best = { index, score: left + right }
    index = dt.text.indexOf(anchor.quote, index + 1)
  }
  if (!best) return null
  const from = dt.pos[best.index]
  const last = dt.pos[best.index + anchor.quote.length - 1]
  return { from, to: last + 1 }
}

/**
 * Passages through a find replacement (or its undo / redo): each range is mapped through the transaction and
 * widened to whatever was replaced across its edges, so a comment stays on its passage whatever it now says.
 * Returns the new anchor of each passage whose text or surroundings the transaction changed (none for a
 * passage whose text is all gone). A step over whole blocks (undoing a moved table row replaces the table) says
 * nothing of the passage in it: its anchor stays, to be found by its text.
 */
export function followPassages(tr: Transaction, ranges: Map<string, { from: number; to: number }>): Map<string, TextAnchor> {
  const anchors = new Map<string, TextAnchor>()
  for (const [id, range] of ranges) {
    let { from, to } = range
    let touched = false
    let inBlocks = false
    for (const [step, map] of tr.mapping.maps.entries()) {
      map.forEach((start, end) => {
        if (start < to + CONTEXT && end > from - CONTEXT) touched = true
        if (start < to && end > from) {
          if (!tr.docs[step].resolve(start).parent.isTextblock) inBlocks = true
          from = Math.min(from, start)
          to = Math.max(to, end)
        }
      })
      from = map.map(from, -1)
      to = map.map(to, 1)
    }
    if (touched && !inBlocks && to > from) anchors.set(id, quoteAnchor(tr.doc, from, to))
  }
  return anchors
}

const isHistoryPlugin = (plugin: Plugin) => String((plugin as unknown as { key: string }).key).startsWith('history$')

/**
 * Shows a body as a new start (the agent's write, a version): not an undoable step, and the undo history starts
 * over, since older steps cannot be applied safely to text someone else changed. Other plugins keep their state.
 */
export function loadWithoutHistory(editor: Editor, body: string) {
  editor.commands.setContent(body, { contentType: 'markdown', emitUpdate: false })
  const state = editor.state
  // Taking the history plugin out and putting it back starts its state afresh.
  const without = state.reconfigure({ plugins: state.plugins.filter((p) => !isHistoryPlugin(p)) })
  editor.view.updateState(without.reconfigure({ plugins: state.plugins }))
}

// ---- highlights ----------------------------------------------------------------------------

export interface CommentHighlight {
  id: string
  from: number
  to: number
  tone: 'comment' | 'draft' | 'resolved'
  /** The thread the user is looking at (open in its popover, or picked in the side panel). */
  active?: boolean
}

const commentsKey = new PluginKey<DecorationSet>('artifactComments')

function buildHighlights(doc: PmNode, highlights: CommentHighlight[]): DecorationSet {
  const decorations: Decoration[] = []
  for (const h of highlights) {
    if (h.from >= h.to || h.to > doc.content.size) continue
    const cls = ['renshi-comment', `renshi-comment-${h.tone}`, h.active && 'renshi-comment-active'].filter(Boolean).join(' ')
    decorations.push(Decoration.inline(h.from, h.to, { class: cls, 'data-comment': h.id }, { comment: h.id }))
  }
  return DecorationSet.create(doc, decorations)
}

/** The commented passages, highlighted; set from React with `setCommentHighlights`. */
export const CommentHighlights = Extension.create({
  name: 'artifactComments',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: commentsKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const highlights = tr.getMeta(commentsKey) as CommentHighlight[] | undefined
            if (highlights) return buildHighlights(tr.doc, highlights)
            return tr.docChanged ? set.map(tr.mapping, tr.doc) : set
          }
        },
        props: { decorations: (state) => commentsKey.getState(state) }
      })
    ]
  }
})

export function setCommentHighlights(editor: Editor, highlights: CommentHighlight[]) {
  editor.view.dispatch(editor.state.tr.setMeta(commentsKey, highlights).setMeta('addToHistory', false))
}

/** The comment whose passage holds the character after `pos`; the one highlighted last when passages overlap. */
export function commentAfter(state: EditorState, pos: number): string | null {
  const found = commentsKey.getState(state)?.find(pos, pos + 1) ?? []
  return (found.findLast((d) => d.from <= pos && d.to > pos)?.spec as { comment: string } | undefined)?.comment ?? null
}

/** The comment a click in the page is on. A link's icon counts as the link's first character. */
export function commentAt(view: EditorView, target: Element): string | null {
  const passage = target.closest('[data-comment]')?.getAttribute('data-comment')
  if (passage) return passage
  const icon = target.closest('.note-link-mark')
  return icon && commentAfter(view.state, view.posAtDOM(icon, 0))
}
