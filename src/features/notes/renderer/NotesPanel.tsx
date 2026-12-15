import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Editor, JSONContent } from '@tiptap/react'
import { ScrollArea } from '@renshi/design/components/scroll-area'
import { Spinner } from '@renshi/design/components/spinner'
import { NoteEditor, editorFindTarget } from '@/editor'
import { useFind } from '../../find/renderer'
import { notesClient } from './client'
import { report } from '@/lib/report'
import { useOpenInBrowser } from '@/workspace/open-in-browser'

const SAVE_DELAY = 500

/**
 * The Notes tab: a free-form notepad per session, saved by the main process
 * (`userData/notes/<session>.json`) half a second after typing stops and when the tab goes away.
 * Notes stay with the user: the agent does not see them.
 */
export function NotesPanel({ sessionId }: { sessionId: string }) {
  const [content, setContent] = useState<{ doc: JSONContent | undefined } | null>(null)
  const openInBrowser = useOpenInBrowser()
  const pending = useRef<JSONContent | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    let cancelled = false
    notesClient.get(sessionId).then(
      (notes) => !cancelled && setContent({ doc: notes?.doc as JSONContent | undefined }),
      () => !cancelled && setContent({ doc: undefined })
    )
    return () => {
      cancelled = true
    }
  }, [sessionId])

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    if (pending.current) report(notesClient.save(sessionId, pending.current), 'Could not save the notes')
    pending.current = null
  }, [sessionId])
  useEffect(() => flush, [flush])

  const onChange = useCallback(
    (editor: Editor) => {
      pending.current = editor.getJSON()
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, SAVE_DELAY)
    },
    [flush]
  )

  // Find and replace (⌘F, ⌥⌘F): the row under the tab strip, the marks along the scrollbar.
  const [editor, setEditor] = useState<Editor | null>(null)
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  const scrollArea = useCallback((el: HTMLDivElement | null) => setScroller(el?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null), [])
  const target = useMemo(() => (editor ? editorFindTarget(editor, () => scroller) : null), [editor, scroller])
  const find = useFind({ target, scroller, replace: 'enabled' })

  if (!content) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner />
      </div>
    )
  }
  return (
    <>
      {find.bar}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ScrollArea className="min-h-0 flex-1" ref={scrollArea}>
          <div className="mx-auto w-full max-w-3xl px-16 pt-12" onBlur={flush}>
            <NoteEditor content={content.doc} onChange={onChange} onReady={setEditor} linkAuthor="user" onOpenInApp={openInBrowser} />
          </div>
        </ScrollArea>
        {find.marks}
      </div>
    </>
  )
}
