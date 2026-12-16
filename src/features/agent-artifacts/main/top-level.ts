import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { servedMediaType } from '../../../shared/core/media'
import { MAX_FILE } from '../../files/main'

/**
 * Which files at the top of the artifacts folder are artifacts: all of them, but for what nobody wrote to be read
 * (hidden files, what the OS, an editor or a save in progress leaves there) and for the pictures, videos and sounds a
 * markdown document beside them shows, which are read in that document.
 */

export const isMarkdown = (name: string) => /\.(md|markdown)$/i.test(name)

/** ".DS_Store", "Thumbs.db", "~$plan.docx", "plan.md~", "plan.md.tmp.8123", "data.csv.part". */
const LEFTOVER = /^\.|^~\$|~$|\.(tmp|swp|part|crdownload)(\.[^.]+)*$|^(thumbs\.db|desktop\.ini)$/i

export const isLeftover = (name: string) => LEFTOVER.test(name)

/**
 * Every address a markdown text loads something from: images, HTML media and their posters, reference definitions.
 * Runs in main on what the agent wrote: a pattern stops where the next one could start (`[`, `<`), so the time grows
 * with the text, not with its square.
 */
function loadedBy(markdown: string): string[] {
  const found: string[] = []
  for (const pattern of [
    /!\[[^[\]]*\]\(\s*(?:<([^<>\n]+)>|([^)\s]+))/g,
    /\b(?:src|srcset|poster)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi,
    /^[ \t>]*\[[^[\]]+\]:\s*(?:<([^<>\n]+)>|(\S+))/gm
  ]) {
    for (const match of markdown.matchAll(pattern)) found.push(match[1] ?? match[2])
  }
  return found
}

/** The name of a file right beside the document, or null for any other address. */
function besideDocument(address: string): string | null {
  const path = address.trim().split(/[?#]/)[0].replace(/^(\.\/)+/, '')
  if (!path || /[\\/]|^[a-z][a-z\d+.-]*:/i.test(path)) return null
  try {
    return decodeURIComponent(path).toLowerCase()
  } catch {
    return path.toLowerCase()
  }
}

/** The names (lower case) of the files a document shows from beside it. */
export const shownBy = (markdown: string): string[] => loadedBy(markdown).flatMap((address) => besideDocument(address) ?? [])

/** A document's first part, at most as much of it as the app shows. */
export function readStart(path: string, limit = MAX_FILE): string {
  const handle = openSync(path, 'r')
  try {
    const bytes = Buffer.allocUnsafe(Math.min(statSync(path).size, limit))
    return bytes.toString('utf8', 0, readSync(handle, bytes, 0, bytes.length, 0))
  } finally {
    closeSync(handle)
  }
}

/** The first `# ` heading, without the `#`s that may close it. */
export function headingIn(markdown: string): string | undefined {
  const line = /^#[ \t]+(\S.*)$/m.exec(markdown)?.[1].trimEnd()
  if (!line) return undefined
  // By hand: a pattern for "spaces, then #s, then the end" tries every space of a long line again.
  let end = line.length
  while (end > 0 && line[end - 1] === '#') end--
  return line.slice(0, end).trimEnd() || undefined
}

/** The files of the artifacts folder that are artifacts, and which of the others a document shows. Keeps what each document showed, so only changed ones are read again. */
export class TopLevel {
  private shown = new Map<string, { mtime: number; names: string[] }>()

  /** `files`: the names at the top of `root`. */
  listed(root: string, files: string[]): string[] {
    const names = files.filter((name) => !isLeftover(name))
    const media = names.filter((name) => servedMediaType(name))
    if (!media.length) return names
    const shown = new Set(names.filter(isMarkdown).flatMap((name) => this.shownIn(join(root, name))))
    return names.filter((name) => !servedMediaType(name) || !shown.has(name.toLowerCase()))
  }

  private shownIn(path: string): string[] {
    const known = this.shown.get(path)
    try {
      const mtime = statSync(path).mtimeMs
      if (known?.mtime === mtime) return known.names
      const names = shownBy(readStart(path))
      this.shown.set(path, { mtime, names })
      return names
    } catch {
      // Being written or gone: what it last showed.
      return known?.names ?? []
    }
  }
}
