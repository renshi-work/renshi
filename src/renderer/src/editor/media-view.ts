import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Editor, NodeViewRenderer } from '@tiptap/react'
import type { Node as PmNode } from '@tiptap/pm/model'
import { ImageIcon, ImageOffIcon, VideoIcon, VideoOffIcon, VolumeOffIcon, Volume2Icon, type LucideIcon } from 'lucide-react'
import { isWebUrl } from '../../../shared/core/links'
import { mediaKindOfAddress, type MediaKind } from '../../../shared/core/media'
import { cleanStyle } from './html-tree'

/*
 * How a document shows an image, a video or a sound (MarkdownImage's node view, plain DOM). What loads is decided by
 * one gate, the owner's `resolveSrc`: an address it refuses never reaches an element that would fetch it. A refused
 * web address reads as a link; anything else that cannot be shown is a quiet placeholder.
 */

/** A media node's attributes, as far as showing it goes. */
export interface MediaAttrs {
  /** From the tag; unset for `![alt](src)`, whose extension says it. */
  kind?: MediaKind | null
  src?: string | null
  alt?: string | null
  title?: string | null
  width?: string | null
  height?: string | null
  /** Its inline style, as a signature keeps it (`cleanStyle`): a picture's size, its border. */
  style?: string | null
  /** A player's other files, in order of preference. */
  sources?: string[] | null
  poster?: string | null
  loop?: boolean | null
  muted?: boolean | null
}

/** The address to load for a file, by its `src` as written: "" refuses it, `LOADING_SRC` waits (the owner is still finding it). */
export type ResolveSrc = (src: string) => string

/**
 * What a gate gives for a file whose address its owner is still finding (an app's picture added since the text
 * loaded): a placeholder in its place until the owner calls `showFoundMedia`. Never loaded by anything.
 */
export const LOADING_SRC = 'about:blank#loading'
/**
 * What a gate gives for a picture of the web being fetched to be kept (an app's `pictures.web`): "Adding…" in its place
 * until `showFoundMedia`. Never loaded.
 */
export const ADDING_SRC = 'about:blank#adding'
/** What a gate gives for a picture that could not be added (a web picture not fetched): an empty frame its size. */
export const EMPTY_SRC = 'about:blank#empty'

/** What the document shows for a media node. `urls`: what the gate let through. */
export type MediaLook =
  | { as: 'media'; kind: MediaKind; urls: string[] }
  | { as: 'loading'; kind: MediaKind }
  | { as: 'adding'; kind: MediaKind }
  | { as: 'empty'; kind: MediaKind; name: string }
  | { as: 'link'; kind: MediaKind; href: string; words: string }
  | { as: 'missing'; kind: MediaKind; path: string; name: string }

export function mediaLook(attrs: MediaAttrs, resolveSrc: ResolveSrc): MediaLook {
  const all = [attrs.src, ...(attrs.sources ?? [])].filter((src): src is string => !!src?.trim())
  const src = all[0]?.trim() ?? ''
  const kind = attrs.kind ?? mediaKindOfAddress(src) ?? 'image'
  const urls = [...new Set(all.map(resolveSrc).filter(Boolean))]
  if (urls[0] === LOADING_SRC) return { as: 'loading', kind }
  if (urls[0] === ADDING_SRC) return { as: 'adding', kind }
  if (urls[0] === EMPTY_SRC) return { as: 'empty', kind, name: `${attrs.alt || attrs.title || src}, not added` }
  if (urls.length) return { as: 'media', kind, urls }
  const said = attrs.alt || attrs.title || ''
  if (isWebUrl(src)) return { as: 'link', kind, href: src, words: said || src }
  return missing(attrs, kind)
}

function missing(attrs: MediaAttrs, kind: MediaKind): MediaLook {
  const src = attrs.src?.trim() || attrs.sources?.[0]?.trim() || ''
  // The data itself says nothing: its type is enough.
  const path = /^data:/i.test(src) ? src.split(/[;,]/)[0] : src
  const said = attrs.alt || attrs.title || ''
  return { as: 'missing', kind, path: path || said || kind, name: `${said || path || kind}, not shown` }
}

const markup = (icon: LucideIcon) => renderToStaticMarkup(createElement(icon, { 'aria-hidden': true }))
const ICONS: Record<MediaKind, { shown: string; missing: string }> = {
  image: { shown: markup(ImageIcon), missing: markup(ImageOffIcon) },
  video: { shown: markup(VideoIcon), missing: markup(VideoOffIcon) },
  audio: { shown: markup(Volume2Icon), missing: markup(VolumeOffIcon) }
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...children: (Node | string)[]) {
  const el = document.createElement(tag)
  if (className) el.className = className
  el.append(...children)
  return el
}

function icon(svg: string, className: string) {
  const el = element('span', className)
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML = svg
  return el
}

/** A web link drawn as the document's others (note-links.ts), with the kind's icon. `href` null inside a link that has its own. */
function linkElement(look: Extract<MediaLook, { as: 'link' }>, href: string | null): HTMLElement {
  const mark = element('span', 'note-link-mark', icon(ICONS[look.kind].shown, 'note-link-icon'), '\u2060')
  const words = element('span', 'note-link', look.words)
  if (!href) return element('span', '', mark, words)
  const a = element('a', MEDIA_LINK, mark, words)
  a.href = href
  a.rel = 'noopener noreferrer nofollow'
  return a
}

/** The class of a web address's own link, which is no link of the text: NoteLinkCard reads its `href`. */
export const MEDIA_LINK = 'note-media-link'

const NAMES: Record<MediaKind, string> = { image: 'Image', video: 'Video', audio: 'Sound' }

/** `not found`: the file was looked for; `not shown`: its address is not one a document may load. */
function missingElement(look: Extract<MediaLook, { as: 'missing' }>, why: 'not found' | 'not shown'): HTMLElement {
  const words = element('span', 'note-media-words', element('span', 'note-media-title', `${NAMES[look.kind]} ${why}`), element('span', 'note-media-path', look.path))
  const el = element('span', 'note-media-missing', icon(ICONS[look.kind].missing, 'note-media-icon'), words)
  el.setAttribute('role', 'img')
  el.setAttribute('aria-label', look.name)
  return el
}

const LOADING_WORDS: Record<MediaKind, string> = { image: 'Loading picture…', video: 'Loading video…', audio: 'Loading sound…' }

/** Media whose address is on its way: the look of a file being added (media-paste.ts). */
function loadingElement(kind: MediaKind, words = LOADING_WORDS[kind]): HTMLElement {
  const el = element('span', 'note-adding', words)
  el.setAttribute('role', 'status')
  return el
}

/** A picture not added: an empty frame of its size (its width and height, or its style's), saying nothing loads. */
function emptyElement(look: Extract<MediaLook, { as: 'empty' }>, attrs: MediaAttrs): HTMLElement {
  const el = element('span', 'note-media-empty')
  el.setAttribute('role', 'img')
  el.setAttribute('aria-label', look.name)
  el.title = look.name
  const style = cleanStyle(attrs.style)
  if (style) el.setAttribute('style', style)
  const px = (value: string | null | undefined) => size(value) && (/%$/.test(value!) ? value! : `${value}px`)
  if (px(attrs.width)) el.style.width = px(attrs.width)!
  if (px(attrs.height)) el.style.height = px(attrs.height)!
  return el
}

/** A size as HTML takes it: pixels or a percentage. */
const size = (value: string | null | undefined) => (value && /^\d+(\.\d+)?%?$/.test(value) ? value : null)

function mediaElement(look: Extract<MediaLook, { as: 'media' }>, attrs: MediaAttrs, resolveSrc: ResolveSrc): HTMLElement {
  const el = document.createElement(look.kind === 'image' ? 'img' : look.kind)
  const set = (name: string, value: string | null | undefined) => value && el.setAttribute(name, value)
  set('title', attrs.title)
  if (look.kind !== 'audio') {
    set('width', size(attrs.width))
    set('height', size(attrs.height))
  }
  const style = cleanStyle(attrs.style)
  if (style) el.setAttribute('style', style)
  if (el instanceof HTMLImageElement) {
    el.alt = attrs.alt ?? ''
    // Its own width, for the least a table cell may shrink it to (tiptap.css): CSS alone cannot ask for it.
    el.addEventListener('load', () => el.style.setProperty('--image-width', `${el.naturalWidth}px`))
    el.src = look.urls[0]
    return el
  }
  const player = el as HTMLVideoElement | HTMLAudioElement
  player.controls = true
  player.preload = 'metadata'
  player.loop = !!attrs.loop
  player.muted = !!attrs.muted
  set('aria-label', attrs.alt)
  if (player instanceof HTMLVideoElement) set('poster', attrs.poster && resolveSrc(attrs.poster))
  if (look.urls.length === 1) player.src = look.urls[0]
  else {
    for (const url of look.urls) {
      const source = document.createElement('source')
      source.src = url
      player.append(source)
    }
  }
  return player
}

/** Each editor's media that could not load, to try again (`retryMedia`). */
const failures = new WeakMap<Editor, Set<() => void>>()
/** Each editor's media waiting for its address (`LOADING_SRC`), drawn again by `showFoundMedia`. */
const loading = new WeakMap<Editor, Set<() => void>>()

/** Tries again the media that failed: the agent often writes a page before it copies the files it shows. */
export function retryMedia(editor: Editor) {
  for (const retry of [...(failures.get(editor) ?? [])]) retry()
}

/** The owner found addresses it was looking for: the media waiting for them are drawn again. */
export function showFoundMedia(editor: Editor) {
  for (const draw of [...(loading.get(editor) ?? [])]) draw()
}

/** `draw` is called again at the next `showFoundMedia` (a view that waits for an address, a signature's pictures). */
export function whenMediaFound(editor: Editor, draw: () => void): () => void {
  const waiting = loading.get(editor) ?? new Set()
  loading.set(editor, waiting)
  waiting.add(draw)
  return () => void waiting.delete(draw)
}

const isPlayer = (target: EventTarget | null) => target instanceof HTMLMediaElement

export const mediaView =
  (resolveSrc: ResolveSrc): NodeViewRenderer =>
  ({ node: first, editor }) => {
    let node: PmNode = first
    const dom = element('span', 'note-media')
    dom.contentEditable = 'false'
    const failed = failures.get(editor) ?? new Set()
    failures.set(editor, failed)
    const waiting = loading.get(editor) ?? new Set()
    loading.set(editor, waiting)

    // Alone on its line, a placeholder is a box as wide as the page (tiptap.css); in a sentence, a word of it.
    const markAlone = () => {
      const others = [...(dom.parentNode?.childNodes ?? [])].filter((n) => n !== dom && !(n instanceof HTMLElement && /ProseMirror-(separator|trailingBreak)/.test(n.className)))
      dom.toggleAttribute('data-alone', !others.length && dom.parentElement?.localName === 'p' && !dom.closest('table'))
    }

    const draw = () => {
      failed.delete(draw)
      waiting.delete(draw)
      const attrs = node.attrs as MediaAttrs
      const look = mediaLook(attrs, resolveSrc)
      dom.dataset.media = look.as === 'media' ? look.kind : look.as
      if (look.as === 'loading' || look.as === 'adding') {
        waiting.add(draw)
        dom.replaceChildren(look.as === 'adding' ? loadingElement(look.kind, 'Adding…') : loadingElement(look.kind))
        requestAnimationFrame(markAlone)
        return
      }
      if (look.as === 'empty') {
        // Drawn again when the picture is added after all (Try again, a file chosen).
        waiting.add(draw)
        dom.replaceChildren(emptyElement(look, attrs))
        return
      }
      if (look.as === 'media') {
        dom.replaceChildren(mediaElement(look, attrs, resolveSrc))
        return
      }
      // Inside a web link, that link's address wins, as in the chat.
      const linked = node.marks.some((m) => m.type.name === 'link' && isWebUrl(m.attrs.href as string | undefined))
      dom.replaceChildren(look.as === 'link' ? linkElement(look, linked ? null : look.href) : missingElement(look, 'not shown'))
      requestAnimationFrame(markAlone)
    }
    dom.addEventListener(
      'error',
      (e) => {
        const target = e.target as HTMLElement
        // A player with several files fails with the last one; an icon is not the media.
        if (!dom.contains(target) || (target instanceof HTMLSourceElement && target.nextElementSibling)) return
        const attrs = node.attrs as MediaAttrs
        const look = mediaLook(attrs, resolveSrc)
        dom.dataset.media = 'missing'
        dom.replaceChildren(missingElement(missing(attrs, look.kind) as Extract<MediaLook, { as: 'missing' }>, 'not found'))
        markAlone()
        failed.add(draw)
      },
      // `error` does not bubble.
      true
    )
    draw()
    return {
      dom,
      // Redrawn only when it changes: a comment highlighted around it must not stop a video.
      update: (next) => {
        if (!next.sameMarkup(node)) return false
        node = next
        return true
      },
      // A player's clicks and keys are its own; a drag passing over it is the page's.
      stopEvent: (e) => isPlayer(e.target) && !/^(drag|drop)/.test(e.type),
      destroy: () => {
        failed.delete(draw)
        waiting.delete(draw)
      }
    }
  }
