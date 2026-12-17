import { useEffect, useMemo, useRef } from 'react'
import { Extension, type Editor } from '@tiptap/react'
import type { RichTextEditorProps } from '@renshi/app-sdk'
import { NoteEditor, writtenHtml } from '@/editor'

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
  className
}: Omit<RichTextEditorProps, 'imageSrc'> & { imageSrc: (src: string) => string }) {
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
      compact
      className={className}
      onChange={(editor) => onChange(read(editor))}
      onReady={(editor) => {
        editor.on('blur', () => blur.current?.())
        onReady?.({
          insert: (html) => editor.chain().focus().insertContent(html).run(),
          focus: () => editor.commands.focus(),
          // ---- SDK 1.6, wave 1: D2 editor (selection, proposals, Ask agent, formats); until then nothing happens.
          selection: () => null,
          propose: async () => 'discarded',
          openAsk: () => {},
          format: () => {}
        })
      }}
    />
  )
}
