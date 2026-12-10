import { fileExtension } from '../../files/shared'
import type { Upload, UploadProblem, UploadRef } from './types'

/** A file larger than this is kept as a struck-through chip and left out of the message. */
export const UPLOAD_MAX_BYTES = 100 * 1024 * 1024
/**
 * A folder is copied whole up to this many files and bytes (every level); past either it is kept as
 * a struck-through chip and left out of the message, like a file over UPLOAD_MAX_BYTES.
 */
export const UPLOAD_FOLDER_MAX_FILES = 5000
export const UPLOAD_FOLDER_MAX_BYTES = 500 * 1024 * 1024
/** What a folder's copy leaves out, at any level: version control, dependencies, the OS's own files. */
export const UPLOAD_SKIPPED_NAMES = new Set(['.git', '.hg', '.svn', 'node_modules', '.DS_Store', 'Thumbs.db', 'desktop.ini'])

/**
 * Images one message sends to the agent as images. Past it, every image of the message goes only as
 * its path (the agent opens them with its own tools): image data is resent with the conversation on
 * every turn, paths cost almost nothing.
 */
export const MESSAGE_IMAGES_MAX = 10

/**
 * A paste longer than this (characters), or with more lines, becomes a pasted text's chip: only what would not fit
 * the message box (it scrolls past about ten lines), so a short stack trace or repro stays editable text.
 */
export const LONG_PASTE_CHARS = 2000
export const LONG_PASTE_LINES = 12

/**
 * Images are scaled down to fit this (long side, px) and this many bytes, so no agent refuses them.
 * The 5 MB the API allows counts the base64 text, a third larger than the file.
 */
export const IMAGE_MAX_SIDE = 8000
export const IMAGE_MAX_BYTES = ((5 * 1024 * 1024) / 4) * 3
/**
 * Claude gets every image at most this large (long side, px), as Claude Code sends a pasted one: past
 * 20 images in a request (the whole conversation, resent each turn) the API refuses larger ones.
 */
export const CLAUDE_IMAGE_MAX_SIDE = 2000

/** The types every agent is sent as images with the message. */
export const NATIVE_IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}

export const lineCount = (text: string) => (text ? text.split(/\r\n|\r|\n/).length : 0)

/** Whether pasting `text` makes a "Pasted text" chip rather than going into the message box. */
export function isLongPaste(text: string): boolean {
  return text.length > LONG_PASTE_CHARS || lineCount(text) > LONG_PASTE_LINES
}

/** "Screenshot 2026-11-23 at 09.14.png", in local time, like the OS names screenshots. */
export function screenshotName(at: Date, ext = 'png'): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `Screenshot ${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} at ${pad(at.getHours())}.${pad(at.getMinutes())}.${ext}`
}

/** "png" for "image/png", "jpg" for "image/jpeg"; empty when unknown. */
export function imageExtension(mimeType: string): string {
  const ext = Object.entries(NATIVE_IMAGE_TYPES).find(([, type]) => type === mimeType)?.[0] ?? ''
  return ext === 'jpeg' ? 'jpg' : ext
}

/** A copied image (PNG, JPEG, GIF, WebP), which the app can preview. */
export const isUploadImage = (u: Upload) => u.source === 'file' && !!u.file && fileExtension(u.file) in NATIVE_IMAGE_TYPES

/**
 * An image that goes to the agents as an image, not only as its path: measured when it was copied
 * (so its bytes are an image of that type) and within IMAGE_MAX_SIDE and IMAGE_MAX_BYTES. An image
 * that could not be scaled down that far (a large GIF or WebP) only goes as a path.
 */
export const sendsAsImage = (u: Upload) =>
  isUploadImage(u) && !!u.image && Math.max(u.image.width, u.image.height) <= IMAGE_MAX_SIDE && u.size <= IMAGE_MAX_BYTES

/** What the chip says after the name when the upload is left out of the message. */
export const UPLOAD_PROBLEMS: Record<UploadProblem, string> = {
  'too-large': 'too large',
  unreadable: "can't read"
}

/** How many characters of a pasted text's first line name its chip. */
const PASTE_TITLE_CHARS = 36

/**
 * A pasted text's chip: its first words and its lines ("Error: locator.click: Timeout 30000ms… · 42 lines"); "Pasted
 * text · 42 lines" when it starts with no words (or an older upload kept no excerpt).
 */
export function pastedTextTitle(text: string | undefined, lines: number): string {
  const first = (text ?? '').split(/\r\n|\r|\n/).find((line) => line.trim())?.replace(/\s+/g, ' ').trim() ?? ''
  const words = first.length > PASTE_TITLE_CHARS ? `${first.slice(0, PASTE_TITLE_CHARS).trimEnd()}…` : first
  return `${words || 'Pasted text'} · ${lines} line${lines === 1 ? '' : 's'}`
}

/** What a chip says: the file or folder name, or a pasted text's first words and lines (`pastedTextTitle`). */
export function uploadTitle(u: Upload): string {
  // A named text (an app item attached before app items had their own kind) shows its name.
  if (u.source === 'text' && u.name !== 'Pasted text') return u.name
  return u.source === 'text' ? pastedTextTitle(u.excerpt, u.lines ?? 0) : u.name
}

export const isUpload = (a: { kind: string }): a is Upload => a.kind === 'upload'
export const isUploadRef = (a: { kind: string }): a is UploadRef => a.kind === 'upload-ref'
