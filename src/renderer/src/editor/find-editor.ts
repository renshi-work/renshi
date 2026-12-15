import { Extension, type Editor } from '@tiptap/react'
import type { Node as PmNode } from '@tiptap/pm/model'
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { docText } from './doc-text'
import { FIND_LIMIT, NO_RESULT, coveredTop, matchBlock, reveal, type FindResult, type FindTarget, type TextMatch } from '../../../features/find/renderer'

/*
 * Find and replace in the TipTap editors (Notes, markdown artifacts): a plugin holding the query's
 * matches, the current one and the find-in-selection range, drawn as decorations (never marks, so
 * nothing reaches the saved document), and the FindTarget the find row drives (features/find).
 */

export interface EditorMatch {
  from: number
  to: number
  groups: string[]
}

interface FindState {
  pattern: RegExp | null
  matches: EditorMatch[]
  current: number
  capped: boolean
  range: { from: number; to: number } | null
  decorations: DecorationSet
}

interface FindMeta {
  /** A new query (null: none), its current match the first at or after `near`. */
  pattern?: RegExp | null
  near?: number
  current?: number
  range?: { from: number; to: number } | null
  /** After a Replace: the next current match is the first at or after this position (of the new document). */
  after?: number
}

const findKey = new PluginKey<FindState>('renshiFind')
/** Marks the transactions of Replace / Replace all (the comments of an artifact follow their passage through them). */
export const REPLACE_META = 'renshiFindReplace'

const EMPTY: FindState = { pattern: null, matches: [], current: -1, capped: false, range: null, decorations: DecorationSet.empty }

/** Every match in the document, one block at a time (nothing matches across two), within the range when there is one. */
function search(doc: PmNode, pattern: RegExp, range: FindState['range']): { matches: EditorMatch[]; capped: boolean } {
  const dt = docText(doc)
  const found: TextMatch[] = []
  let start = 0
  while (start < dt.text.length && found.length <= FIND_LIMIT) {
    const end = dt.text.indexOf('\n', start)
    if (end < 0) break
    if (end > start) matchBlock(dt.text.slice(start, end), pattern, FIND_LIMIT + 1, found, start)
    start = end + 1
  }
  let matches = found.map((m) => ({ from: dt.pos[m.index], to: dt.pos[m.end - 1] + 1, groups: m.groups }))
  if (range) matches = matches.filter((m) => m.from >= range.from && m.to <= range.to)
  return { matches: matches.slice(0, FIND_LIMIT), capped: matches.length > FIND_LIMIT }
}

function decorate(doc: PmNode, state: Omit<FindState, 'decorations'>): DecorationSet {
  const decorations = state.matches.map((m, i) =>
    Decoration.inline(m.from, m.to, { class: i === state.current ? 'renshi-find renshi-find-current' : 'renshi-find' })
  )
  if (state.range && state.range.from < state.range.to) decorations.push(Decoration.inline(state.range.from, state.range.to, { class: 'renshi-find-range' }))
  return DecorationSet.create(doc, decorations)
}

/** The first match that ends after `pos` (after the last comes the first), or -1. */
const firstFrom = (matches: EditorMatch[], pos: number) => {
  if (matches.length === 0) return -1
  return Math.max(0, matches.findIndex((m) => m.to > pos))
}

function apply(tr: Transaction, prev: FindState): FindState {
  const meta = tr.getMeta(findKey) as FindMeta | undefined
  if (!meta && !tr.docChanged) return prev
  const doc = tr.doc
  let { pattern, range } = prev
  let near: number | null = null
  if (tr.docChanged && range) range = { from: tr.mapping.map(range.from, -1), to: tr.mapping.map(range.to, 1) }
  if (tr.docChanged && prev.matches[prev.current]) near = tr.mapping.map(prev.matches[prev.current].from)
  if (meta && 'pattern' in meta) {
    pattern = meta.pattern ?? null
    near = meta.near ?? 0
  }
  if (meta && 'range' in meta) {
    range = meta.range ?? null
    near = range?.from ?? near
  }
  if (meta?.after !== undefined) near = meta.after
  // Undo / redo: the text it brought back becomes the current match.
  if (tr.docChanged && isHistoryTransaction(tr)) near = tr.before.content.findDiffStart(doc.content) ?? near
  if (!pattern) return range ? { ...EMPTY, range, decorations: decorate(doc, { ...EMPTY, range }) } : EMPTY
  const stepOnly = meta?.current !== undefined && !tr.docChanged && !('pattern' in meta) && !('range' in meta)
  const { matches, capped } = stepOnly ? prev : search(doc, pattern, range)
  const current = stepOnly ? (meta.current ?? -1) : near !== null ? firstFrom(matches, near) : Math.min(prev.current, matches.length - 1)
  const next = { pattern, matches, current, capped, range }
  return { ...next, decorations: decorate(doc, next) }
}

/** The find highlights: every match, the current one, the find-in-selection band. In NoteEditor's base list. */
export const FindHighlights = Extension.create({
  name: 'renshiFind',
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: { init: () => EMPTY, apply },
        props: { decorations: (state) => findKey.getState(state)?.decorations }
      })
    ]
  }
})

const setMeta = (editor: Editor, meta: FindMeta) => editor.view.dispatch(editor.state.tr.setMeta(findKey, meta).setMeta('addToHistory', false))

/**
 * The FindTarget of an editor. `scroller` is the element that scrolls the page (scrolling to a match, the
 * marks' lane); `editable` says whether Replace may change it now (false while the agent writes or a
 * version is viewed).
 */
export function editorFindTarget(editor: Editor, scroller: () => HTMLElement | null): FindTarget {
  const state = () => findKey.getState(editor.state) ?? EMPTY
  const coords = (pos: number) => {
    try {
      return editor.view.coordsAtPos(pos)
    } catch {
      return null
    }
  }
  const revealCurrent = () => {
    const m = state().matches[state().current]
    const a = m && coords(m.from)
    const b = m && coords(m.to)
    if (a && b) reveal(scroller(), Math.min(a.top, b.top), Math.max(a.bottom, b.bottom))
  }
  /** The first position on screen, under the find widget: matches above it are skipped by a new search. */
  const topOnScreen = () => {
    const el = scroller()
    if (!el) return 0
    const box = el.getBoundingClientRect()
    const top = box.top + coveredTop(el)
    const at = editor.view.posAtCoords({ left: box.left + box.width / 2, top: top + 1 })
    if (at) return at.pos
    // Over the page's margin: the first match whose top is in view.
    const first = state().matches.find((m) => (coords(m.from)?.top ?? -Infinity) >= top)
    return first?.from ?? 0
  }
  const make = (fn: (groups: string[]) => string, m: EditorMatch) => fn(m.groups)
  const editable = () => editor.isEditable && !editor.isDestroyed

  return {
    search(pattern) {
      if (editor.isDestroyed) return
      setMeta(editor, { pattern, near: pattern ? topOnScreen() : 0 })
      revealCurrent()
    },
    step(offset) {
      const { matches, current } = state()
      if (matches.length === 0) return
      setMeta(editor, { current: current < 0 ? (offset > 0 ? 0 : matches.length - 1) : (current + offset + matches.length) % matches.length })
      revealCurrent()
    },
    setRange(on) {
      if (!on) {
        setMeta(editor, { range: null })
        return false
      }
      const { from, to } = editor.state.selection
      if (from === to) return false
      setMeta(editor, { range: { from, to } })
      return true
    },
    close() {
      if (editor.isDestroyed) return
      const m = state().matches[state().current]
      const tr = editor.state.tr.setMeta(findKey, { pattern: null, range: null } satisfies FindMeta).setMeta('addToHistory', false)
      if (m) tr.setSelection(TextSelection.create(editor.state.doc, m.from, m.to))
      editor.view.dispatch(tr)
      editor.view.focus()
    },
    selectionText() {
      // Only a selection the user is looking at: the document has the focus.
      if (!editor.view.hasFocus()) return ''
      const { from, to } = editor.state.selection
      return from === to ? '' : editor.state.doc.textBetween(from, to, '\n')
    },
    result(): FindResult {
      const s = state()
      return s.pattern ? { count: s.matches.length, index: s.current, capped: s.capped } : NO_RESULT
    },
    marks() {
      const el = scroller()
      const s = state()
      if (!el || s.matches.length === 0) return []
      const content = el.getBoundingClientRect().top - el.scrollTop
      const height = el.scrollHeight || 1
      return s.matches.flatMap((m, i) => {
        const c = coords(m.from)
        return c ? [{ at: (c.top - content) / height, current: i === s.current }] : []
      })
    },
    subscribe(listener) {
      editor.on('transaction', listener)
      return () => void editor.off('transaction', listener)
    },
    replace(fn) {
      const { matches, current } = state()
      const m = matches[current]
      if (!m || !editable()) return false
      const text = make(fn, m)
      const tr = editor.state.tr
      if (text) tr.replaceWith(m.from, m.to, editor.schema.text(text, editor.state.doc.nodeAt(m.from)?.marks ?? []))
      else tr.delete(m.from, m.to)
      // Its own undo step, however quickly the next Replace follows.
      closeHistory(tr)
      editor.view.dispatch(tr.setMeta(findKey, { after: m.from + text.length }).setMeta(REPLACE_META, true))
      revealCurrent()
      return true
    },
    replaceAll(fn) {
      const { matches } = state()
      if (matches.length === 0 || !editable()) return 0
      const tr = editor.state.tr
      // From the last to the first: no position needs mapping.
      for (const m of [...matches].reverse()) {
        const text = make(fn, m)
        if (text) tr.replaceWith(m.from, m.to, editor.schema.text(text, tr.doc.nodeAt(m.from)?.marks ?? []))
        else tr.delete(m.from, m.to)
      }
      closeHistory(tr)
      editor.view.dispatch(tr.setMeta(REPLACE_META, true))
      return matches.length
    },
    undo() {
      if (!editable()) return false
      const done = editor.commands.undo()
      if (done) revealCurrent()
      return done
    },
    redo() {
      if (!editable()) return false
      const done = editor.commands.redo()
      if (done) revealCurrent()
      return done
    }
  }
}
