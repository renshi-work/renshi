import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { keptFile } from '../../features/files/main'
import { containedPath, isInside, retryLocked } from '../platform'
import { mediaKind, servedMediaType } from '../../shared/core/media'
import { isFilesFolderName } from '../../shared/core/legacy-names'

/**
 * Makes the session's files folder (`.renshi`, or `.renshi/sessions/<id>`: sessions/briefing.ts `filesDir`) and has it and `.renshi`
 * ignore themselves in git: these are working files.
 */
export function ensureFilesDir(filesDir: string): string {
  const renshi = renshiFolder(filesDir)
  retryLocked(() => mkdirSync(filesDir, { recursive: true }))
  ignoreAll(filesDir)
  if (renshi !== resolve(filesDir)) ignoreAll(renshi)
  return filesDir
}

/**
 * Writes `dir/.gitignore` as `*` unless it already is: rewriting it on every attach would have OneDrive sync the folder
 * again each time, and hold it while the next folder is made there.
 */
function ignoreAll(dir: string): void {
  const file = join(dir, '.gitignore')
  try {
    if (readFileSync(file, 'utf8') === IGNORE_ALL) return
  } catch {
    // missing: written below
  }
  retryLocked(() => writeFileSync(file, IGNORE_ALL))
}

const IGNORE_ALL = '*\n'

/**
 * The `.renshi` folder holding a session files folder, which is exactly `<cwd>/.renshi` or `<cwd>/.renshi/sessions/<id>`
 * (or the same under the folder's old name, `FILES_FOLDERS`). Anything else throws: the `*` .gitignore written there
 * would hide a whole project from git.
 */
function renshiFolder(filesDir: string): string {
  const dir = resolve(filesDir)
  if (isFilesFolderName(basename(dir))) return dir
  const sessions = dirname(dir)
  if (basename(sessions) === 'sessions' && isFilesFolderName(basename(dirname(sessions)))) return dirname(sessions)
  throw new Error(`Not a session files folder: ${filesDir}`)
}

/** A new folder for one Attachable: <session files folder>/<its kind's folder>/<time>-<id>. */
export function attachableDir(filesDir: string, folder: string, id: string, at: number): string {
  const stamp = new Date(at).toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const dir = join(ensureFilesDir(filesDir), folder, `${stamp}-${id.slice(0, 8)}`)
  // Windows: OneDrive or an antivirus can hold the folder just made for a moment (EPERM), DUC-1521.
  retryLocked(() => mkdirSync(dir, { recursive: true }))
  return dir
}

export function artifactImage(artifact: { dir: string }, file: string): string | null {
  const path = keptFile(artifact.dir, file)
  const type = mediaKind(path) === 'image' && servedMediaType(path)
  if (!type || !existsSync(path)) return null
  return `data:${type};base64,${readFileSync(path).toString('base64')}`
}

// ---- renshi-artifact:// protocol -------------------------------------------------

/**
 * Scheme the renderer loads artifact media from: renshi-artifact://file/<sessionId>/<artifactId>/<file>,
 * renshi-artifact://agent/<sessionId>/<agentArtifactId>/<file> for the agent's artifacts,
 * renshi-artifact://project/<sessionId>/<path> for the session's folder and renshi-artifact://tool/<sessionId>/<file>
 * for the images its tools returned (both `serveSessionFile`).
 */
export const ARTIFACT_SCHEME = 'renshi-artifact'
/** Legacy vQA name, kept for data saved before the rename: served as `ARTIFACT_SCHEME` is. */
export const LEGACY_ARTIFACT_SCHEME = 'vqa-artifact'

/** What the protocol serves: media and PDFs, never SVG, HTML or text, which would render as documents (text previews use IPC). */
const servedType = (path: string) => (extname(path).toLowerCase() === '.pdf' ? 'application/pdf' : servedMediaType(path))

/**
 * Serves one image, video, sound or PDF of an artifact to the app window, with Range support so
 * a player can seek. `find` looks the artifact up; it throws for unknown
 * sessions or artifacts. Paths that leave the artifact's folder are refused.
 */
export async function serveArtifactFile(
  request: Request,
  find: (sessionId: string, artifactId: string, host: string) => { dir: string }
): Promise<Response> {
  const fail = (status: number) => new Response(null, { status })
  let path: string
  try {
    const url = new URL(request.url)
    const [sessionId, artifactId, ...rest] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    if (!sessionId || !artifactId || !rest.length) return fail(400)
    const artifact = find(sessionId, artifactId, url.host)
    const file = rest.join('/')
    try {
      path = keptFile(artifact.dir, file)
    } catch {
      // Inside the folder by its name but out of it through a link: refused, not missing.
      const linkOut = resolve(artifact.dir).split(sep).some(isFilesFolderName) && containedPath(artifact.dir, file)
      return fail(linkOut ? 403 : 404)
    }
    // Symlinks must not lead out of the artifact's folder either (checked again here, as the file is opened).
    const [real, realDir] = await Promise.all([realpath(path), realpath(artifact.dir)])
    if (!isInside(realDir, real)) return fail(403)
  } catch {
    return fail(404)
  }
  return serveMedia(request, path)
}

/**
 * The same for a file named by its session alone: of the folder it works in, or an image a tool returned. `find` gives its
 * real path; it throws for an unknown session and for a file that is not served (missing, outside the folder by its name
 * or through a link, git's or Renshi's own).
 */
export async function serveSessionFile(request: Request, find: (sessionId: string, file: string) => string): Promise<Response> {
  let path: string
  try {
    const [sessionId, ...rest] = new URL(request.url).pathname.split('/').filter(Boolean).map(decodeURIComponent)
    if (!sessionId || !rest.length) return new Response(null, { status: 400 })
    path = find(sessionId, rest.join('/'))
  } catch {
    return new Response(null, { status: 404 })
  }
  return serveMedia(request, path)
}

/** One media file, whole or the range asked for; anything that is not a served type is refused. */
async function serveMedia(request: Request, path: string): Promise<Response> {
  const fail = (status: number) => new Response(null, { status })
  const type = servedType(path)
  if (!type) return fail(403)
  const info = await stat(path).catch(() => null)
  if (!info?.isFile()) return fail(404)

  const size = info.size
  const headers: Record<string, string> = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' }
  const body = (start: number, end: number) =>
    Readable.toWeb(createReadStream(path, { start, end })) as unknown as ReadableStream<Uint8Array>

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range')?.trim() ?? '')
  if (!range || (!range[1] && !range[2])) {
    if (!size) return new Response(null, { status: 200, headers: { ...headers, 'Content-Length': '0' } })
    return new Response(body(0, size - 1), { status: 200, headers: { ...headers, 'Content-Length': String(size) } })
  }
  let start: number
  let end: number
  if (!range[1]) {
    // "bytes=-500": the last 500 bytes.
    start = Math.max(0, size - Number(range[2]))
    end = size - 1
  } else {
    start = Number(range[1])
    end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
  }
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
  }
  return new Response(body(start, end), {
    status: 206,
    headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) }
  })
}
