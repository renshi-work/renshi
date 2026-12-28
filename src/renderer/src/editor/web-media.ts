import { closeHistory } from '@tiptap/pm/history'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { mediaKindOfAddress, servedMediaType, type MediaKind } from '../../../shared/core/media'
import type { MediaNodeAttrs } from './markdown-media'
import { mediaLook, type ResolveSrc } from './media-view'
import { webLinks } from './note-links'

/*
 * Media a document names by a web address. It never loads from there: it shows as a link until it is saved beside the
 * document (a paste's at once, others on the user's click), and the address is then the copy's wherever it stood.
 */

/** A picture, video or sound of the web, where a document names it. */
export interface WebMedia {
  kind: MediaKind
  href: string
  from: number
  to: number
}

const withoutQuery = (address: string) => address.split(/[?#]/)[0]
const bare = (address: string) => address.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '')

/** Media the gate refused for its web address, and links whose words are only the address of one, in order. */
export function webMedia(doc: PmNode, resolveSrc: ResolveSrc, within: { from: number; to: number } = { from: 0, to: doc.content.size }): WebMedia[] {
  const found: WebMedia[] = []
  doc.nodesBetween(within.from, within.to, (node, pos) => {
    if (node.type.name !== 'image') return
    const look = mediaLook(node.attrs, resolveSrc)
    // A format known not to show here (an SVG badge) stays a link.
    if (look.as === 'link' && (!mediaKindOfAddress(look.href) || servedMediaType(withoutQuery(look.href)))) found.push({ kind: look.kind, href: look.href, from: pos, to: pos + node.nodeSize })
  })
  for (const { href, words, from, to } of webLinks(doc)) {
    if (from < within.from || to > within.to || to - from !== words.length || bare(words) !== bare(href)) continue
    const kind = mediaKindOfAddress(href)
    if (kind && servedMediaType(withoutQuery(href))) found.push({ kind, href, from, to })
  }
  return found.sort((a, b) => a.from - b.from)
}

/** The media a change brought, each address once. */
export function broughtMedia(before: readonly WebMedia[], now: readonly WebMedia[]): WebMedia[] {
  const left = new Map<string, number>()
  for (const { href } of before) left.set(href, (left.get(href) ?? 0) + 1)
  const brought = new Map<string, WebMedia>()
  for (const media of now) {
    const known = left.get(media.href) ?? 0
    if (known) left.set(media.href, known - 1)
    else if (!brought.has(media.href)) brought.set(media.href, media)
  }
  return [...brought.values()]
}

/** "photo" of "photo.jpg", of a path or an address too. */
export function nameWithoutExtension(path: string): string {
  const name = withoutQuery(path).split(/[\\/]/).at(-1) ?? ''
  let read = name
  try {
    read = decodeURIComponent(name)
  } catch {
    // A `%` that is only a character.
  }
  return read.replace(/(?<=.)\.[a-z\d]+$/i, '')
}

/**
 * The copies in place of the web's addresses (`saved`: the copy's `src` by address), everywhere they stand, in one step of
 * undo; null when none is left. What a node says of its media stays; its source text is written anew.
 */
export function showSavedTr(state: EditorState, saved: ReadonlyMap<string, string>, resolveSrc: ResolveSrc): Transaction | null {
  const tr = closeHistory(state.tr)
  const swapped = (address: string | null | undefined) => (address && saved.get(address.trim())) || address
  for (const { href, from, to } of webMedia(state.doc, resolveSrc).reverse()) {
    const src = saved.get(href)
    if (!src) continue
    const node = state.doc.nodeAt(from)!
    if (node.isText) {
      tr.replaceWith(from, to, state.schema.nodes.image.create({ src, alt: nameWithoutExtension(href) }))
      continue
    }
    const attrs = node.attrs as MediaNodeAttrs
    tr.setNodeMarkup(from, null, { ...attrs, src: swapped(attrs.src), sources: attrs.sources?.map(swapped) ?? null, poster: swapped(attrs.poster), raw: null }, node.marks)
  }
  return tr.docChanged ? tr : null
}

/** The addresses of the web (http, https) the document's pictures are written with, each once, in order. */
export function webPictureSources(doc: PmNode): string[] {
  const found = new Set<string>()
  doc.descendants((node) => {
    const src = node.type.name === 'image' ? ((node.attrs.src as string | null) ?? '').trim() : ''
    if (/^https?:\/\//i.test(src)) found.add(src)
  })
  return [...found]
}

/**
 * Every picture written `from` written `to` instead (a web picture once kept by the owner, or replaced by a file), its
 * source text anew; not a step of undo of its own (undoing the paste takes it out). Null when none is.
 */
export function swapPictureTr(state: EditorState, from: string, to: string, tr: Transaction = state.tr): Transaction | null {
  tr.doc.descendants((node, pos) => {
    if (node.type.name === 'image' && ((node.attrs.src as string | null) ?? '').trim() === from) tr.setNodeMarkup(pos, null, { ...node.attrs, src: to, raw: null }, node.marks)
  })
  return tr.docChanged ? tr.setMeta('addToHistory', false) : null
}

/** Every picture written `src` taken out (a pasted picture that could not be copied); not a step of undo of its own. Null when none is. */
export function withoutPictureTr(state: EditorState, src: string): Transaction | null {
  const tr = state.tr
  const found: { from: number; to: number }[] = []
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'image' && ((node.attrs.src as string | null) ?? '').trim() === src) found.push({ from: pos, to: pos + node.nodeSize })
  })
  for (const { from, to } of found.reverse()) tr.delete(from, to)
  return tr.docChanged ? tr.setMeta('addToHistory', false) : null
}
