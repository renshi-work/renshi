import { useEffect, useMemo, useRef } from 'react'
import { Extension, getHTMLFromFragment, type Editor } from '@tiptap/react'
import { Plugin } from '@tiptap/pm/state'
import { fixTables } from '@tiptap/pm/tables'
import { toast } from 'sonner'
import type { RichTextEditorHandle, RichTextEditorProps, RichTextPictures, RichTextWebPicture } from '@renshi/app-sdk'
import {
  ADDING_SRC,
  addingMedia,
  addMediaAtCaret,
  applyFormat,
  askControls,
  EMPTY_SRC,
  LOADING_SRC,
  NoteEditor,
  sameLayout,
  setSignature,
  showFoundMedia,
  signatureInput,
  signatureMarked,
  signatureOutput,
  swapPictureTr,
  webPictureSources,
  writtenHtml,
  writtenSignature,
  type NoteAsk,
  type NoteSignatures
} from '@/editor'
import type { EditorKey } from '../../../../shared/core/editor-keys'
import type { WebPictureResult } from '../../shared/frame'
import { withPressGrant } from '../press-grant'
import { frameEditorKeys } from './editor-keys'
import type { PictureSources } from './picture-sources'
import { kitPort } from './kit-port'
import { setHandleEditor, setHandlePictures, setHandleSignatures } from './rich-text-editors'
import { PICTURE_MAX_BYTES, PICTURE_TYPES, pictureMedia, WEB_PICTURES_LEFT_OUT, withoutWebPictures } from './rich-text-pictures'
import { pastedWebPictures, WebPictures, webPicturesOnPaste } from './rich-text-web'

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

/** Main's fetch of a paste's web pictures (`webPictures`), asked now: the parent takes the paste as the user's act. */
const fetchWeb = async (urls: string[]) => (await (await kitPort()).ask('webPictures', { urls })) as WebPictureResult[]

const isWebAddress = (src: string) => /^\s*https?:\/\//i.test(src)

/**
 * An editor with `pictures.web`: the pictures of the web a paste brings are fetched, in the paste's own task (the user's
 * act), before ProseMirror puts them in (they show "Adding…" from the start). A paste of picture files is MediaPaste's.
 */
const fetchPastedWebPictures = (web: WebPictures) =>
  Extension.create({
    name: 'fetchPastedWebPictures',
    priority: 900,
    addProseMirrorPlugins() {
      return [
        new Plugin({
          props: {
            handlePaste: (_view, event) => {
              const urls = pastedWebPictures(event.clipboardData?.getData('text/html') ?? '')
              if (urls.length) void web.start(urls)
              return false
            }
          }
        })
      ]
    }
  })

/** A signature editor reads a paste's `<font>` and `<center>` as what they mean (`signatureInput`), as it reads `value`. */
const SignaturePaste = Extension.create({
  name: 'signaturePaste',
  addProseMirrorPlugins() {
    return [new Plugin({ props: { transformPastedHTML: (html) => signatureInput(html) } })]
  }
})

/** A file picker of the page's own, opened on the app's call (`choosePicture`, on the user's press). */
function pickFiles(accept: readonly string[], picked: (files: File[]) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept.join(',')
  input.hidden = true
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])]
    input.remove()
    if (files.length) picked(files)
  })
  input.addEventListener('cancel', () => input.remove())
  document.body.append(input)
  input.click()
}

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

/** What the handle's SDK 1.6 picture and signature methods work with, when the editor has them. */
interface HandleParts {
  web?: WebPictures
  signatures?: NoteSignatures
  choose?: (replace?: string) => void
}

/**
 * The app's handle on one editor (SDK 1.6 adds the selection, proposals, Ask agent, formats, pictures, signature). A
 * page kept hidden by an <Activity> may still hold it once TipTap destroyed its editor: it then changes nothing, until
 * `onReady` gives the next editor's.
 */
function handleOf(editor: Editor, parts: HandleParts): RichTextEditorHandle {
  return {
    insert: (html) => void (!editor.isDestroyed && editor.chain().focus().insertContent(html).run()),
    focus: () => void (!editor.isDestroyed && editor.commands.focus()),
    selection: () => {
      const { from, to, empty } = editor.state.selection
      if (empty || editor.isDestroyed) return null
      const { doc, schema } = editor.state
      return { from, to, html: getHTMLFromFragment(doc.slice(from, to).content, schema), text: doc.textBetween(from, to, '\n', ' ') }
    },
    propose: (range, html) => askControls(editor)?.propose(range, html) ?? Promise.reject(new Error('This editor cannot show a proposed change.')),
    openAsk: (instruction) => void askControls(editor)?.open(instruction),
    format: (mark, value) => void (!editor.isDestroyed && applyFormat(editor, mark, value)),
    settled: () =>
      new Promise<void>((resolve) => {
        const check = () => {
          if (!editor.isDestroyed && (addingMedia(editor.state) || parts.web?.busy())) return
          editor.off('transaction', check)
          editor.off('destroy', check)
          stopWeb?.()
          resolve()
        }
        editor.on('transaction', check)
        editor.on('destroy', check)
        const stopWeb = parts.web?.listen(check)
        check()
      }),
    fetchWebPictures: () => {
      if (!parts.web) return Promise.reject(new Error('fetchWebPictures needs pictures.web.'))
      if (editor.isDestroyed) return Promise.resolve([])
      return parts.web.start(webPictureSources(editor.state.doc).filter((src) => parts.web!.look(src) !== 'adding'))
    },
    choosePicture: (options) => {
      if (!parts.choose) throw new Error('choosePicture needs pictures.')
      parts.choose(options?.replace?.trim() || undefined)
    },
    setSignature: (id) => setSignature(editor, parts.signatures, id)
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
  onFit,
  signatures,
  ask,
  pictures,
  className
}: Omit<RichTextEditorProps, 'imageSrc'> & { sources: PictureSources }) {
  const email = mode === 'mail' || mode === 'signature'
  const html = format !== 'markdown'
  // Read once, as `ask` is: its `run` is the app's, called on the user's press or key only.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const asked = useMemo<NoteAsk | undefined>(() => ask && { presets: ask.presets, run: (request, options) => ask.run(request, options) }, [])
  // Read once, as `pictures` is.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const taken = useMemo(() => pictures && pictureMedia(pictures, { shown: sources.ask, tell, press, ...(pictures.onRefused && { refused: pictures.onRefused }) }), [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fetched = useMemo(() => (pictures && webPicturesOnPaste(mode, format, pictures) === 'fetch' ? webPicturesOf(pictures, sources) : undefined), [])
  const web = fetched?.web
  // Read once, as the editor reads its extensions.
  const extensions = useMemo(
    () => [
      ...(linkAttributes?.length ? [keptLinkAttributes(linkAttributes)] : []),
      ...(webPicturesOnPaste(mode, format, pictures) === 'leave-out' ? [LeaveOutWebPictures] : []),
      ...(web ? [fetchPastedWebPictures(web)] : []),
      ...(mode === 'signature' ? [SignaturePaste] : [])
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )
  // Read once, as `signatures` is: the block's menu and the handle's `setSignature`, their failures said in a toast.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const signed = useMemo<NoteSignatures | undefined>(() => signatures && { ...signatures, onError: (words) => tell(words, 'refused') }, [])
  // An address the app has yet to answer for: asked now, a placeholder until then (`showFoundMedia`). A web picture being
  // fetched shows "Adding…"; one not added (or that the app refuses) an empty frame.
  const imageSrc = useMemo(
    () => (src: string) => {
      const look = web?.look(src)
      if (look) return look === 'adding' ? ADDING_SRC : EMPTY_SRC
      const answer = sources.known(src) ?? (void sources.ask(src), LOADING_SRC)
      return web && !answer && isWebAddress(src) ? EMPTY_SRC : answer
    },
    [sources, web]
  )
  // What the editor starts from: a signature's tags as it reads them, a mail's signature block kept whole.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const content = useMemo(() => (!html ? value : mode === 'signature' ? signatureInput(value) : mode === 'mail' ? signatureMarked(value) : value), [])
  const blur = useRef(onBlur)
  useEffect(() => {
    blur.current = onBlur
  })
  const read = (editor: Editor) => {
    if (editor.isEmpty) return ''
    if (!html) return editor.getMarkdown()
    const written = writtenHtml(editor.getHTML())
    return mode === 'signature' ? signatureOutput(written) : mode === 'mail' ? writtenSignature(written) : written
  }
  return (
    <NoteEditor
      content={content}
      contentType={format}
      extensions={extensions}
      imageSrc={imageSrc}
      media={taken?.media}
      autofocus={autoFocus ? 'end' : false}
      placeholder={placeholder}
      mentions={mentions}
      blockHandle={blockHandle}
      mode={mode}
      signatures={signed}
      ask={asked}
      proposals
      compact
      className={className}
      onChange={(editor) => onChange(read(editor))}
      onReady={(editor) => {
        editor.on('blur', () => blur.current?.())
        fetched?.show(editor)
        claimKeys(editor, [...(email ? (['bold'] as const) : []), ...(asked ? (['ask'] as const) : [])])
        const stop = sources.listen(() => !editor.isDestroyed && showFoundMedia(editor))
        editor.on('destroy', stop)
        const accept = pictures?.accept?.length ? pictures.accept : PICTURE_TYPES
        const add = (files: File[]) => {
          if (!taken || editor.isDestroyed || !editor.isEditable) return
          addMediaAtCaret(editor.view, taken.media, taken.picked(files))
          editor.commands.focus()
        }
        // A file chosen in place of a picture not added (`replace`), else at the caret.
        const choose = (replace?: string) => {
          if (!taken) return
          taken.pressed()
          pickFiles(accept, (files) => (replace ? void replacePicture(editor, taken, files, replace, web) : add(files)))
        }
        const handle = handleOf(editor, { web, signatures: signed, ...(taken && { choose }) })
        setHandleEditor(handle, editor)
        if (taken) setHandlePictures(handle, { accept, pressed: taken.pressed, add })
        if (mode === 'mail' && signed) setHandleSignatures(handle, { signatures: signed })
        // A signature as read: does the editor write back what it was given? (It never writes it back by itself.)
        if (mode === 'signature' && onFit) onFit(!fixTables(editor.state) && sameLayout(value, read(editor)))
        onReady?.(handle)
      }}
    />
  )
}

/**
 * The editor's web pictures (`pictures.web`): fetched by main, kept through `pictures.add`, swapped in the text. `show`
 * gives them the editor once it shows: what they redraw and swap.
 */
function webPicturesOf(pictures: RichTextPictures, sources: PictureSources): { web: WebPictures; show: (editor: Editor) => void } {
  let shown: Editor | null = null
  const live = () => (shown && !shown.isDestroyed ? shown : null)
  const web = new WebPictures({
    fetch: fetchWeb,
    press,
    accept: pictures.accept?.length ? pictures.accept : PICTURE_TYPES,
    maxBytes: pictures.maxBytes ?? PICTURE_MAX_BYTES,
    add: async (picture, grant) => {
      // The call keeping it is made in this task: it names the user's act (`withPressGrant`).
      const { src } = await withPressGrant(grant, () => pictures.add(picture))
      if (typeof src !== 'string' || !src) throw new Error('This picture could not be added.')
      await sources.ask(src)
      return src
    },
    swap: (from, to) => {
      const editor = live()
      const tr = editor && swapPictureTr(editor.state, from, to)
      if (tr) editor.view.dispatch(tr)
    },
    changed: () => {
      const editor = live()
      if (editor) showFoundMedia(editor)
    },
    settled: (failed: RichTextWebPicture[]) => pictures.onWebPictures?.(failed)
  })
  return {
    web,
    show: (editor) => {
      shown = editor
    }
  }
}

/** The first file chosen, kept by the app, in place of every picture written `replace`. */
async function replacePicture(editor: Editor, taken: NonNullable<ReturnType<typeof pictureMedia>>, files: File[], replace: string, web: WebPictures | undefined) {
  const [first] = await taken.picked(files.slice(0, 1))
  if (!first || editor.isDestroyed) return
  try {
    const { src } = await taken.media.add(first.media)
    const tr = swapPictureTr(editor.state, replace, src)
    if (tr) editor.view.dispatch(tr)
    web?.forget(replace)
  } catch (err) {
    taken.media.onRefused([err instanceof Error ? err.message : String(err)])
  }
}
