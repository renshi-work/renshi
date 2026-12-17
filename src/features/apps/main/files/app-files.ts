import { statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { containedPath, isInside, realTarget } from '../../../../main/platform'
import { isFilesFolderName } from '../../../../shared/core/legacy-names'
import type { AppSource } from '../../shared'

/**
 * Which files an app may name, kept free of Electron and of the sessions (page-files.ts gives it the folders). Two
 * folders are the app's: `dataDir` (its installation's or preview's data, what server.ts gets), and one folder of its
 * own in a session's files. A page names a file by the absolute path its server.ts handed over, or by one relative to
 * `dataDir`: the kind to store, since it stays right when the data is copied (an Install, Edit with agent).
 * What counts is where a path really goes: the app's code, and in a session its agents, can write links there.
 */

/** The app's folders at one place: its data, and its folder in the session of the tab it shows in. */
export interface AppFileRoots {
  /** `dataDir` of server.ts: `<app data>/files`. The database beside it is never an app file. */
  data: string
  session?: SessionFolders & {
    app: string
    /** For Testing, which took the built-in tests over: the folder their batches were kept in, read-only (its pages show them). */
    kept?: string
  }
}

/** A session's own folder (a worktree, or the project's) and its files folder (`.renshi/sessions/<id>`). */
export interface SessionFolders {
  folder: string
  files: string
}

/** The app's own folder in a session's files: an installation's, or a preview's. It goes with the session. */
export function appFolderIn(sessionFiles: string, source: AppSource): string {
  const name = source.kind === 'installation' ? source.installationId : `preview-${source.artifactId}`
  return join(sessionFiles, 'apps', name.replace(/[^\w-]/g, '_'))
}

const named = (path: string) => `“${path.length > 200 ? `${path.slice(0, 200)}…` : path}”`

/** Refuses what is no path: nothing, a NUL, or an address (`fileUrl`'s, a `data:` picture). */
function checkPath(path: string) {
  if (!path.trim() || path.includes('\0')) throw new Error('Give the path of a file.')
  if (/^([a-z][a-z\d+.-]*:\/\/|data:|blob:)/i.test(path)) throw new Error('Give the path of the file, not an address such as the one fileUrl() returns.')
}

/** `path` when it really is in `dir`, itself really in the folder Renshi made for it: where it really is. */
function within(dir: string, parent: string, path: string): string | undefined {
  if (!containedPath(parent, dir, { real: true }) || !containedPath(dir, path, { real: true, allowRoot: true })) return undefined
  return realTarget(path)
}

/** Where one of the app's own files really is (it may not exist); throws for any other path. */
export function appFile(roots: AppFileRoots, path: string): string {
  checkPath(path)
  const target = resolve(roots.data, path)
  const { session } = roots
  const found =
    within(roots.data, dirname(roots.data), target) ??
    (session && (within(session.app, session.files, target) ?? (session.kept ? within(session.kept, session.files, target) : undefined)))
  if (!found) throw new Error(`${named(path)} is not one of this app's files.`)
  return found
}

/** The same, for a file that is there. */
export function existingAppFile(roots: AppFileRoots, path: string): string {
  const found = appFile(roots, path)
  if (!statSync(found, { throwIfNoEntry: false })?.isFile()) throw new Error(`There is no file ${named(path)}.`)
  return found
}

/**
 * A file or folder of the session, relative to the session's folder ("/" between folders, as the Files tab has them):
 * inside that folder or the session's files, never another session's files, nor out of it through a link. A relative
 * `path` is the session folder's (a path of the code).
 */
export function sessionFile({ folder, files }: SessionFolders, path: string): { path: string; folder: boolean } {
  checkPath(path)
  const target = resolve(folder, path)
  const real = containedPath(folder, target, { real: true, allowRoot: true }) && realTarget(target)
  const root = realTarget(folder)
  const own = realTarget(files)
  // Another session may work in the same folder: its files are under the same `.renshi`.
  const kept = real && root && relative(root, real).split(sep).some(isFilesFolderName)
  if (!real || (kept && !(own && isInside(own, real, { allowRoot: true })))) throw new Error(`${named(path)} is not in this session's folder.`)
  const info = statSync(real, { throwIfNoEntry: false })
  if (!info) throw new Error(`There is no file ${named(path)}.`)
  return { path: relative(resolve(folder), target).split(sep).join('/'), folder: info.isDirectory() }
}
