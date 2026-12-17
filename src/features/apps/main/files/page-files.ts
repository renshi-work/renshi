import { existsSync, mkdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { isFilesFolderName } from '../../../../shared/core/legacy-names'
import { servedMediaType } from '../../../../shared/core/media'
import { readFileContent, serveFile } from '../../../files/main'
import { appKey, TESTING_APP, type PagePlace, type AppSource } from '../../shared'
import { appsHost } from '../host'
import { appDataDir, installation } from '../keys/holders'
import { appFile, appFolderIn, existingAppFile, sessionFile, type AppFileRoots } from './app-files'

/** An app's files for its pages (app-files.ts has the rules): shown (`fileUrl`), read, opened and revealed. */

/** The app's folders at a place. A session gone, or not made yet (a draft), gives none of its own. */
export function appFileRoots({ source, sessionId }: PagePlace): AppFileRoots {
  const data = join(appDataDir(source), 'files')
  const folders = sessionId ? appsHost().sessionFolders(sessionId) : undefined
  if (!folders) return { data }
  const kept = source.kind === 'installation' && installation(source.installationId)?.app === TESTING_APP && join(folders.files, KEPT_TEST_BATCHES)
  return { data, session: { ...folders, app: appFolderIn(folders.files, source), ...(kept && { kept }) } }
}

/** Where Renshi's built-in tests kept their batches in a session's files (their kind's `folder`). */
const KEPT_TEST_BATCHES = 'test-batches'

/**
 * The app's own folder in a session's files, made: what its server.ts writes there (`AppSession.filesDir`) its pages
 * in that session show with `fileUrl`, the session's agents can read, and it is deleted with the session.
 */
export function appSessionFilesDir(sessionId: string, source: AppSource): string {
  const folders = appsHost().sessionFolders(sessionId, true)
  if (!folders) throw new Error('That session no longer exists.')
  const dir = appFolderIn(folders.files, source)
  mkdirSync(dir, { recursive: true })
  return dir
}

// ---- fileUrl -------------------------------------------------------------------------------------------------------

/**
 * Which place each running frame is, by the token its file addresses carry. An app's pages share one origin whatever
 * the session they show in, so the address says which: a token only the window gives (never guessed), gone with the frame.
 */
const places = new Map<string, PagePlace>()

export function setFrameFiles(token: string, place: PagePlace | null) {
  if (place) places.set(token, place)
  else places.delete(token)
}

/** The frame may ask for a picture a moment before the window's word on it arrives (another channel). */
async function placeOf(token: string): Promise<PagePlace | undefined> {
  if (!places.has(token)) await wait(250)
  return places.get(token)
}

/** A picture, a video or a sound of the app `key`, for one of its pages. Nothing that renders as a document or runs. */
export async function servePageFile(key: string, token: string, path: string, request: Request): Promise<Response> {
  const place = await placeOf(token)
  if (!place || appKey(place.source) !== key) return new Response(null, { status: 404 })
  let file: string
  try {
    file = appFile(appFileRoots(place), path)
  } catch {
    return new Response(null, { status: 404 })
  }
  const type = servedMediaType(file)
  if (!type) return new Response(null, { status: 403 })
  return serveFile(request, file, type, { 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" })
}

// ---- readFile, showInFiles, showInFolder --------------------------------------------------------------------------

/** One of the app's text files, up to 1 MB. */
export async function readPageFile(place: PagePlace, path: string): Promise<string> {
  const file = existingAppFile(appFileRoots(place), path)
  const content = await readFileContent(dirname(file), basename(file))
  if (content.kind === 'binary') throw new Error('That file is not text: show a picture, a video or a sound with fileUrl().')
  if (content.kind === 'too-large') throw new Error('That file is over 1 MB: read the part you need in server.ts.')
  return content.text
}

/** A file or folder of the session the page shows in, for its Files tab. */
export function locateSessionFile({ sessionId }: PagePlace, path: string): { path: string; folder: boolean } {
  const folders = sessionId ? appsHost().sessionFolders(sessionId) : undefined
  if (!folders) throw new Error('showInFiles() works in a page shown in a session.')
  const found = sessionFile(folders, path)
  if (found.folder && isFilesFolderName(found.path.split('/')[0])) throw new Error('The Files tab does not list that folder: show it with showInFolder().')
  return found
}

/** Shows one of the app's files, or one of its session's, in the file manager. */
export function showPageFile(place: PagePlace, path: string) {
  const roots = appFileRoots(place)
  let found: string
  try {
    found = appFile(roots, path)
    if (!existsSync(found)) throw new Error('That file is not there any more.')
  } catch (err) {
    if (!roots.session) throw err
    try {
      found = resolve(roots.session.folder, sessionFile(roots.session, path).path)
    } catch {
      throw err
    }
  }
  appsHost().showInFolder(found)
}
