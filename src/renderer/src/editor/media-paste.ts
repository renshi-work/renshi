import { Extension, type Editor } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import { Plugin, TextSelection, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { AddedMedia, MediaToAdd } from '../../../features/files/shared'
import { errorMessage } from '@/lib/errors'
import { addingKey, followAdding, insertMediaTr, landingOf, selectedOver, spotAt, type Adding, type AddingAction } from './media-insert'
import { attributes } from './markdown-media'
import type { ResolveSrc } from './media-view'
import { broughtMedia, showSavedTr, webMedia, type WebMedia } from './web-media'

/*
 * Pictures, videos and sounds pasted or dropped into a document: its owner copies each file beside it, a placeholder
 * stands where it will show and typing goes on meanwhile (media-insert.ts).
 */

/** A file of a paste or a drop. */
export interface GivenMedia {
  media: MediaToAdd
  /** What its placeholder calls it. */
  name: string
  /** Its description in the document. */
  alt: string
}

/** What an owner that can keep media beside its document gives the editor. */
export interface NoteMedia {
  /** The files a paste or a drop brings, possibly none in the end; null when it is not one of files. */
  read: (data: DataTransfer, way: 'paste' | 'drop') => Promise<GivenMedia[]> | null
  /** Copies one beside the document. Rejects in words for the user. */
  add: (media: MediaToAdd) => Promise<AddedMedia>
  /** Files that were not added, and why. */
  onRefused: (reasons: string[]) => void
  /** A paste brought addresses of media of the web (they show as links), or pictures that can never show here (`lost`). */
  onBrought: (brought: { web: WebMedia[]; lost: number }) => void
  /** "Save image here" on a link's card: the owner calls `saveWebMedia`. */
  onSave: (web: WebMedia[]) => void
}

// ---- what can wait for the page to be editable ------------------------------------------------

const waiting = new WeakMap<EditorView, (() => void)[]>()

/** Changes the document now, or once its page is editable again (the agent was writing the file). */
function whenEditable(view: EditorView, change: () => void) {
  if (view.isDestroyed) return
  if (view.editable) change()
  else waiting.set(view, [...(waiting.get(view) ?? []), change])
}

/** The page became editable: what was copied meanwhile goes in. */
export function settleMedia(view: EditorView) {
  const changes = waiting.get(view) ?? []
  waiting.delete(view)
  for (const change of changes) whenEditable(view, change)
}

// ---- adding files -----------------------------------------------------------------------------

let lastId = 0

const act = (view: EditorView, action: AddingAction) => view.dispatch(view.state.tr.setMeta(addingKey, action).setMeta('addToHistory', false))

const labelOf = (given: GivenMedia[]) => (given.length === 1 ? `Adding ${given[0].name}…` : `Adding ${given.length} files…`)

async function addGiven(view: EditorView, owner: NoteMedia, reading: Promise<GivenMedia[]>, start: Omit<Adding, 'id' | 'label' | 'here'>, scroll: boolean) {
  const id = ++lastId
  act(view, { start: { ...start, id, label: '', here: true } })
  const added: { src: string; alt: string }[] = []
  const refused: string[] = []
  try {
    const given = await reading
    if (!view.isDestroyed && given.length) act(view, { id, label: labelOf(given) })
    // One at a time: they keep their order, and so do the names of those called the same.
    for (const { media, alt } of given) {
      if (view.isDestroyed) return
      try {
        added.push({ src: (await owner.add(media)).src, alt })
      } catch (err) {
        refused.push(errorMessage(err))
      }
    }
  } catch (err) {
    refused.push(errorMessage(err))
  }
  if (view.isDestroyed) return
  if (refused.length) owner.onRefused(refused)
  if (added.length) whenEditable(view, () => insert(view, id, added, scroll))
  else act(view, { end: id })
}

/** Whether files are being added (read, copied by the owner, or waiting for the page to be editable to go in). */
export const addingMedia = (state: EditorState) => !!addingKey.getState(state)?.length

/** Files given another way than a paste (an owner's file picker): added at the caret, over the selection, as pasted. */
export function addMediaAtCaret(view: EditorView, owner: NoteMedia, given: Promise<GivenMedia[]>) {
  const over = selectedOver(view.state)
  const { from } = view.state.selection
  void addGiven(view, owner, given, { ...spotAt(view.state.doc, from), over }, true)
}

function insert(view: EditorView, id: number, added: { src: string; alt: string }[], scroll: boolean) {
  const adding = addingKey.getState(view.state)?.find((a) => a.id === id)
  if (!adding) return
  const tr = insertMediaTr(view.state, adding, added)
  const shows = scroll && adding.here
  view.dispatch(shows ? tr.scrollIntoView() : tr)
  // What is typed next is a step of its own.
  view.dispatch(closeHistory(view.state.tr))
  if (shows) scrollOnceLoaded(view)
}

/** A picture has its height once it is loaded: the caret after it comes back into view, if it is still there. */
function scrollOnceLoaded(view: EditorView) {
  const { doc, selection } = view.state
  const dom = view.nodeDOM(selection.head - 1)
  const onLoad = () => {
    if (!view.isDestroyed && view.state.doc === doc && view.state.selection.eq(selection)) view.dispatch(view.state.tr.scrollIntoView())
  }
  // Neither bubbles.
  for (const type of ['load', 'loadedmetadata']) dom?.addEventListener(type, onLoad, { capture: true, once: true })
}

function placeholder(adding: Adding, block: boolean): HTMLElement {
  const element = document.createElement('span')
  element.className = 'note-adding'
  element.contentEditable = 'false'
  element.setAttribute('role', 'status')
  element.toggleAttribute('data-block', block)
  element.textContent = adding.label
  return element
}

/** The placeholders, each where its media would go now. */
export function addingDecorations(state: EditorState): DecorationSet {
  const adding = addingKey.getState(state)?.filter((a) => a.label) ?? []
  if (!adding.length) return DecorationSet.empty
  return DecorationSet.create(
    state.doc,
    adding.map((a) => {
      const landing = landingOf(state.doc, a)
      const block = landing.in === 'block'
      return Decoration.widget(landing.in === 'fill' ? landing.at + 1 : landing.at, () => placeholder(a, block), { key: `adding ${a.id} ${a.label} ${block}`, side: -1, ignoreSelection: true })
    })
  )
}

// ---- web addresses ----------------------------------------------------------------------------

const IMG = /<img\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi
/** A picture of another page or app that has no address of its own here. Ours (a copy of this editor) say what they are. */
const isLost = (tag: string) => {
  const found = attributes(tag)
  return !found.has('data-renshi-media') && /^\s*(?:data|blob|file|cid):/i.test(found.get('src') ?? '')
}
/** Pages put a tiny one where a picture has yet to load: nothing the user misses. */
const isSpacer = (tag: string) => /^\s*data:.{0,250}$/is.test(attributes(tag).get('src') ?? '')

export const withoutLost = (html: string) => html.replace(IMG, (tag) => (isLost(tag) ? '' : tag))
export const lostPictures = (html: string) => (html.match(IMG) ?? []).filter((tag) => isLost(tag) && !isSpacer(tag)).length

/** Downloads asked for at once: a site that never answers holds up one of them. */
const AT_ONCE = 4

/** Copies media of the web beside the document and shows the copies; the reasons of those that could not be. */
export async function saveWebMedia(editor: Editor, addresses: readonly string[], add: NoteMedia['add'], resolveSrc: ResolveSrc): Promise<string[]> {
  const { view } = editor
  const saved = new Map<string, string>()
  const refused: (string | undefined)[] = addresses.map(() => undefined)
  const left = addresses.entries()
  const saveNext = async () => {
    for (const [i, url] of left) {
      if (view.isDestroyed) return
      try {
        saved.set(url, (await add({ url })).src)
      } catch (err) {
        refused[i] = errorMessage(err)
      }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, saveNext))
  if (saved.size) {
    whenEditable(view, () => {
      const tr = showSavedTr(view.state, saved, resolveSrc)
      if (!tr) return
      view.dispatch(tr)
      view.dispatch(closeHistory(view.state.tr))
    })
  }
  return refused.filter((reason) => reason !== undefined)
}

// ---- the editor -------------------------------------------------------------------------------

export interface MediaPasteOptions {
  /** The owner's, asked at each use; none: pastes and drops are ProseMirror's. */
  media: () => NoteMedia | undefined
  resolveSrc: ResolveSrc
}

export const MediaPaste = Extension.create<MediaPasteOptions>({
  name: 'mediaPaste',
  priority: 1000,

  addOptions() {
    return { media: () => undefined, resolveSrc: (src) => src }
  },

  addProseMirrorPlugins() {
    const { media, resolveSrc } = this.options
    /** mod+shift+V was pressed: the paste to come is of plain text. */
    let plain = false

    /** Tells what ProseMirror's own paste or drop, about to happen, brings. */
    const tellBrought = (view: EditorView, owner: NoteMedia, lost: number) => {
      const before = webMedia(view.state.doc, resolveSrc)
      queueMicrotask(() => {
        if (view.isDestroyed) return
        const web = broughtMedia(before, webMedia(view.state.doc, resolveSrc))
        if (web.length || lost) owner.onBrought({ web, lost })
      })
    }

    return [
      new Plugin<readonly Adding[]>({
        key: addingKey,
        state: { init: () => [], apply: (tr, adding) => followAdding(adding, tr) },
        props: {
          decorations: addingDecorations,
          transformPastedHTML: (html) => (media() ? withoutLost(html) : html),
          handleDOMEvents: {
            keydown: (_, e) => {
              plain = e.shiftKey && e.key.toLowerCase() === 'v'
              return false
            },
            keyup: (_, e) => {
              if (e.key === 'Shift') plain = false
              return false
            }
          },
          handlePaste: (view, event) => {
            const owner = media()
            const asText = plain
            plain = false
            if (!owner || !event.clipboardData) return false
            const given = asText ? null : owner.read(event.clipboardData, 'paste')
            if (given) {
              addMediaAtCaret(view, owner, given)
              return true
            }
            const inCode = view.state.selection.$from.parent.type.spec.code
            tellBrought(view, owner, asText || inCode ? 0 : lostPictures(event.clipboardData.getData('text/html')))
            return false
          },
          handleDrop: (view, event, _slice, moved) => {
            const owner = media()
            // What is dragged out of this text goes where ProseMirror puts it: Chromium makes a file of a dragged picture.
            if (!owner || !event.dataTransfer || moved || view.dragging) return false
            const given = owner.read(event.dataTransfer, 'drop')
            if (given) {
              const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.doc.content.size
              view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(at))))
              view.focus()
              void addGiven(view, owner, given, { ...spotAt(view.state.doc, at), over: null }, false)
              return true
            }
            tellBrought(view, owner, lostPictures(event.dataTransfer.getData('text/html')))
            return false
          }
        }
      })
    ]
  }
})
