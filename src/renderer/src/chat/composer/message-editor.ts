import type { ComponentType } from 'react'
import { Extension, Node, mergeAttributes, ReactNodeViewRenderer, type Editor, type JSONContent, type ReactNodeViewProps } from '@tiptap/react'
import { Fragment, Slice, type Node as PmNode, type Schema } from '@tiptap/pm/model'
import { EditorState, NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { StarterKit } from '@tiptap/starter-kit'
import { isUnknownPart } from '../../../../shared/core/newer'
import type { MessagePart } from '../../../../shared/core/transcript'
import { linkIcon, linkify, originOf, releaseLinkIcon } from '../../../../features/links/renderer'

/**
 * The message composer's document (MessageEditor): paragraphs of plain text and inline
 * attachment pills, `attachment { id }`: `id` is an attached artifact's id. A pill whose upload
 * is being copied has `pending` (a key) instead, and a spinner.
 */
export const ATTACHMENT_NODE = 'attachment'

/** On transactions the app made itself (reconcile with what is attached, reset after send): nothing to tell main. */
export const SYNC_META = 'messageSync'

/** Stands for a pill in the plain text (the "/" menu, the "has text" check): one character, like the pill in the document. */
export const PILL_CHAR = '￼'

/** The composer's StarterKit: paragraphs and text only (no marks, lists, headings or hard breaks), undo, a drop cursor. */
export function messageStarterKit() {
  return StarterKit.configure({
    blockquote: false,
    bold: false,
    bulletList: false,
    code: false,
    codeBlock: false,
    gapcursor: false,
    hardBreak: false,
    heading: false,
    horizontalRule: false,
    italic: false,
    listItem: false,
    listKeymap: false,
    link: false,
    orderedList: false,
    strike: false,
    trailingNode: false,
    underline: false,
    dropcursor: { width: 2, class: 'note-dropcursor' }
  })
}

export interface PillAttrs {
  id: string | null
  pending: string | null
  /** The name it had when it was put there: what a copy of it reads, and what a pending one shows. */
  title: string
}

export interface AttachmentNodeOptions {
  view: ComponentType<ReactNodeViewProps>
}

/** A pill as words: what a copy of it reads in other apps, and what a pill a field does not know pastes as. */
export function pillText(attrs: Pick<PillAttrs, 'title'>): string {
  return `[${attrs.title || 'attachment'}]`
}

/**
 * The pill: inline, one unit for the caret and Backspace, draggable to another place in the
 * message. Its HTML (`span[data-attachment]` holding its `[title]`) is what ProseMirror's own
 * clipboard carries, so copy, cut and paste between message fields give pills back (the field
 * settles them, `settlePasted`); other apps read `[title]`.
 */
export const AttachmentNode = Node.create<AttachmentNodeOptions>({
  name: ATTACHMENT_NODE,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,

  addOptions() {
    return { view: () => null }
  },

  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-id'),
        renderHTML: (attrs) => (attrs.id ? { 'data-id': attrs.id } : {})
      },
      pending: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-pending'),
        renderHTML: (attrs) => (attrs.pending ? { 'data-pending': attrs.pending } : {})
      },
      title: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-title') ?? '',
        renderHTML: (attrs) => ({ 'data-title': attrs.title })
      }
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-attachment]' }]
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-attachment': '' }), pillText(node.attrs as PillAttrs)]
  },

  renderText({ node }) {
    return pillText(node.attrs as PillAttrs)
  },

  addNodeView() {
    return ReactNodeViewRenderer(this.options.view, { as: 'span' })
  },

  addProseMirrorPlugins() {
    return [pillSelectionPlugin(this.name)]
  }
})

/**
 * A pill is drawn by React outside the text, so the browser's selection highlight never reaches
 * it: when a text selection spans pills, each gets `in-selection` (styled by `message-field` like
 * the selected text). A pill selected on its own is a NodeSelection, shown by the pill itself.
 */
function pillSelectionPlugin(name: string): Plugin {
  return new Plugin({
    key: new PluginKey('pillSelection'),
    props: {
      decorations: (state) => {
        const { selection, doc } = state
        if (selection.empty || selection instanceof NodeSelection) return null
        const decorations: Decoration[] = []
        doc.nodesBetween(selection.from, selection.to, (node, pos) => {
          if (node.type.name === name && pos >= selection.from && pos + node.nodeSize <= selection.to) {
            decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'in-selection' }))
          }
        })
        return decorations.length ? DecorationSet.create(doc, decorations) : null
      }
    }
  })
}

/**
 * Web links in the message read as links, as in other chat apps: the link colour and the site's
 * icon in front. Decorations only, so the document, and what is sent, stay plain text; the caret
 * and a click treat the link as words.
 */
export const MessageLinks = Extension.create({
  name: 'messageLinks',

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: new PluginKey('messageLinks'),
        state: {
          init: (_, { doc }) => linkDecorations(doc),
          apply: (tr, set) => (tr.docChanged ? linkDecorations(tr.doc) : set)
        },
        props: {
          decorations(state) {
            return this.getState(state)
          }
        }
      })
    ]
  }
})

function linkDecorations(doc: PmNode): DecorationSet {
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return
    let from = pos
    for (const segment of linkify(node.text)) {
      if (segment.kind === 'url') {
        const url = segment.text
        decorations.push(
          // Keyed by site: the same icon element stays while the rest of the link is typed.
          Decoration.widget(from, () => linkIcon(url, 'user', 'message-link-icon'), {
            side: -1,
            key: `link-icon:${originOf(url)}`,
            ignoreSelection: true,
            destroy: releaseLinkIcon
          }),
          Decoration.inline(from, from + url.length, { class: 'message-link' })
        )
      }
      from += segment.text.length
    }
  })
  return DecorationSet.create(doc, decorations)
}

export interface MessagePlaceholderOptions {
  /** Read on every redraw; `refreshPlaceholder` redraws after it changed. */
  text: () => string
}

const placeholderKey = new PluginKey('messagePlaceholder')

/** The placeholder while the message is empty: no words and no pills (an attachment is already input). */
export const MessagePlaceholder = Extension.create<MessagePlaceholderOptions>({
  name: 'messagePlaceholder',

  addOptions() {
    return { text: () => '' }
  },

  addProseMirrorPlugins() {
    const options = this.options
    return [
      new Plugin({
        key: placeholderKey,
        props: {
          decorations: (state) => {
            const { doc } = state
            const text = options.text()
            const first = doc.firstChild
            if (!text || doc.childCount !== 1 || !first || first.content.size > 0) return null
            return DecorationSet.create(doc, [Decoration.node(0, first.nodeSize, { class: 'is-empty', 'data-placeholder': text })])
          }
        }
      })
    ]
  }
})

/** A value the editor's plugins read when they need it, set from React without re-creating the editor. */
export function createTextRelay(initial: string) {
  let text = initial
  return {
    get: () => text,
    set: (value: string) => {
      text = value
    }
  }
}

/** Lets an enclosing dialog leave Escape to the "/" menu: `data-command-menu="open"` on the field. */
export function setCommandMenuOpen(editor: Editor, open: boolean) {
  if (editor.isDestroyed) return
  if (open) editor.view.dom.dataset.commandMenu = 'open'
  else delete editor.view.dom.dataset.commandMenu
}

/** Redraws the placeholder (its text changed). */
export function refreshPlaceholder(editor: Editor) {
  if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(placeholderKey, true).setMeta('addToHistory', false))
}

// ---- reading the document --------------------------------------------------------

const isPill = (node: PmNode) => node.type.name === ATTACHMENT_NODE

/** The message as plain text, each pill as `PILL_CHAR`, lines joined by "\n". */
export function plainText(doc: PmNode): string {
  return doc.textBetween(0, doc.content.size, '\n', PILL_CHAR)
}

/** Where `pos` falls in `plainText`. */
export function textOffset(doc: PmNode, pos: number): number {
  return doc.textBetween(0, pos, '\n', PILL_CHAR).length
}

/** True when the message has words, pills aside. */
export function hasText(doc: PmNode): boolean {
  return /\S/.test(plainText(doc).replaceAll(PILL_CHAR, ''))
}

/** The pills' ids in document order (pending ones left out), duplicates included. */
export function pillIds(doc: PmNode): string[] {
  const ids: string[] = []
  doc.descendants((node) => {
    if (isPill(node) && node.attrs.id) ids.push(node.attrs.id as string)
  })
  return ids
}

/** The same, from the JSON a draft is kept as. */
export function jsonPillIds(doc: JSONContent | undefined): string[] {
  if (!doc) return []
  if (doc.type === ATTACHMENT_NODE) return doc.attrs?.id ? [doc.attrs.id as string] : []
  return (doc.content ?? []).flatMap(jsonPillIds)
}

/** The message for `chats:send`: lines joined by "\n", each pill where it is, adjacent text merged, no blank lines at its ends. */
export function docToParts(doc: JSONContent): MessagePart[] {
  const parts: MessagePart[] = []
  const push = (part: MessagePart) => {
    const last = parts.at(-1)
    if ('text' in part && last && 'text' in last) last.text += part.text
    else parts.push(part)
  }
  ;(doc.content ?? []).forEach((paragraph, i) => {
    if (i > 0) push({ text: '\n' })
    for (const node of paragraph.content ?? []) {
      if (node.type === 'text') push({ text: node.text ?? '' })
      else if (node.type === ATTACHMENT_NODE && node.attrs?.id) push({ artifactId: node.attrs.id as string })
    }
  })
  return trimMessageParts(parts.filter((p) => !('text' in p) || p.text))
}

/**
 * A message without the blank lines at its start and end (the composer's empty last paragraph): whitespace-only text
 * at either end goes, the last text loses its trailing whitespace, the first its leading blank lines (not its
 * indentation). Blank lines inside stay. Also run on messages already saved, when a sent message is drawn.
 */
export function trimMessageParts(parts: MessagePart[]): MessagePart[] {
  const out = [...parts]
  const blank = (p: MessagePart | undefined) => !!p && 'text' in p && !p.text.trim()
  while (blank(out[0])) out.shift()
  while (blank(out.at(-1))) out.pop()
  const first = out[0]
  if (first && 'text' in first) out[0] = { text: first.text.replace(/^\s*\n/, '') }
  const last = out.at(-1)
  if (last && 'text' in last) out[out.length - 1] = { text: last.text.trimEnd() }
  return out
}

/**
 * What a sent message's bubble holds: its parts, or when it has no words, only the pills not drawn as a card
 * (`carded`: the attachments that have one). Empty: the cards are the message, no bubble.
 */
export function bubbleParts(saved: MessagePart[], carded: ReadonlySet<string>): MessagePart[] {
  const parts = trimMessageParts(saved)
  if (parts.some((p) => 'text' in p && p.text.trim())) return parts
  return trimMessageParts(parts.filter((p) => !('artifactId' in p && carded.has(p.artifactId))))
}

/** A message back as a draft (a queued message being edited): its words in lines, each attachment as a pill titled by `title`. */
export function partsToDoc(parts: Array<{ text: string } | { artifactId: string }>, title: (id: string) => string): JSONContent {
  const paragraphs: JSONContent[] = [{ type: 'paragraph', content: [] }]
  for (const part of parts) {
    if ('artifactId' in part) {
      paragraphs.at(-1)!.content!.push({ type: ATTACHMENT_NODE, attrs: { id: part.artifactId, pending: null, title: title(part.artifactId) } })
      continue
    }
    // Not for the editor: main keeps it with the message (`Chat.editQueued`).
    if (isUnknownPart(part)) continue
    part.text.split(/\r\n|\r|\n/).forEach((line, i) => {
      if (i > 0) paragraphs.push({ type: 'paragraph', content: [] })
      if (line) paragraphs.at(-1)!.content!.push({ type: 'text', text: line })
    })
  }
  return { type: 'doc', content: paragraphs.map((p) => (p.content?.length ? p : { type: 'paragraph' })) }
}

/** A draft of plain text: one paragraph per line. */
export function textDoc(text = ''): JSONContent {
  const lines = text.split(/\r\n|\r|\n/)
  return { type: 'doc', content: lines.map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : undefined })) }
}

// ---- changing it -------------------------------------------------------------------

/** Plain text as paragraphs (pasted, or the clipboard's text with mod+shift+V), replacing the selection. */
export function insertPlainText(view: EditorView, text: string) {
  if (!text) return
  const { schema } = view.state
  const lines = text.split(/\r\n|\r|\n/)
  const nodes = lines.map((line) => schema.nodes.paragraph.create(null, line ? schema.text(line) : undefined))
  const slice = new Slice(Fragment.from(nodes), 1, 1)
  view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView().setMeta('uiEvent', 'paste'))
}

/**
 * Puts pills at `at` (a document position; default the caret), separated by spaces from the words
 * around them. `history: false` for pills the app adds itself (undo does not take them out).
 */
export function insertPills(editor: Editor, pills: Partial<PillAttrs>[], at?: number, history = true) {
  if (!pills.length || editor.isDestroyed) return
  const { state } = editor
  const type = state.schema.nodes[ATTACHMENT_NODE]
  const pos = at ?? state.selection.to
  const $pos = state.doc.resolve(Math.min(Math.max(pos, 1), state.doc.content.size - 1))
  const nodes: PmNode[] = []
  const before = $pos.nodeBefore
  if (before && !(before.isText && /\s$/.test(before.text ?? ''))) nodes.push(state.schema.text(' '))
  pills.forEach((attrs, i) => {
    if (i > 0) nodes.push(state.schema.text(' '))
    nodes.push(type.create({ id: null, pending: null, title: '', ...attrs }))
  })
  const after = $pos.nodeAfter
  if (after && !(after.isText && /^\s/.test(after.text ?? ''))) nodes.push(state.schema.text(' '))
  const tr = state.tr.insert($pos.pos, nodes)
  if (!history) tr.setMeta('addToHistory', false).setMeta(SYNC_META, true)
  editor.view.dispatch(tr.scrollIntoView())
}

/** What taking out the pill at `pos` deletes: the pill, and the space that separated it from the word before ("see [a] now" → "see now", "see [a]" → "see"). */
function pillRange(doc: PmNode, pos: number): { from: number; to: number } {
  const before = doc.resolve(pos).nodeBefore
  const after = doc.resolve(pos + 1).nodeAfter
  const spaced = !!before?.isText && before.text?.endsWith(' ') && (!after || isPill(after) || (after.isText && /^\s/.test(after.text ?? '')))
  return { from: spaced ? pos - 1 : pos, to: pos + 1 }
}

/** Takes out the pills `remove` picks (last first, see `pillRange`), in one transaction the history skips. */
export function removePills(editor: Editor, remove: (attrs: PillAttrs, pos: number) => boolean) {
  if (editor.isDestroyed) return
  const { doc } = editor.state
  const tr = editor.state.tr
  const found: number[] = []
  doc.descendants((node, pos) => {
    if (isPill(node) && remove(node.attrs as PillAttrs, pos)) found.push(pos)
  })
  for (const pos of found.reverse()) {
    const { from, to } = pillRange(doc, pos)
    tr.delete(from, to)
  }
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta(SYNC_META, true))
}

// ---- the clipboard -------------------------------------------------------------------
// Copy and cut are ProseMirror's own (pills travel as their HTML, see AttachmentNode); a paste or
// drop from elsewhere is settled by `settlePasted`, and a paste holding pills goes in by `pastePills`.

/** The ids of the pills in the selection (what a copy or cut puts on the clipboard). */
export function selectionPillIds(state: EditorState): string[] {
  const ids: string[] = []
  state.selection.content().content.descendants((node) => {
    if (isPill(node) && node.attrs.id) ids.push(node.attrs.id as string)
  })
  return ids
}

/** True when the slice holds pills. */
export function sliceHasPills(slice: Slice): boolean {
  let found = false
  slice.content.descendants((node) => {
    if (isPill(node)) found = true
    return !found
  })
  return found
}

/**
 * A slice pasted or dropped in from elsewhere, made fit for this field: a pill stays a pill when
 * `keep` takes its id, else it becomes its `[title]` (pending ones too: their upload belongs to
 * the field they came from); a pill whose id the slice already holds goes, with a space next to it.
 */
export function settlePasted(slice: Slice, schema: Schema, keep: (id: string) => boolean): Slice {
  if (!sliceHasPills(slice)) return slice
  const seen = new Set<string>()
  const settle = (fragment: Fragment): Fragment => {
    const nodes: PmNode[] = []
    let trimNext = false
    const text = (value: string, marks: PmNode['marks']) => value && nodes.push(schema.text(value, marks))
    fragment.forEach((node) => {
      const trim = trimNext
      trimNext = false
      if (!isPill(node)) {
        if (node.isText && trim && node.text?.startsWith(' ')) text(node.text.slice(1), node.marks)
        else nodes.push(node.isLeaf ? node : node.copy(settle(node.content)))
        return
      }
      const { id, title } = node.attrs as PillAttrs
      if (id && seen.has(id)) {
        // The duplicate goes with one of the spaces around it ("b [x] c" → "b c").
        const last = nodes.at(-1)
        if (last?.isText && last.text?.endsWith(' ')) {
          nodes.pop()
          text(last.text.slice(0, -1), last.marks)
        } else trimNext = true
      } else if (id && keep(id)) {
        seen.add(id)
        nodes.push(node.type.create({ id, pending: null, title }))
      } else nodes.push(schema.text(pillText({ title })))
    })
    return Fragment.from(nodes)
  }
  return new Slice(settle(slice.content), slice.openStart, slice.openEnd)
}

/**
 * Pastes a (settled) slice holding pills, replacing the selection. An attachment goes once in a
 * message: a pasted pill whose id is already there outside the selection moves (the old one goes,
 * in the same undoable edit, with the space before it unless that space touches the paste).
 */
export function pastePills(view: EditorView, slice: Slice) {
  const { state } = view
  const pasted = new Set<string>()
  slice.content.descendants((node) => {
    if (isPill(node) && node.attrs.id) pasted.add(node.attrs.id as string)
  })
  const { from, to } = state.selection
  const moved: { from: number; to: number }[] = []
  state.doc.descendants((node, pos) => {
    if (!isPill(node) || !pasted.has(node.attrs.id as string)) return
    // Inside the selection: the paste replaces it anyway.
    if (pos < to && pos + 1 > from) return
    const range = pillRange(state.doc, pos)
    moved.push(range.to >= from && range.from <= to ? { from: pos, to: pos + 1 } : range)
  })
  const tr = state.tr
  for (const range of moved.reverse()) tr.delete(range.from, range.to)
  view.dispatch(tr.replaceSelection(slice).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'))
}

/** Swaps a pending pill for the upload it became; undo then takes the upload's pill out (and redo puts it back). */
export function settlePill(editor: Editor, pending: string, attrs: Partial<PillAttrs> | null) {
  if (editor.isDestroyed) return
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at === -1 && isPill(node) && node.attrs.pending === pending) at = pos
  })
  if (at === -1) return
  editor.view.dispatch(editor.state.tr.delete(at, at + 1).setMeta('addToHistory', false).setMeta(SYNC_META, true))
  if (!attrs) return
  const type = editor.state.schema.nodes[ATTACHMENT_NODE]
  editor.view.dispatch(editor.state.tr.insert(at, type.create({ id: null, pending: null, title: '', ...attrs })))
}

// ---- a long paste, folded into a pill --------------------------------------------------
// A long text pasted goes in as text (one undo step), then a pending pill takes its place (the next step): one undo
// right after gives the text back, a second takes the paste out. The pill settles in place (attributes only, outside
// the history), so that undo still finds it. Pasting the same text again right after unfolds it too (`pillBeforeCaret`).

/** `text` as paragraphs, for a replace: the slice `insertPlainText` pastes. */
function textSlice(schema: Schema, text: string): Slice {
  const nodes = text.split(/\r\n|\r|\n/).map((line) => schema.nodes.paragraph.create(null, line ? schema.text(line) : undefined))
  return new Slice(Fragment.from(nodes), 1, 1)
}

/** Puts a long paste in as text, then folds it into a pending pill (`attrs`), as two undo steps. */
export function foldPastedText(editor: Editor, text: string, attrs: Partial<PillAttrs>) {
  if (editor.isDestroyed || !text) return
  const { view } = editor
  const from = view.state.selection.from
  const pasted = closeHistory(view.state.tr.replaceSelection(textSlice(view.state.schema, text)).setMeta('uiEvent', 'paste'))
  view.dispatch(pasted)
  const { state } = view
  const to = state.selection.from
  const type = state.schema.nodes[ATTACHMENT_NODE]
  const nodes: PmNode[] = [type.create({ id: null, pending: null, title: '', ...attrs })]
  const before = state.doc.resolve(from).nodeBefore
  if (before && !(before.isText && /\s$/.test(before.text ?? ''))) nodes.unshift(state.schema.text(' '))
  const after = state.doc.resolve(to).nodeAfter
  if (after && !(after.isText && /^\s/.test(after.text ?? ''))) nodes.push(state.schema.text(' '))
  const fold = closeHistory(state.tr.replaceWith(from, to, nodes))
  fold.setSelection(TextSelection.near(fold.doc.resolve(from + nodes.reduce((n, node) => n + node.nodeSize, 0))))
  view.dispatch(fold.scrollIntoView())
}

/** Where the first pill `match` picks is, or -1. */
function findPill(doc: PmNode, match: (attrs: PillAttrs) => boolean): number {
  let at = -1
  doc.descendants((node, pos) => {
    if (at === -1 && isPill(node) && match(node.attrs as PillAttrs)) at = pos
  })
  return at
}

/**
 * A folded paste's upload is in: its pending pill becomes the upload's, in place and outside the history (`attrs`), or,
 * when the upload failed (`null`), the text again. False when the pill is gone (undone, removed).
 */
export function settleFolded(editor: Editor, pending: string, attrs: { id: string; title: string } | null, text: string): boolean {
  if (editor.isDestroyed) return false
  const at = findPill(editor.state.doc, (a) => a.pending === pending)
  if (at === -1) return false
  const tr: Transaction = editor.state.tr
  if (attrs) tr.setNodeAttribute(at, 'id', attrs.id).setNodeAttribute(at, 'pending', null).setNodeAttribute(at, 'title', attrs.title)
  else tr.replace(at, at + 1, textSlice(editor.state.schema, text))
  editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta(SYNC_META, true))
  return true
}

/** The pill right before the caret (a space between allowed) that `match` picks: its position, or -1. */
export function pillBeforeCaret(editor: Editor, match: (attrs: PillAttrs) => boolean): number {
  const { selection, doc } = editor.state
  if (!selection.empty) return -1
  let $pos = selection.$from
  let node = $pos.nodeBefore
  if (node?.isText && node.text === ' ') {
    $pos = doc.resolve($pos.pos - 1)
    node = $pos.nodeBefore
  } else if (node?.isText && node.text?.endsWith(' ')) {
    return -1
  }
  return node && isPill(node) && match(node.attrs as PillAttrs) ? $pos.pos - node.nodeSize : -1
}

/** Unfolds the pill at `pos` into `text`, caret after it, as one undo step (pasting a folded text again). */
export function unfoldPill(editor: Editor, pos: number, text: string) {
  if (editor.isDestroyed) return
  const tr = closeHistory(editor.state.tr.replace(pos, pos + 1, textSlice(editor.state.schema, text)))
  editor.view.dispatch(tr.scrollIntoView())
}

/** Puts `text` before what is written (a skill an app calls), unless it starts with it already, as one undo step; the caret goes to the end. */
export function prependText(editor: Editor, text: string) {
  if (editor.isDestroyed || plainText(editor.state.doc).startsWith(text.trimEnd())) return
  editor.view.dispatch(closeHistory(editor.state.tr.replace(1, 1, textSlice(editor.state.schema, text))))
}

/** Replaces the words with `text` (a quick prompt, text from the palette), keeping the pills after it. */
export function replaceText(editor: Editor, text: string) {
  if (editor.isDestroyed) return
  const { state } = editor
  const pills: PmNode[] = []
  state.doc.descendants((node) => {
    if (isPill(node)) pills.push(node)
  })
  const doc = state.schema.nodeFromJSON(textDoc(text))
  const last = doc.lastChild
  const inline: PmNode[] = []
  for (const pill of pills) {
    inline.push(state.schema.text(' '), pill)
  }
  const paragraphs: PmNode[] = []
  doc.forEach((p) => paragraphs.push(p))
  if (last && inline.length) {
    if (!last.content.size) inline.shift()
    paragraphs[paragraphs.length - 1] = last.copy(last.content.append(Fragment.from(inline)))
  }
  const tr = state.tr.replaceWith(0, state.doc.content.size, paragraphs)
  editor.view.dispatch(tr)
}

/**
 * Starts the editor over on `doc` with no undo history (after sending, or when sending failed),
 * then tells the editor's `update` listeners, as a sync change.
 */
export function resetDraft(editor: Editor, doc: JSONContent) {
  if (editor.isDestroyed) return
  const { state } = editor
  editor.view.updateState(EditorState.create({ doc: state.schema.nodeFromJSON(doc), plugins: state.plugins }))
  editor.emit('update', { editor, transaction: editor.state.tr.setMeta(SYNC_META, true), appendedTransactions: [] })
}

/**
 * Takes out the `length` characters before the caret (an "@word" the menu replaces with a pill), as part of the
 * user's edit, and returns where they were: the pill goes there.
 */
export function cutBeforeCaret(editor: Editor, length: number): number {
  const head = editor.state.selection.head
  const from = Math.max(1, head - length)
  editor.view.dispatch(editor.state.tr.delete(from, head))
  return from
}

/** Puts `text` in place of the `length` characters before the caret (the @ menu going into a folder: "@src/"). */
export function replaceBeforeCaret(editor: Editor, length: number, text: string) {
  const head = editor.state.selection.head
  editor.view.dispatch(editor.state.tr.insertText(text, Math.max(1, head - length), head))
}

/** Replaces the first `length` characters of the first line with `insert` (a "/" command), caret after it. */
export function replaceLeading(editor: Editor, length: number, insert: string) {
  if (editor.isDestroyed) return
  const tr = editor.state.tr.insertText(insert, 1, 1 + length)
  tr.setSelection(TextSelection.create(tr.doc, 1 + insert.length))
  editor.view.dispatch(tr)
  editor.commands.focus()
}

/** Each pill of `texts` (by id) becomes its words where it is, as one edit; the caret stays in its place. */
export function pillsToText(editor: Pick<Editor, 'state' | 'view' | 'isDestroyed'>, texts: ReadonlyMap<string, string>) {
  if (editor.isDestroyed || !texts.size) return
  const { tr, doc, schema } = editor.state
  doc.descendants((node, pos) => {
    const text = isPill(node) && texts.get(node.attrs.id as string)
    if (text) tr.replaceWith(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize), schema.text(text))
  })
  if (tr.docChanged) editor.view.dispatch(tr)
}

/** "Insert as text": the text takes the pill's place (the caret, when it has none), as one undoable edit. */
export function replacePillWithText(editor: Editor, id: string, text: string) {
  if (editor.isDestroyed) return
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at === -1 && isPill(node) && node.attrs.id === id) at = pos
  })
  if (at !== -1) editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at)))
  insertPlainText(editor.view, text)
  editor.commands.focus()
}
