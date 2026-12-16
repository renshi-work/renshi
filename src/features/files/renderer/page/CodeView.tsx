import { useEffect, useMemo, useRef, useState } from 'react'
import type { CommentAnchor, PageComment } from '../../shared'
import { CodeEditor, type CodeEditorHandle, type CodeMark, type CodeSelection, type KeptCode } from '@/components/code-editor'
import { useFind } from '../../../find/renderer'
import { findLines, findLoosely, lineAnchor, type LineAnchor, type Lines } from './anchors'
import { SelectionToolbar } from './SelectionToolbar'
import type { TextViewProps } from './view-props'

/** Where an anchor is in the text; a passage of the rich page is found in its source by its words. */
function linesOf(text: string, anchor: CommentAnchor): Lines | null {
  if (anchor.type === 'line') return findLines(text, anchor)
  if (anchor.type === 'file') return null
  const doc = text.replace(/\r\n?/g, '\n')
  const at = findLoosely(doc, anchor.quote)
  if (!at) return null
  const from = doc.slice(0, at.from).split('\n').length
  const passage = doc.slice(at.from, at.to)
  return { from, to: from + passage.split('\n').length - 1, column: at.from - (doc.lastIndexOf('\n', at.from - 1) + 1), text: passage }
}

/**
 * Code, config, text or a document's source in the code editor, with the comments on its lines. The editor moves the
 * marks with the edits; `findLines` places them when the text is opened.
 */
export function CodeView({ name, text, revision, readOnly, textNow, keep, showsChange, onHandle, onEdit, marks, onComment, onAddToChat, judges, findSlot, onFindBottom }: TextViewProps) {
  const [editor, setEditor] = useState<CodeEditorHandle | null>(null)
  const [selection, setSelection] = useState<CodeSelection | null>(null)
  const find = useFind({ target: editor?.find ?? null, scroller: editor?.scroller ?? null, replace: readOnly ? 'disabled' : 'enabled' })
  useEffect(() => onFindBottom(find.bottom), [onFindBottom, find.bottom])
  useEffect(() => {
    onHandle(editor)
    return () => onHandle(null)
  }, [editor, onHandle])
  const place = keep?.<KeptCode>('code')

  const { comments, anchorOf, draft, active, onPick, onPlaces, onMoved, onOutdated, onOrder } = marks
  /** Where each comment is: found once, then followed by the editor. Looked for again when it was not there. */
  const [places, setPlaces] = useState<ReadonlyMap<string, Lines | null>>(new Map())
  const known = useRef<{ places: ReadonlyMap<string, Lines | null>; revision: string }>({ places: new Map(), revision: '' })
  const latest = useRef(text)
  useEffect(() => {
    latest.current = text
  })
  useEffect(() => {
    const next = new Map<string, Lines | null>()
    const anchors = new Map<string, CommentAnchor>()
    for (const c of comments) {
      const placed = known.current.places.get(c.id)
      const again = placed === undefined || ((placed === null || !placed.text) && known.current.revision !== revision)
      const anchor = anchorOf(c)
      const place = again ? linesOf(latest.current, anchor) : placed
      next.set(c.id, place)
      // Found on another line than it was left: the text above it changed while it was not shown here.
      if (again && place && anchor.type === 'line' && place.from !== anchor.line) anchors.set(c.id, anchorAt(place, anchor))
    }
    if (judges && anchors.size) onMoved(anchors)
    known.current = { places: next, revision }
    // After the editor: what it says of the marks in a new text (moved, or gone) comes first.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPlaces(next)
  }, [comments, anchorOf, revision, judges, onMoved])

  useEffect(() => {
    for (const c of comments) {
      const place = places.get(c.id)
      if (judges && c.anchor.type === 'line' && place !== undefined) onOutdated(c.id, !place?.text && !(place && c.anchor.text === ''))
    }
    onOrder(new Map(comments.map((c) => [c.id, orderOf(places.get(c.id))])))
  }, [comments, places, judges, onOutdated, onOrder])

  const codeMarks = useMemo(() => {
    const shown = (c: PageComment) => c.status !== 'resolved' || active === c.id
    const list: CodeMark[] = []
    for (const c of comments) {
      const place = places.get(c.id)
      if (place && shown(c)) list.push({ id: c.id, ...place, ...(active === c.id && { tone: 'active' as const }) })
    }
    if (draft?.type === 'line') list.push({ id: 'draft', from: draft.line, to: draft.end ?? draft.line, text: draft.text, column: draft.column, tone: 'draft' })
    return list
  }, [comments, places, active, draft])

  const onMarksMoved = (moved: CodeMark[]) => {
    // An old version shows: nothing moved in the file.
    if (!judges) return
    const next = new Map(known.current.places)
    const anchors = new Map<string, CommentAnchor>()
    for (const mark of moved) {
      if (!next.has(mark.id)) continue
      const place = { from: mark.from, to: mark.to, column: mark.column ?? 0, text: mark.text }
      next.set(mark.id, place)
      const comment = comments.find((c) => c.id === mark.id)
      if (comment?.anchor.type === 'line') anchors.set(mark.id, anchorAt(place, comment.anchor))
    }
    known.current = { ...known.current, places: next }
    setPlaces(next)
    onMoved(anchors)
  }

  useEffect(() => {
    if (!editor) return onPlaces(null)
    onPlaces({ context: editor.scroller, rect: (id) => editor.markRect(id), show: (id) => editor.showMark(id) })
    return () => onPlaces(null)
  }, [editor, onPlaces])

  const comment = (selected: CodeSelection) => {
    setSelection(null)
    onComment?.(lineAnchor(latest.current, selected))
  }

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {findSlot(find.bar)}
      <CodeEditor
        value={text}
        path={name}
        readOnly={readOnly}
        onChange={onEdit}
        marks={codeMarks}
        onMarkClick={onPick}
        onMarksMoved={onMarksMoved}
        onSelection={setSelection}
        onComment={onComment && comment}
        keep={place && { get: place.get, set: (kept) => place.set(kept, kept.state.doc.length), text: textNow }}
        showsChange={showsChange}
        onReady={setEditor}
      />
      {find.marks}
      {selection && !draft && (onComment || onAddToChat) && (
        <SelectionToolbar
          selection={selection}
          scroller={editor?.scroller ?? null}
          onComment={onComment && (() => comment(selection))}
          onAddToChat={onAddToChat && (() => onAddToChat({ text: selection.text, lines: { from: selection.from, to: selection.to } }))}
        />
      )}
    </div>
  )
}

/** A comment's anchor at another place, as it was made: whole lines, or a part of one. */
const anchorAt = ({ from, to, column, text }: Lines, anchor: LineAnchor): LineAnchor => ({
  type: 'line',
  line: from,
  ...(to > from && { end: to }),
  text,
  ...((anchor.column !== undefined || column > 0) && { column })
})

const orderOf = (place: Lines | null | undefined) => (place?.text ? place.from + Math.min(place.column, 9999) / 10_000 : null)
