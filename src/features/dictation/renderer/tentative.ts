import { Extension } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'

/** A range of the document, mapped through the edits made meanwhile. */
interface Range {
  from: number
  to: number
}

/**
 * The words of a dictation in the message box. `anchor`: where they will land, the caret or the selection they
 * replace, taken at the first tentative words. `text`: the tentative words (a widget, never in the document). `landed`:
 * the final words just inserted, tinted for a moment.
 */
interface DictationText {
  anchor: Range | null
  text: string
  landed: Range | null
}

type Meta = { show: string } | { clear: true } | { landed: Range } | { unland: true }

const key = new PluginKey<DictationText>('dictationText')
const EMPTY: DictationText = { anchor: null, text: '', landed: null }

/** The spaces the words need to read as typed between `before` and `after` (the characters around them, '' at a line's edge). */
export function spacing(before: string, after: string): { lead: string; trail: string } {
  return {
    lead: before && !/[\s([{"“‘]/.test(before) ? ' ' : '',
    trail: after && !/[\s.,;:!?)\]}"”’…]/.test(after) ? ' ' : ''
  }
}

/** The characters just around a range, in its own line (a pill reads as one character). */
function around(doc: PmNode, { from, to }: Range): { before: string; after: string } {
  const $from = doc.resolve(from)
  const $to = doc.resolve(to)
  return {
    before: $from.parentOffset > 0 ? doc.textBetween(from - 1, from, '', '￼') : '',
    after: $to.parentOffset < $to.parent.content.size ? doc.textBetween(to, to + 1, '', '￼') : ''
  }
}

function mapRange(tr: Transaction, range: Range | null, collapsedSide: -1 | 1): Range | null {
  if (!range) return null
  if (range.from === range.to) {
    const at = tr.mapping.map(range.from, collapsedSide)
    return { from: at, to: at }
  }
  // Typing at either edge of a range stays outside it.
  const from = tr.mapping.map(range.from, 1)
  const to = tr.mapping.map(range.to, -1)
  return from <= to ? { from, to } : { from: to, to }
}

function decorations(state: EditorState): DecorationSet | null {
  const value = key.getState(state)
  if (!value) return null
  const found: Decoration[] = []
  const { anchor, text, landed } = value
  if (anchor && text) {
    const { before, after } = around(state.doc, anchor)
    const { lead, trail } = spacing(before, after)
    const words = `${lead}${text}${trail}`
    // What the words will replace, as typing would: hidden until they land (shown again if dictation is cancelled).
    if (anchor.from < anchor.to) found.push(Decoration.inline(anchor.from, anchor.to, { class: 'dictation-replaced' }))
    found.push(
      Decoration.widget(
        anchor.to,
        () => {
          const span = document.createElement('span')
          span.className = 'dictation-tentative'
          span.textContent = words
          return span
        },
        // Before the caret, so the caret shows after the words; drawn again when they change.
        { side: -1, key: `dictation:${words}`, ignoreSelection: true, marks: [] }
      )
    )
  }
  if (landed && landed.from < landed.to) found.push(Decoration.inline(landed.from, landed.to, { class: 'dictation-landed' }))
  return found.length ? DecorationSet.create(state.doc, found) : null
}

/**
 * The message box's dictated words (TipTap, in `MessageEditor`): the tentative words, muted at the caret as a
 * decoration, so they are never saved, sent or undone; then the final words, inserted as typed text, tinted a moment.
 */
export const DictationTextExtension = Extension.create({
  name: 'dictationText',
  addProseMirrorPlugins: () => [dictationTextPlugin()]
})

/** The plugin itself (`DictationTextExtension`). */
export function dictationTextPlugin(): Plugin<DictationText> {
  return new Plugin<DictationText>({
    key,
    state: {
      init: () => EMPTY,
      apply(tr, value, _old, state): DictationText {
        const meta = tr.getMeta(key) as Meta | undefined
        let next: DictationText = tr.docChanged
          ? { anchor: mapRange(tr, value.anchor, -1), text: value.text, landed: mapRange(tr, value.landed, 1) }
          : value
        if (!meta) return next
        if ('show' in meta) {
          const { from, to } = state.selection
          next = { ...next, anchor: next.anchor ?? { from, to }, text: meta.show }
        } else if ('clear' in meta) next = { ...next, anchor: null, text: '' }
        else if ('landed' in meta) next = { anchor: null, text: '', landed: meta.landed }
        else next = { ...next, landed: null }
        return next
      }
    },
    props: { decorations }
  })
}

const live = (view: EditorView | undefined): view is EditorView => !!view && !view.isDestroyed && !!key.get(view.state)

/** The tentative words so far (whole, not a delta), at the caret. */
export function showTentative(view: EditorView | undefined, text: string) {
  if (!live(view)) return
  const current = key.getState(view.state)
  if (current?.text === text && current.anchor) return
  view.dispatch(view.state.tr.setMeta(key, { show: text } satisfies Meta).setMeta('addToHistory', false))
}

/** Takes the tentative words away (cancelled, nothing heard): nothing lands. */
export function clearTentative(view: EditorView | undefined) {
  if (!live(view) || !key.getState(view.state)?.anchor) return
  view.dispatch(view.state.tr.setMeta(key, { clear: true } satisfies Meta).setMeta('addToHistory', false))
}

/**
 * The final words, in place of the tentative ones (at the caret, or replacing the selection, as typing would), spaced
 * from the words around them; one undo step, the caret after them, tinted until `unland`.
 */
export function landText(view: EditorView | undefined, text: string) {
  const words = text.trim()
  if (!live(view) || !words) return clearTentative(view)
  const { state } = view
  const anchor = key.getState(state)?.anchor ?? { from: state.selection.from, to: state.selection.to }
  const { before, after } = around(state.doc, anchor)
  const { lead, trail } = spacing(before, after)
  const start = anchor.from + lead.length
  const end = start + words.length
  const tr = closeHistory(state.tr.insertText(`${lead}${words}${trail}`, anchor.from, anchor.to))
  tr.setSelection(TextSelection.create(tr.doc, end))
  tr.setMeta(key, { landed: { from: start, to: end } } satisfies Meta)
  view.dispatch(tr.scrollIntoView())
}

/** The draft holds something besides the tentative words: words, or a pill (an attachment, a mention). */
export function draftHasContent(view: EditorView | undefined): boolean {
  if (!view || view.isDestroyed) return false
  let found = false
  view.state.doc.descendants((node) => {
    if (found) return false
    if (node.isText ? !!node.text?.trim() : node.isInline && node.isAtom && node.type.name !== 'hardBreak') found = true
    return !found
  })
  return found
}

/** The landed words' tint goes. */
export function unland(view: EditorView | undefined) {
  if (!live(view) || !key.getState(view.state)?.landed) return
  view.dispatch(view.state.tr.setMeta(key, { unland: true } satisfies Meta).setMeta('addToHistory', false))
}

/** For tests: the plugin's state. */
export const dictationTextState = (state: EditorState) => key.getState(state)
