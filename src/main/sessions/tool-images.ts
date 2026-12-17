import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ToolImage } from '../../shared/core/agents'
import { errorMessage } from '../../shared/core/errors'
import type { TranscriptItem } from '../../shared/core/transcript'
import { imageHeader } from '../../features/uploads/main'
import { containedPath, writeFileAtomic } from '../platform'

/** A larger image is not kept: a server's result is not the user's own file, and the chat only shows it. */
export const TOOL_IMAGE_MAX_BYTES = 20 * 1024 * 1024
/** Nor one of more pixels, however few its bytes: the window would decode some 400 MB to draw its thumbnail. */
export const TOOL_IMAGE_MAX_PIXELS = 100_000_000
/** What one session keeps, all its chats together: a chat that polls a screenshot tool must not fill the disk. */
export const SESSION_IMAGES_MAX = 500
export const SESSION_IMAGES_MAX_BYTES = 500 * 1024 * 1024

const FOLDER = 'tool-images'
/** The names `keep` gives: the content's hash and the type its bytes hold. Nothing else is ever served or removed. */
const NAME = /^[0-9a-f]{64}\.(?:png|jpg|gif|webp)$/

/**
 * The images the agents' tools returned in a session's chats, as files of its folder in Renshi's data folder (`dir`,
 * removed with the session). Named by their content, so the same image is one file, and a branched chat, whose rows are
 * copies, shares the files of the chat it came from.
 */
export class ToolImages {
  constructor(private readonly dir: string) {}

  /** Keeps a result's images (base64), in their order; one that is not kept says why. Never throws. */
  keep(images: string[]): ToolImage[] {
    const sizes = this.files().map((file) => statSync(this.path(file), { throwIfNoEntry: false })?.size ?? 0)
    const used = { images: sizes.length, bytes: sizes.reduce((a, b) => a + b, 0) }
    return images.map((image) => {
      const bytes = Buffer.byteLength(image, 'base64')
      if (bytes > TOOL_IMAGE_MAX_BYTES) return { lost: 'too-large', bytes }
      const data = Buffer.from(image, 'base64')
      // The type it declares is the server's word: only the bytes count.
      const header = imageHeader(data)
      if (!header) return { lost: 'unknown-type', bytes }
      const { type, width, height } = header
      if (width * height > TOOL_IMAGE_MAX_PIXELS) return { lost: 'too-many-pixels', bytes }
      const file = `${createHash('sha256').update(data).digest('hex')}.${type}`
      if (existsSync(this.path(file))) return { file, width, height }
      if (used.images >= SESSION_IMAGES_MAX || used.bytes + bytes > SESSION_IMAGES_MAX_BYTES) return { lost: 'session-full', bytes }
      try {
        writeFileAtomic(this.path(file), data)
      } catch (err) {
        console.error('Could not keep an image a tool returned:', errorMessage(err))
        return { lost: 'unsaved', bytes }
      }
      used.images++
      used.bytes += bytes
      return { file, width, height }
    })
  }

  /** The path of a kept image, for the window (`renshi-artifact://tool`); throws for any other name and for a link. */
  servedFile(file: string): string {
    const path = NAME.test(file) ? containedPath(this.dir, join(FOLDER, file), { real: true }) : undefined
    if (!path || !lstatSync(path).isFile()) throw new Error('No such image.')
    return path
  }

  /** Removes the images no row of `chats` (every chat of the session, closed ones too) names: one was deleted. */
  sweep(chats: TranscriptItem[][]) {
    const named = new Set(chats.flat().flatMap((item) => (item.kind === 'tool' ? (item.images ?? []) : [])).map((image) => ('file' in image ? image.file : '')))
    for (const file of this.files()) if (!named.has(file)) rmSync(this.path(file), { force: true })
  }

  private path(file: string) {
    return join(this.dir, FOLDER, file)
  }

  private files(): string[] {
    try {
      return readdirSync(join(this.dir, FOLDER)).filter((name) => NAME.test(name))
    } catch {
      return []
    }
  }
}
