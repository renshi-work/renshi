/** Images, video and audio by their file's name: what each one is, and what the app serves over renshi-artifact://. */

export type MediaKind = 'image' | 'video' | 'audio'

/** What the app's own window may load, by extension. Never SVG, which can carry scripts and would render as a document. */
export const SERVED_MEDIA: Readonly<Record<MediaKind, Readonly<Record<string, string>>>> = {
  image: { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' },
  video: { mp4: 'video/mp4', webm: 'video/webm' },
  audio: { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg' }
}

/** Known for what they are, not served: they read as a missing video, not a missing image. */
const OTHERS: Readonly<Record<MediaKind, readonly string[]>> = {
  image: ['svg', 'avif'],
  video: ['mov', 'm4v', 'ogv'],
  audio: ['oga', 'aac', 'flac']
}

const KINDS = ['image', 'video', 'audio'] as const

const extensionOf = (path: string) => /[^/\\]\.([a-z\d]+)$/i.exec(path)?.[1].toLowerCase()

/** What a file is, by its path's extension; null when that does not say. A `#` or a `?` is part of a file's name. */
export function mediaKind(path: string): MediaKind | null {
  const ext = extensionOf(path)
  return (ext && KINDS.find((kind) => Object.hasOwn(SERVED_MEDIA[kind], ext) || OTHERS[kind].includes(ext))) || null
}

/** The same for an address as a document writes it, where `?` and `#` end the path. */
export function mediaKindOfAddress(address: string): MediaKind | null {
  return /^\s*data:/i.test(address) ? null : mediaKind(address.split(/[?#]/)[0])
}

/** The type a file is served as, by its path; null for a file the window may not load this way. */
export function servedMediaType(path: string): string | null {
  const ext = extensionOf(path)
  const kind = ext && KINDS.find((k) => Object.hasOwn(SERVED_MEDIA[k], ext))
  return kind ? SERVED_MEDIA[kind][ext] : null
}
