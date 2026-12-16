import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Editor } from '@tiptap/react'
import type { Node as PmNode } from '@tiptap/pm/model'
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history'
import type { Transaction } from '@tiptap/pm/state'
import { flash } from '@/lib/flash'
import { resumeFocus } from '@/lib/resume-focus'
import { NoteEditor, REPLACE_META, docText, editorFindTarget, joinFrontMatter, keepDocument, openedMarkdown, resumeDocument, retryMedia, splitFrontMatter, type KeptDocument, type MarkdownSource } from '@/editor'
import type { AddedMedia, CommentAnchor, MediaToAdd } from '../../shared'
import { useFind } from '../../../find/renderer'
import { findLoosely, sameAnchor } from './anchors'
import {
  CommentHighlights,
  commentAt,
  followPassages,
  loadWithoutHistory,
  quoteAnchor,
  resolveTextAnchor,
  setCommentHighlights,
  type CommentHighlight,
  type TextAnchor
} from './document-comments'
import { MediaBar } from './MediaBar'
import { useDocumentMedia } from './use-document-media'
import type { TextViewProps } from './view-props'

/** States around replacements whose comment anchors are kept, for undo and redo. */
const SNAPSHOTS = 100
const EDITOR_EXTENSIONS = [CommentHighlights]

type Range = { from: number; to: number }

/** What the page leaves for the next time. `body`: the text the document was opened on, which every save starts from. */
interface KeptPage extends KeptDocument {
  frontMatter: string
  body: string
  /** The place at the top of the pane, and how far above its edge it starts. */
  top: { pos: number; offset: number } | null
  focused: boolean
}

/** A document kept as data takes about this much more room than its text. */
const KEPT_WEIGHT = 4
/** Room left between the caret and the pane's edge when it is brought into view, in px. */
const CARET_MARGIN = 24

/**
 * A markdown file as a page of the rich editor. It gives back the file's text with only the edited blocks rewritten, its
 * front matter as it was. Comments highlight their passage and stay on it through a replacement.
 */
export function DocumentView({
  text,
  revision,
  readOnly,
  textNow,
  keep,
  showsChange,
  onHandle,
  onEdit,
  marks,
  onComment,
  onAddToChat,
  judges,
  findSlot,
  onFindBottom,
  imageSrc,
  mediaVersion,
  addMedia,
  mediaSlot,
  linkAuthor,
  onOpenInApp,
  onOpenFile
}: TextViewProps & {
  /** Where a picture, video or sound of the document loads from, "" to refuse it (`documentMediaSrc`). */
  imageSrc: (src: string) => string
  /** Changes when files beside the document may have: the missing ones are tried again. */
  mediaVersion: string
  /** Copies a picture, video or sound beside the document; left out while nothing can be added. */
  addMedia?: (media: MediaToAdd) => Promise<AddedMedia>
  /** Where the bar about the media goes, above the text. */
  mediaSlot: HTMLElement | null
  linkAuthor: 'agent' | 'user'
  onOpenInApp?: (href: string) => void
  /** A link to a file was clicked; left out, such links lead nowhere. */
  onOpenFile?: (href: string) => void
}) {
  const [editor, setEditor] = useState<Editor | null>(null)
  /** The document as it is now, after every edit: the passages moved. */
  const [doc, setDoc] = useState<PmNode | null>(null)
  const place = keep?.<KeptPage>('document')
  const [first] = useState(() => place?.get()?.body ?? splitFrontMatter(text).body)
  /** The text the editor was last given, which an edit's text is made from. */
  const source = useRef<{ frontMatter: string; body: string; markdown: MarkdownSource; revision: string } | null>(null)
  const snapshots = useRef<{ doc: PmNode; anchors: Map<string, TextAnchor> }[]>([])

  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const pane = useRef<HTMLDivElement>(null)
  const setPane = useCallback((element: HTMLDivElement | null) => {
    pane.current = element
    setScroller(element)
  }, [])
  const findTarget = useMemo(() => (editor ? editorFindTarget(editor, () => scroller) : null), [editor, scroller])
  const find = useFind({ target: findTarget, scroller, replace: readOnly ? 'disabled' : 'enabled' })
  useEffect(() => onFindBottom(find.bottom), [onFindBottom, find.bottom])

  // ---- the text ------------------------------------------------------------------------------

  const given = useRef({ text, revision, first, place, textNow, showsChange, onEdit })
  useLayoutEffect(() => {
    given.current = { text, revision, first, place, textNow, showsChange, onEdit }
  })
  const onReady = useCallback((ready: Editor) => {
    const { revision: at, first: opened, place: left, textNow: read, showsChange: shows } = given.current
    const now = read()
    const kept = left?.get()
    // Left again since this view was asked for.
    if (kept && kept.body !== opened) loadWithoutHistory(ready, kept.body)
    const markdown = kept && openedMarkdown(ready, kept.body)
    const resume = kept && resumeDocument(ready.state, kept)
    if (markdown && resume) {
      ready.view.dispatch(resume.setMeta('preventUpdate', true))
      source.current = { frontMatter: kept.frontMatter, body: kept.body, markdown, revision: at }
      if (kept.top) scrollTo(ready, pane.current, kept.top)
      if (kept.focused) resumeFocus(() => ready.view.focus())
      // The file says something else by now: undo starts over, as for any text from outside.
      if (joinFrontMatter(kept.frontMatter, markdown.save(ready.state.doc)) !== now) source.current = { ...load(ready, now, shows()), revision: at }
    } else {
      const { frontMatter, body } = splitFrontMatter(now)
      source.current = !kept && body === opened ? { frontMatter, body, markdown: openedMarkdown(ready, body), revision: at } : { ...load(ready, now, false), revision: at }
    }
    setEditor(ready)
    setDoc(ready.state.doc)
  }, [])
  const editing = useRef<Editor | null>(null)
  useLayoutEffect(() => {
    editing.current = editor
  })
  useLayoutEffect(
    () => () => {
      const { current: left } = editing
      const { place: at } = given.current
      if (!left || left.isDestroyed || !source.current || !at) return
      const { frontMatter, body } = source.current
      at.set({ ...keepDocument(left.state), frontMatter, body, top: topOf(left, pane.current), focused: left.view.hasFocus() }, KEPT_WEIGHT * left.state.doc.content.size + body.length)
    },
    []
  )

  // Text from outside is not an undoable step: the history starts over with it (older steps would be replayed on text
  // they were not made for), and so do the states kept for the comments' anchors.
  useLayoutEffect(() => {
    if (!editor || source.current?.revision === revision) return
    source.current = { ...load(editor, given.current.text, given.current.showsChange()), revision }
    snapshots.current = []
    // The page is drawn once more with the passages of the new text.
    setDoc(editor.state.doc)
  }, [editor, revision])

  const onChange = (changed: Editor) => {
    const { current } = source
    if (!current) return
    const edited = changed.state.doc
    onEdit(() => joinFrontMatter(current.frontMatter, current.markdown.save(edited)))
    setDoc(edited)
  }

  useEffect(() => {
    if (editor) retryMedia(editor)
  }, [editor, mediaVersion])

  const media = useDocumentMedia({ editor, doc, imageSrc, add: addMedia })

  useEffect(() => {
    if (!editor || !scroller) return
    onHandle({
      focus: () => editor.view.focus(),
      scroller,
      showCaret: () => showCaret(editor, scroller),
      replaceText(next) {
        const { frontMatter, body } = splitFrontMatter(next)
        // It is not in the page, so neither in its undo.
        if (frontMatter !== source.current?.frontMatter) return false
        replaceDocument(editor, body)
        // Word for word, whatever the blocks would be written as.
        given.current.onEdit(next)
        return true
      }
    })
    return () => onHandle(null)
  }, [editor, scroller, onHandle])

  // ---- comments ------------------------------------------------------------------------------

  const { comments, anchorOf, draft, active, onPick, onPlaces, onMoved, onOutdated, onOrder } = marks
  const latest = useRef({ comments, anchorOf })
  useLayoutEffect(() => {
    latest.current = { comments, anchorOf }
  })
  // A replacement keeps a comment on its passage, which now says something else; its undo / redo puts back the anchor
  // of that state.
  useEffect(() => {
    if (!editor) return
    const follow = ({ transaction: tr }: { transaction: Transaction }) => {
      if (!tr.docChanged) return
      const replacing = !!tr.getMeta(REPLACE_META)
      if (!replacing && !isHistoryTransaction(tr)) return
      const live = latest.current.comments.filter((c) => c.anchor.type === 'text' && c.status !== 'resolved')
      const before = docText(tr.before)
      const anchors = new Map<string, TextAnchor>()
      const ranges = new Map<string, Range>()
      for (const c of live) {
        const anchor = latest.current.anchorOf(c) as TextAnchor
        const range = resolveTextAnchor(before, anchor)
        if (!range) continue
        anchors.set(c.id, anchor)
        ranges.set(c.id, range)
      }
      // Back to a state seen around a replacement (undo / redo): exactly the anchors it had.
      const snapshot = replacing ? undefined : snapshots.current.findLast((s) => s.doc.eq(tr.doc))
      const next = new Map([...followPassages(tr, ranges), ...(snapshot?.anchors ?? [])])
      if (replacing) {
        snapshots.current.push({ doc: tr.before, anchors }, { doc: tr.doc, anchors: new Map([...anchors, ...next]) })
        snapshots.current = snapshots.current.slice(-SNAPSHOTS)
      }
      const changed = [...next].filter(([id, anchor]) => {
        const c = live.find((l) => l.id === id)
        return c && !sameAnchor(anchor, latest.current.anchorOf(c))
      })
      if (changed.length) onMoved(new Map(changed))
    }
    editor.on('transaction', follow)
    return () => void editor.off('transaction', follow)
  }, [editor, onMoved])

  /** Where the draft's passage was selected, for a passage its text alone does not find again. */
  const [drafted, setDrafted] = useState<{ anchor: CommentAnchor; range: Range } | null>(null)
  const startComment = (ed: Editor) => {
    const { from, to } = ed.state.selection
    if (from === to) return
    const anchor = quoteAnchor(ed.state.doc, from, to)
    setDrafted({ anchor, range: { from, to } })
    onComment?.(anchor)
    // The highlight takes over from the selection, and the bubble menu goes with it.
    ed.commands.setTextSelection(to)
  }

  // Clicking a highlighted passage opens its thread; clicking elsewhere in the page closes the one open.
  useEffect(() => {
    if (!editor) return
    const dom = editor.view.dom
    const onClick = (e: MouseEvent) => {
      // Ctrl/⌘-click on a link opens it in Renshi's browser (NoteLinkCard), commented or not.
      if ((e.ctrlKey || e.metaKey) && (e.target as Element).closest('a')?.querySelector('.note-link')) return
      onPick(commentAt(editor.view, e.target as Element))
    }
    dom.addEventListener('click', onClick)
    return () => dom.removeEventListener('click', onClick)
  }, [editor, onPick])
  // On a commented link the thread wins the plain click; its card and Ctrl/⌘-click still open the link.
  const claimsClick = useCallback((target: Element) => !!editor && !!commentAt(editor.view, target), [editor])

  useEffect(() => {
    if (!editor) return
    const { dom } = editor.view
    // Looked up each time: ProseMirror redraws the span.
    const passage = (id: string) => dom.querySelector(`[data-comment="${id}"]`)
    onPlaces({
      context: dom,
      rect: (id) => passage(id)?.getBoundingClientRect() ?? null,
      show: (id) => passage(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
    return () => onPlaces(null)
  }, [editor, onPlaces])

  // Where every passage is now (null when its text is gone), found again in each state of the document. A comment made
  // in the source is found by its words.
  const lines = useMemo(() => text.split('\n').length, [text])
  const ranges = useMemo(() => {
    const map = new Map<string, Range | null>()
    if (!doc) return map
    const dt = docText(doc)
    const find = (anchor: CommentAnchor): Range | null => {
      if (anchor.type === 'text') return resolveTextAnchor(dt, anchor)
      if (anchor.type === 'file') return null
      const at = findLoosely(dt.text, anchor.text, anchor.line / lines)
      return at && { from: dt.pos[at.from], to: dt.pos[at.to - 1] + 1 }
    }
    for (const c of comments) map.set(c.id, find(anchorOf(c)))
    if (draft) map.set('draft', find(draft) ?? (drafted?.anchor === draft ? drafted.range : null))
    return map
  }, [doc, lines, comments, draft, drafted, anchorOf])

  useLayoutEffect(() => {
    if (!editor) return
    const highlights: CommentHighlight[] = []
    for (const c of comments) {
      const range = ranges.get(c.id) ?? null
      if (judges && c.anchor.type === 'text') onOutdated(c.id, !range)
      // Resolved threads are only shown while picked.
      if (range && (c.status !== 'resolved' || active === c.id)) highlights.push({ id: c.id, ...range, tone: c.status === 'resolved' ? 'resolved' : 'comment', active: active === c.id })
    }
    const draftRange = ranges.get('draft')
    if (draftRange) highlights.push({ id: 'draft', ...draftRange, tone: 'draft', active: true })
    setCommentHighlights(editor, highlights)
    onOrder(new Map(comments.map((c) => [c.id, ranges.get(c.id)?.from ?? null])))
  }, [editor, comments, ranges, active, judges, onOutdated, onOrder])

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      {findSlot(find.bar)}
      {mediaSlot && media.message && createPortal(<MediaBar message={media.message} onSave={() => void media.save(media.message?.save?.web ?? [])} onDismiss={media.dismiss} />, mediaSlot)}
      <div ref={setPane} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        {/* Room on the left for the block handle ("+" and grip), which the scroller would clip. */}
        <div className="mx-auto w-full max-w-3xl py-3 pr-5 pl-14 @lg:px-14 @lg:pt-8">
          <NoteEditor
            content={first}
            contentType="markdown"
            extensions={EDITOR_EXTENSIONS}
            imageSrc={imageSrc}
            editable={!readOnly}
            autofocus={false}
            onChange={onChange}
            onComment={onComment && startComment}
            onAddToChat={onAddToChat && ((ed) => onAddToChat({ text: ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to, '\n') }))}
            linkAuthor={linkAuthor}
            claimsClick={claimsClick}
            onOpenInApp={onOpenInApp}
            onOpenFile={onOpenFile}
            media={media.media}
            onReady={onReady}
            className="artifact-prose"
          />
        </div>
      </div>
      {find.marks}
    </div>
  )
}

// ---- the editor ------------------------------------------------------------------------------

/** Shows a file's text as a new start (`loadWithoutHistory`); `show`: the place it changed first comes into view. */
function load(editor: Editor, text: string, show: boolean) {
  const before = editor.state.doc
  const { frontMatter, body } = splitFrontMatter(text)
  loadWithoutHistory(editor, body)
  if (show) showChange(editor, before)
  return { frontMatter, body, markdown: openedMarkdown(editor, body) }
}

/** The place where the document differs first from `before` comes into view and lights up. */
function showChange(editor: Editor, before: PmNode) {
  const { doc } = editor.state
  const start = before.content.findDiffStart(doc.content)
  if (start === null) return
  const $pos = doc.resolve(Math.min(start, doc.content.size))
  // The block at the top of the document, or the one that starts there.
  const element = editor.view.nodeDOM($pos.depth ? $pos.before(1) : $pos.nodeAfter ? $pos.pos : $pos.pos - ($pos.nodeBefore?.nodeSize ?? 0))
  if (!(element instanceof HTMLElement)) return
  element.scrollIntoView({ block: 'center' })
  flash(element)
}

/** The document of `body` in place of this one, as one step of undo: only what differs is replaced. */
function replaceDocument(editor: Editor, body: string) {
  const { state, view } = editor
  const next = state.schema.nodeFromJSON(editor.markdown!.parse(body)) as PmNode
  const start = state.doc.content.findDiffStart(next.content)
  const end = state.doc.content.findDiffEnd(next.content)
  if (start === null || !end) return
  // What is the same at both ends may overlap (a letter taken out of two).
  const overlap = Math.max(0, start - Math.min(end.a, end.b))
  view.dispatch(closeHistory(state.tr).replace(start, end.a + overlap, next.slice(start, end.b + overlap)).scrollIntoView())
}

const topOf = (editor: Editor, pane: HTMLElement | null): KeptPage['top'] => {
  if (!pane || pane.scrollTop === 0) return null
  const { top, left, width } = pane.getBoundingClientRect()
  const at = editor.view.posAtCoords({ left: left + width / 2, top: top + 1 })
  return at && { pos: at.pos, offset: editor.view.coordsAtPos(at.pos).top - top }
}

function scrollTo(editor: Editor, pane: HTMLElement | null, { pos, offset }: NonNullable<KeptPage['top']>) {
  if (!pane) return
  const at = editor.view.coordsAtPos(Math.min(pos, editor.state.doc.content.size))
  pane.scrollTop += at.top - pane.getBoundingClientRect().top - offset
}

function showCaret(editor: Editor, pane: HTMLElement) {
  const caret = editor.view.coordsAtPos(editor.state.selection.head)
  const { top, bottom } = pane.getBoundingClientRect()
  if (caret.bottom > bottom - CARET_MARGIN) pane.scrollTop += caret.bottom - bottom + CARET_MARGIN
  else if (caret.top < top + CARET_MARGIN) pane.scrollTop -= top + CARET_MARGIN - caret.top
}
