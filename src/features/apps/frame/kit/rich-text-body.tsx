import { useEffect, useMemo, useRef } from 'react'
import { Extension, getHTMLFromFragment, type Editor } from '@tiptap/react'
import { Plugin } from '@tiptap/pm/state'
import { toast } from 'sonner'
import type { RichTextEditorHandle, RichTextEditorProps } from '@renshi/app-sdk'
import { addingMedia, addMediaAtCaret, applyFormat, askControls, LOADING_SRC, NoteEditor, showFoundMedia, writtenHtml, type NoteAsk } from '@/editor'
import type { EditorKey } from '../../../../shared/core/editor-keys'
import { frameEditorKeys } from './editor-keys'
import type { PictureSources } from './picture-sources'
import { kitPort } from './kit-port'
import { setHandleEditor, setHandlePictures } from './rich-text-editors'
import { PICTURE_TYPES, pictureMedia, WEB_PICTURES_LEFT_OUT, withoutWebPictures } from './rich-text-pictures'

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

/** Words for the user about the pictures, as the page's toasts (`toast` of `@renshi/ui`). */
const tell = (words: string, tone: 'refused' | 'note') => void (tone === 'refused' ? toast.error(words) : toast(words))

/** The user's paste, drop or pick of pictures, taken by the parent now (`picturePress`): a grant in a chat, else null. */
const press = async (count: number) => (await (await kitPort()).ask('picturePress', { count })) as string | null

/**
 * A mail editor with `pictures`: the pictures of the web a paste or a drop brings are left out (`withoutWebPictures`),
 * said once, unless the editor took its picture files instead (MediaPaste, first, then handles it).
 */
const LeaveOutWebPictures = Extension.create({
  name: 'leaveOutWebPictures',
  addProseMirrorPlugins() {
    let left = 0
    const told = () => {
      if (left) tell(WEB_PICTURES_LEFT_OUT, 'note')
      left = 0
      return false
    }
    return [
      new Plugin({
        props: {
          transformPastedHTML: (html) => {
            const out = withoutWebPictures(html)
            left = out.left
            return out.html
          },
          handlePaste: told,
          handleDrop: told
        }
      })
    ]
  }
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
    format: (mark, value) => void applyFormat(editor, mark, value),
    settled: () =>
      new Promise<void>((resolve) => {
        const check = () => {
          if (!editor.isDestroyed && addingMedia(editor.state)) return
          editor.off('transaction', check)
          editor.off('destroy', check)
          resolve()
        }
        editor.on('transaction', check)
        editor.on('destroy', check)
        check()
      }),
    // STUB (docs/architecture/mail-signatures-plan.md, task A): SDK 1.6's web pictures and signature block.
    fetchWebPictures: () => Promise.reject(new Error('fetchWebPictures is not built yet.')),
    choosePicture: () => {
      throw new Error('choosePicture is not built yet.')
    },
    setSignature: () => Promise.reject(new Error('setSignature is not built yet.'))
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
  sources,
  linkAttributes,
  mentions,
  blockHandle,
  onReady,
  mode = 'notes',
  ask,
  pictures,
  className
}: Omit<RichTextEditorProps, 'imageSrc'> & { sources: PictureSources }) {
  // Read once, as `ask` is: its `run` is the app's, called on the user's press or key only.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const asked = useMemo<NoteAsk | undefined>(() => ask && { presets: ask.presets, run: (request, options) => ask.run(request, options) }, [])
  // Read once, as the editor reads its extensions.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const extensions = useMemo(() => [...(linkAttributes?.length ? [keptLinkAttributes(linkAttributes)] : []), ...(pictures && mode === 'mail' ? [LeaveOutWebPictures] : [])], [])
  // Read once, as `pictures` is.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const taken = useMemo(() => pictures && pictureMedia(pictures, { shown: sources.ask, tell, press }), [])
  // An address the app has yet to answer for: asked now, a placeholder until then (`showFoundMedia`).
  const imageSrc = useMemo(() => (src: string) => sources.known(src) ?? (void sources.ask(src), LOADING_SRC), [sources])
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
      media={taken?.media}
      autofocus={autoFocus ? 'end' : false}
      placeholder={placeholder}
      mentions={mentions}
      blockHandle={blockHandle}
      // STUB (mail-signatures plan, task A): `signature` is mail mode until its own schema lands.
      mode={mode === 'signature' ? 'mail' : mode}
      ask={asked}
      proposals
      compact
      className={className}
      onChange={(editor) => onChange(read(editor))}
      onReady={(editor) => {
        editor.on('blur', () => blur.current?.())
        claimKeys(editor, [...(mode === 'mail' ? (['bold'] as const) : []), ...(asked ? (['ask'] as const) : [])])
        const stop = sources.listen(() => !editor.isDestroyed && showFoundMedia(editor))
        editor.on('destroy', stop)
        const handle = handleOf(editor)
        setHandleEditor(handle, editor)
        if (taken) {
          const add = (files: File[]) => {
            if (editor.isDestroyed || !editor.isEditable) return
            addMediaAtCaret(editor.view, taken.media, taken.picked(files))
            editor.commands.focus()
          }
          setHandlePictures(handle, { accept: pictures?.accept?.length ? pictures.accept : PICTURE_TYPES, pressed: taken.pressed, add })
        }
        onReady?.(handle)
      }}
    />
  )
}
