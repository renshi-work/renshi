import { useEffect, useMemo, useRef } from 'react'
import { Extension, getHTMLFromFragment, type Editor } from '@tiptap/react'
import type { RichTextEditorHandle, RichTextEditorProps } from '@renshi/app-sdk'
import { applyFormat, askControls, NoteEditor, writtenHtml, type NoteAsk } from '@/editor'
import type { EditorKey } from '../../../../shared/core/editor-keys'
import { frameEditorKeys } from './editor-keys'
import { setHandleEditor } from './rich-text-editors'

/** A link's attributes kept as written, so that the text saved still says them (a mention's id). */
const keptLinkAttributes = (names: string[]) =>
  Extension.create({
    name: 'keptLinkAttributes',
    addGlobalAttributes: () => [
      {
        types: ['link'],
        attributes: Object.fromEntries(
          names.map((name) => [
            name,
            { default: null, parseHTML: (el: HTMLElement) => el.getAttribute(name), renderHTML: (attrs: Record<string, unknown>) => (attrs[name] ? { [name]: attrs[name] } : {}) }
          ])
        )
      }
    ]
  })

/** The app's handle on one editor (SDK 1.6 adds the selection, proposals, Ask agent and formats). */
function handleOf(editor: Editor): RichTextEditorHandle {
  return {
    insert: (html) => editor.chain().focus().insertContent(html).run(),
    focus: () => editor.commands.focus(),
    selection: () => {
      const { from, to, empty } = editor.state.selection
      if (empty || editor.isDestroyed) return null
      const { doc, schema } = editor.state
      return { from, to, html: getHTMLFromFragment(doc.slice(from, to).content, schema), text: doc.textBetween(from, to, '\n', ' ') }
    },
    propose: (range, html) => askControls(editor)?.propose(range, html) ?? Promise.reject(new Error('This editor cannot show a proposed change.')),
    openAsk: (instruction) => void askControls(editor)?.open(instruction),
    format: (mark, value) => void applyFormat(editor, mark, value)
  }
}

/**
 * While the editor has the caret, the frame claims Renshi's menu keys (`frame/kit/editor-keys.ts`): ⌘B in a mail editor
 * (TipTap's own bold takes it), ⌘J with `ask` (its Ask bar at the caret, before the page's Ask agent). None once it
 * blurs or goes.
 */
function claimKeys(editor: Editor, keys: EditorKey[]) {
  if (!keys.length) return
  let release: (() => void) | undefined
  const run = (key: EditorKey) => {
    if (key === 'bold') return applyFormat(editor, 'bold')
    const ask = askControls(editor)
    return !!ask && (ask.open() || ask.active)
  }
  editor.on('focus', () => {
    release?.()
    release = frameEditorKeys().focusEditor({ keys, run })
  })
  const end = () => {
    release?.()
    release = undefined
  }
  editor.on('blur', end)
  editor.on('destroy', end)
  if (editor.isFocused) release = frameEditorKeys().focusEditor({ keys, run })
}

/** RichTextEditor's editor, once TipTap is loaded (RichTextEditor.tsx): the text read back in its own format. */
export default function RichTextBody({
  value,
  format,
  onChange,
  onBlur,
  placeholder,
  autoFocus,
  imageSrc,
  linkAttributes,
  mentions,
  blockHandle,
  onReady,
  mode = 'notes',
  ask,
  className
}: Omit<RichTextEditorProps, 'imageSrc'> & { imageSrc: (src: string) => string }) {
  // Read once, as `ask` is: its `run` is the app's, called on the user's press or key only.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const asked = useMemo<NoteAsk | undefined>(() => ask && { presets: ask.presets, run: (request, options) => ask.run(request, options) }, [])
  // Read once, as the editor reads its extensions.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const extensions = useMemo(() => (linkAttributes?.length ? [keptLinkAttributes(linkAttributes)] : []), [])
  const blur = useRef(onBlur)
  useEffect(() => {
    blur.current = onBlur
  })
  const read = (editor: Editor) => (editor.isEmpty ? '' : format === 'markdown' ? editor.getMarkdown() : writtenHtml(editor.getHTML()))
  return (
    <NoteEditor
      content={value}
      contentType={format}
      extensions={extensions}
      imageSrc={imageSrc}
      autofocus={autoFocus ? 'end' : false}
      placeholder={placeholder}
      mentions={mentions}
      blockHandle={blockHandle}
      mode={mode}
      ask={asked}
      proposals
      compact
      className={className}
      onChange={(editor) => onChange(read(editor))}
      onReady={(editor) => {
        editor.on('blur', () => blur.current?.())
        claimKeys(editor, [...(mode === 'mail' ? (['bold'] as const) : []), ...(asked ? (['ask'] as const) : [])])
        const handle = handleOf(editor)
        setHandleEditor(handle, editor)
        onReady?.(handle)
      }}
    />
  )
}
