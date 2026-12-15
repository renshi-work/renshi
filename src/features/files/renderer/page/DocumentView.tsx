import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import type { Node as PmNode } from '@tiptap/pm/model'
import { isHistoryTransaction } from '@tiptap/pm/history'
import type { Transaction } from '@tiptap/pm/state'
import { NoteEditor, REPLACE_META, docText, editorFindTarget, joinFrontMatter, openedMarkdown, retryMedia, splitFrontMatter, type MarkdownSource } from '@/editor'
import type { CommentAnchor } from '../../shared'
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
import type { TextViewProps } from './view-props'

/** States around replacements whose comment anchors are kept, for undo and redo. */
const SNAPSHOTS = 100
const EDITOR_EXTENSIONS = [CommentHighlights]

type Range = { from: number; to: number }

/**
 * A markdown file as a page of the rich editor. It gives back the file's text with only the edited blocks rewritten, its
 * front matter as it was. Comments highlight their passage and stay on it through a replacement.
 */
export function DocumentView({
  text,
  revision,
  readOnly,
  onEdit,
  marks,
  onComment,
  onAddToChat,
  judges,
  findSlot,
  onFindBottom,
  imageSrc,
  mediaVersion,
  linkAuthor,
  onOpenInApp,
  onOpenFile
}: TextViewProps & {
  /** Where a picture, video or sound of the document loads from, "" to refuse it (`documentMediaSrc`). */
  imageSrc: (src: string) => string
  /** Changes when files beside the document may have: the missing ones are tried again. */
  mediaVersion: string
  linkAuthor: 'agent' | 'user'
  onOpenInApp?: (href: string) => void
  /** A link to a file was clicked; left out, such links lead nowhere. */
  onOpenFile?: (href: string) => void
}) {
  const [editor, setEditor] = useState<Editor | null>(null)
  /** The document as it is now, after every edit: the passages moved. */
  const [doc, setDoc] = useState<PmNode | null>(null)
  const [first] = useState(() => splitFrontMatter(text).body)
  /** The text the editor was last given, which an edit's text is made from. */
  const source = useRef<{ frontMatter: string; markdown: MarkdownSource; revision: string } | null>(null)
  const snapshots = useRef<{ doc: PmNode; anchors: Map<string, TextAnchor> }[]>([])

  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const findTarget = useMemo(() => (editor ? editorFindTarget(editor, () => scroller) : null), [editor, scroller])
  const find = useFind({ target: findTarget, scroller, replace: readOnly ? 'disabled' : 'enabled' })
  useEffect(() => onFindBottom(find.bottom), [onFindBottom, find.bottom])

  // ---- the text ------------------------------------------------------------------------------

  const given = useRef({ text, revision })
  useLayoutEffect(() => {
    given.current = { text, revision }
  })
  const onReady = useCallback((ready: Editor) => {
    const { text: now, revision: at } = given.current
    const { frontMatter, body } = splitFrontMatter(now)
    source.current = { frontMatter, markdown: openedMarkdown(ready, body), revision: at }
    setEditor(ready)
    setDoc(ready.state.doc)
  }, [])

  // Text from outside is not an undoable step: the history starts over with it (older steps would be replayed on text
  // they were not made for), and so do the states kept for the comments' anchors.
  useLayoutEffect(() => {
    if (!editor || source.current?.revision === revision) return
    const { frontMatter, body } = splitFrontMatter(given.current.text)
    loadWithoutHistory(editor, body)
    source.current = { frontMatter, markdown: openedMarkdown(editor, body), revision }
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
      <div ref={setScroller} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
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
            onReady={onReady}
            className="artifact-prose"
          />
        </div>
      </div>
      {find.marks}
    </div>
  )
}
