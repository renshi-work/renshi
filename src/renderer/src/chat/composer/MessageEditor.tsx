import { useContext, useEffect, useRef, useState } from 'react'
import { EditorContent, NodeViewWrapper, useEditor, type Editor, type JSONContent, type ReactNodeViewProps, type UseEditorOptions } from '@tiptap/react'
import { splitBlock } from '@tiptap/pm/commands'
import type { UploadItem } from '../../../../features/uploads/shared'
import { AttachmentPill, AttachmentPillContext } from '@/chat/composer/AttachmentPill'
import { isLongPaste } from '../../../../features/uploads/shared'
import { pasteUploads } from '../../../../features/uploads/renderer'
import { DictationTextExtension } from '../../../../features/dictation/renderer'
import { composerTakesDrop, isPlainPaste } from '@/chat/composer/use-file-attach'
import { hasInlineText } from '@/attachables'
import { useSettings } from '@/hooks/use-settings'
import {
  AttachmentNode,
  MessageLinks,
  MessagePlaceholder,
  SYNC_META,
  messageStarterKit,
  insertPlainText,
  jsonPillIds,
  pastePills,
  pillIds,
  plainText,
  createTextRelay,
  refreshPlaceholder,
  selectionPillIds,
  setCommandMenuOpen,
  settlePasted,
  sliceHasPills,
  textOffset,
  type PillAttrs
} from '@/chat/composer/message-editor'
import { cn } from '@/lib/utils'
import { systemClient } from '@/lib/clients'
import { report as reportFailure } from '@/lib/report'


/** How the pills changed with an edit. `sync`: the app made it (reconcile, reset), not the user. */
export interface PillChange {
  added: string[]
  removed: string[]
  /** Every pill id, in order (a duplicate shows twice). */
  ids: string[]
  sync: boolean
}

/** What the "/" menu follows: the plain text (pills as U+FFFC), the caret's offset in it, focus. */
export interface FieldState {
  text: string
  caret: number
  focused: boolean
}

/** A pill inside the editor: reads what it stands for from `AttachmentPillContext`. */
function AttachmentNodeView({ node, selected, deleteNode, editor }: ReactNodeViewProps) {
  const ctx = useContext(AttachmentPillContext)
  const { id, pending, title } = node.attrs as PillAttrs
  const target = id ? ctx.find(id) : undefined
  const artifact = target && 'artifact' in target ? target.artifact : undefined
  return (
    <NodeViewWrapper as="span" className="mx-px" contentEditable={false} data-drag-handle>
      <AttachmentPill
        sessionId={ctx.sessionId}
        target={target}
        title={title}
        pending={!!pending}
        selected={selected}
        pendingComments={artifact && ctx.pendingComments?.(artifact)}
        onOpen={id && ctx.open ? (element) => ctx.open?.(id, element) : undefined}
        onRemove={editor.isEditable ? deleteNode : undefined}
        onInsertText={id && artifact && hasInlineText(artifact) && ctx.insertText ? () => ctx.insertText?.(id) : undefined}
        noDetails={!!id && ctx.editing === id}
      />
    </NodeViewWrapper>
  )
}

/**
 * The message box of the composer: plain text in lines
 * with attachments as pills where they were put (TipTap, no formatting). Enter or mod+Enter
 * (Settings → sending) calls `onSubmit`, Shift+Enter adds a line, an IME composition never sends.
 * Copy, cut and paste move pills like words (ProseMirror's own clipboard: a pill this field's
 * `AttachmentPillContext` does not take, `pastable`, pastes as its `[title]`; `onCopy` hears which
 * pills a copy or cut put on the clipboard). Other pastes: files, images and long texts (with pills
 * or not) go to `onUploads` (without it, everything pastes as plain text), anything else as plain
 * text, never HTML; mod+shift+V is always plain text. Drops of files
 * and artifacts are left to the enclosing `useFileAttach` (the drop cursor shows where they land).
 * The rest of the composer drives it through the editor given to `onReady` (chat/composer/message-editor).
 */
export function MessageEditor({
  content,
  placeholder,
  autofocus = true,
  ariaLabel = 'Message',
  className,
  commandMenuOpen,
  onChange,
  onFieldState,
  onKeyDown,
  onSubmit,
  onUploads,
  onCopy,
  onReady
}: {
  /** Read when the editor is created. */
  content: JSONContent | undefined
  placeholder: string
  autofocus?: boolean
  ariaLabel?: string
  /** On the scrolling box around the text (padding, max height). */
  className?: string
  /** Lets an enclosing dialog leave Escape to the "/" menu (`data-command-menu="open"`). */
  commandMenuOpen?: boolean
  onChange: (doc: JSONContent, change: PillChange) => void
  onFieldState?: (state: FieldState) => void
  /** Gets each key first (the "/" menu); true when it handled it. */
  onKeyDown?: (event: KeyboardEvent) => boolean
  onSubmit: () => void
  onUploads?: (items: UploadItem[]) => void
  /** After each copy or cut: the ids of the pills it put on the clipboard (none included). */
  onCopy?: (ids: string[]) => void
  onReady?: (editor: Editor) => void
}) {
  const { sendWith } = useSettings()
  const pills = useContext(AttachmentPillContext)
  const callbacks = useRef({ onChange, onFieldState, onKeyDown, onSubmit, onUploads, onCopy, onReady, sendWith, pills })
  useEffect(() => {
    callbacks.current = { onChange, onFieldState, onKeyDown, onSubmit, onUploads, onCopy, onReady, sendWith, pills }
  })
  const lastIds = useRef<string[]>(jsonPillIds(content))
  // The placeholder plugin reads it on each redraw.
  const [placeholderText] = useState(() => createTextRelay(placeholder))

  const report = (editor: Editor, focused = editor.isFocused) => {
    const { state } = editor
    callbacks.current.onFieldState?.({ text: plainText(state.doc), caret: textOffset(state.doc, state.selection.head), focused })
  }

  // The label the field reads (the queue's editors are numbered, and their number changes).
  const label = useRef(ariaLabel)
  // The editor's options, built once: @tiptap/react compares them on every render and, when they differ (a new
  // `extensions` array or `editorProps` object), calls `setOptions`, which updates the ProseMirror view each time.
  const [options] = useState<UseEditorOptions>(() => ({
    extensions: [
      messageStarterKit(),
      AttachmentNode.configure({ view: AttachmentNodeView }),
      MessageLinks,
      MessagePlaceholder.configure({ text: placeholderText.get }),
      // Dictated words: tentative at the caret, then landed (features/dictation). Idle unless a dictation drives it.
      DictationTextExtension
    ],
    content,
    autofocus: autofocus ? 'end' : false,
    editorProps: {
      // A function, so the label and the placeholder can change without new options (see the effects below).
      attributes: () => ({
        class: 'message-field outline-none',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label.current,
        // On screen it may be cut with an ellipsis (tiptap.css).
        ...(placeholderText.get() && { 'aria-placeholder': placeholderText.get() }),
        spellcheck: 'true'
      }),
      handleKeyDown: (view, event) => {
        if (callbacks.current.onKeyDown?.(event)) return true
        if (isPlainPaste(event)) {
          reportFailure(systemClient.clipboardText().then((text) => insertPlainText(view, text)), 'Could not paste')
          return true
        }
        if (event.key !== 'Enter' || event.isComposing || view.composing) return false
        const mod = event.metaKey || event.ctrlKey
        if (!event.shiftKey && (callbacks.current.sendWith === 'enter' ? !mod : mod)) {
          callbacks.current.onSubmit()
          return true
        }
        // Shift+Enter, and the other Enter when it does not send: a new line.
        return splitBlock(view.state, view.dispatch)
      },
      handlePaste: (view, event, slice) => {
        const data = event.clipboardData
        if (!data) return false
        const { onUploads } = callbacks.current
        const text = data.getData('text/plain')
        // A long text stays an upload even when pills came with it (they read `[title]` in it).
        if (sliceHasPills(slice) && !(onUploads && isLongPaste(text))) {
          pastePills(view, slice)
          return true
        }
        if (onUploads && pasteUploads(data, onUploads)) return true
        insertPlainText(view, text)
        return true
      },
      // Pills from another field (paste, drop): kept when this one knows them, else their `[title]`.
      // A drag inside this field moves its own pills as they are.
      transformPasted: (slice, view) => {
        if (view.dragging) return slice
        const { pills } = callbacks.current
        return settlePasted(slice, view.state.schema, (id) => (pills.pastable ? pills.pastable(id) : !!pills.find(id)))
      },
      handleDOMEvents: {
        // Then ProseMirror copies (or cuts) the selection itself.
        copy: (view) => {
          callbacks.current.onCopy?.(selectionPillIds(view.state))
          return false
        },
        cut: (view) => {
          callbacks.current.onCopy?.(selectionPillIds(view.state))
          return false
        }
      },
      // Files, artifacts and app items dropped on the text are the composer's (useFileAttach), at the drop point.
      handleDrop: (_view, event) => composerTakesDrop(event.dataTransfer?.types ?? [])
    },
    onUpdate: ({ editor: e, transaction }) => {
      const ids = pillIds(e.state.doc)
      const before = lastIds.current
      lastIds.current = ids
      const change: PillChange = {
        added: ids.filter((id) => !before.includes(id)),
        removed: before.filter((id) => !ids.includes(id)),
        ids,
        sync: !!transaction.getMeta(SYNC_META)
      }
      callbacks.current.onChange(e.getJSON(), change)
      report(e)
    },
    onSelectionUpdate: ({ editor: e }) => report(e),
    onFocus: ({ editor: e }) => report(e, true),
    onBlur: ({ editor: e }) => report(e, false)
  }))
  // Created once: later prop changes reach it through the refs and the effects below.
  const editor = useEditor(options, [])

  useEffect(() => {
    callbacks.current.onReady?.(editor)
    // Mounted with the focus already in it (autofocus): the "/" menu knows.
    report(editor)
  }, [editor])

  useEffect(() => {
    placeholderText.set(placeholder)
    refreshPlaceholder(editor)
  }, [editor, placeholder, placeholderText])

  useEffect(() => setCommandMenuOpen(editor, !!commandMenuOpen), [editor, commandMenuOpen])

  useEffect(() => {
    label.current = ariaLabel
    if (!editor.isDestroyed) editor.view.dom.setAttribute('aria-label', ariaLabel)
  }, [editor, ariaLabel])

  return <EditorContent editor={editor} className={cn('cursor-text overflow-y-auto', className)} />
}
