import { useLayoutEffect, useRef } from 'react'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { createEditor, type CodeEditorHandle, type Editor } from './editor'
import type { CodeMark } from './marks'
import type { CodeSelection } from './selection'

export interface CodeEditorProps {
  /**
   * The text, with the line endings it has on disk. Give back what `onChange` said; any other text is a change from
   * outside (the agent wrote the file, the user reloaded it): the caret, the scroll and the marks stay with the lines
   * that did not change, and undo never brings the old text back.
   */
  value: string
  /** The file: its language, and its name for a screen reader. Another path is another editor, with no undo history. */
  path: string
  /** The text cannot be changed; selecting, copying, finding and commenting stay. */
  readOnly?: boolean
  /** The user changed the text: all of it, every line with the ending it had (a new one with the file's usual ending). */
  onChange?: (text: string) => void
  marks?: readonly CodeMark[]
  onMarkClick?: (id: string) => void
  /** An edit moved or changed marks: all of them as they are now (`text: ''` when the passage is deleted). */
  onMarksMoved?: (marks: CodeMark[]) => void
  /** The selection, again whenever it moves on screen; null when there is none any more. */
  onSelection?: (selection: CodeSelection | null) => void
  /** The comment key (⌥⌘C) with a selection. */
  onComment?: (selection: CodeSelection) => void
  /** The editor once it is there, null when it goes: for `useFind`, popovers and the focus. */
  onReady?: (editor: CodeEditorHandle | null) => void
}

/** Code, config or Markdown source that can be edited in place, drawn as `CodeLines`. Fills its slot and scrolls. */
export function CodeEditor(props: CodeEditorProps) {
  return <OneFile key={props.path} {...props} />
}

const NO_MARKS: readonly CodeMark[] = []

function OneFile({ value, path, readOnly = false, onChange, marks = NO_MARKS, onMarkClick, onMarksMoved, onSelection, onComment, onReady }: CodeEditorProps) {
  const parent = useRef<HTMLDivElement>(null)
  const editor = useRef<Editor | null>(null)
  const change = useStableCallback((text: string) => onChange?.(text))
  const markClick = useStableCallback((id: string) => onMarkClick?.(id))
  const marksMoved = useStableCallback((moved: CodeMark[]) => onMarksMoved?.(moved))
  const selection = useStableCallback((selected: CodeSelection | null) => onSelection?.(selected))
  const comment = useStableCallback((selected: CodeSelection) => {
    onComment?.(selected)
    return !!onComment
  })
  const ready = useStableCallback((handle: CodeEditorHandle | null) => onReady?.(handle))
  const first = useStableCallback(() => ({ text: value, readOnly }))

  useLayoutEffect(() => {
    const created = createEditor(parent.current!, {
      path,
      ...first(),
      events: { onChange: change, onMarkClick: markClick, onMarksMoved: marksMoved, onSelection: selection, onComment: comment }
    })
    editor.current = created
    ready(created.handle)
    return () => {
      ready(null)
      selection(null)
      editor.current = null
      created.destroy()
    }
  }, [path, first, change, markClick, marksMoved, selection, comment, ready])

  // In this order: new marks are places in the new text.
  useLayoutEffect(() => editor.current?.setText(value), [value])
  useLayoutEffect(() => editor.current?.setReadOnly(readOnly), [readOnly])
  useLayoutEffect(() => editor.current?.setMarks(marks), [marks])

  return <div ref={parent} className="flex min-h-0 min-w-0 flex-1 flex-col" />
}
