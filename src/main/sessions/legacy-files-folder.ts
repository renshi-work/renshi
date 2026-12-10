import { existsSync, lstatSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { FILES_FOLDER, LEGACY_FILES_FOLDER } from '../../shared/core/legacy-names'
import { gitTracksSync } from '../platform/git'
import { mayMoveOutsideDataFolder } from '../shell/legacy-folders'

/**
 * A session's files folder had the app's old name (`LEGACY_FILES_FOLDER`, now `FILES_FOLDER`) in the folder it works in:
 * the project folder or its separate copy. At launch, while the sessions load (`loadSessions`), each working folder's
 * old folder moves to the new name once, and the absolute paths saved in its sessions (Attachables' `dir` and `path`,
 * test batches' `dir`…) are read with the new name. Where it stays (a link, files committed in it, a failed rename),
 * that folder's sessions keep their files in the old one (`SessionMeta.legacyFiles`) until a later launch moves it, so
 * nothing starts an empty new folder beside it. Plain Node, tested over temporary folders.
 *
 * The folder ignores itself in git (a `.gitignore` of `*` at its top, `files.ts` `ensureFilesDir`), so the move
 * changes nothing in the repository, a separate copy's worktree included. Nothing is ever overwritten or deleted: when
 * the new folder exists already (a session started while an earlier move failed), what is not in it yet moves in, the
 * rest stays in the old one, and saved paths keep naming the old one where the new one has nothing.
 */

/**
 * A working folder after the move: `done` when the old folder is gone, every saved path then reads the new one;
 * `legacy` while the old folder stays and the new one does not exist (it could not move, or must not: a link, files
 * the user committed in it), its sessions then keep their files in the old folder (`SessionMeta.legacyFiles`).
 */
export interface FilesFolderState {
  cwd: string
  done: boolean
  legacy: boolean
}

type Log = (message: string, error?: unknown) => void
const defaultLog: Log = (message, error) => console.error(message, error ?? '')

/** Does git track files under `<cwd>/<old folder>` (committed by the user)? Then it never moves. */
type Tracked = (cwd: string) => boolean

/** The folders as they are on disk, nothing moved. */
function folderState(cwd: string): FilesFolderState {
  const old = existsSync(join(cwd, LEGACY_FILES_FOLDER))
  return { cwd, done: !old, legacy: old && !existsSync(join(cwd, FILES_FOLDER)) }
}

/**
 * One move per working folder however many sessions share it, kept for the whole run: the store's `loadSessions`
 * and each `Session` (its files folder) read the same state. Without `move` (a data folder given with
 * --user-data-dir: `mayMoveOutsideDataFolder`) nothing moves; paths are read with the new name only where the old
 * folder is gone already. A working folder missing at launch (a drive not mounted, a copy being restored) is not
 * settled: it is tried again when a session asks for it, the move happening then.
 */
export function filesFolderMover({ move, log = defaultLog, tracked }: { move: boolean | (() => boolean); log?: Log; tracked?: Tracked }): (cwd: string) => FilesFolderState {
  const known = new Map<string, FilesFolderState>()
  return (cwd) => {
    let state = known.get(cwd)
    if (state) return state
    if (!existsSync(cwd)) return { cwd, done: false, legacy: false }
    const moving = typeof move === 'function' ? move() : move
    known.set(cwd, (state = moving ? moveFilesFolder(cwd, log, tracked) : folderState(cwd)))
    return state
  }
}

/** The app's one mover: `loadSessions` moves with it, each `Session` reads its files folder from it. */
export const filesFolders = filesFolderMover({ move: mayMoveOutsideDataFolder, tracked: (cwd) => gitTracksSync(cwd, LEGACY_FILES_FOLDER) })

/** Moves `<cwd>/<old>` to `<cwd>/<new>` (or into it, entry by entry, when it exists); never throws. */
export function moveFilesFolder(cwd: string, log: Log = defaultLog, tracked?: Tracked): FilesFolderState {
  const from = join(cwd, LEGACY_FILES_FOLDER)
  const to = join(cwd, FILES_FOLDER)
  try {
    if (!existsSync(from)) return folderState(cwd)
    // A link (to another disk, say) is the user's doing: the files stay where it leads, paths keep the old name.
    if (lstatSync(from).isSymbolicLink()) return folderState(cwd)
    // Files the user committed there would show as deleted in their repository.
    if (tracked?.(cwd)) return folderState(cwd)
    if (!existsSync(to)) renameSync(from, to)
    else mergeInto(from, to)
  } catch (error) {
    log(`Could not move ${from} to ${to}:`, error)
  }
  return folderState(cwd)
}

/** Moves what `to` does not have yet; folders both have are merged the same way. `from` goes once emptied. */
function mergeInto(from: string, to: string) {
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name)
    const target = join(to, entry.name)
    if (!existsSync(target)) renameSync(source, target)
    else if (entry.isDirectory() && lstatSync(target).isDirectory()) mergeInto(source, target)
  }
  const left = readdirSync(from)
  // Only the `*` .gitignore the app wrote: nothing of the user's left to hide from git.
  if (left.length === 1 && left[0] === '.gitignore' && readFileSync(join(from, '.gitignore'), 'utf8').trim() === '*') rmSync(join(from, '.gitignore'))
  if (!readdirSync(from).length) rmdirSync(from)
}

/** The path under the new name when it starts with the working folder's old files folder; else undefined. */
function renamedPath(path: string, state: FilesFolderState): string | undefined {
  const from = join(state.cwd, LEGACY_FILES_FOLDER)
  if (!path.startsWith(from)) return undefined
  const rest = path.slice(from.length)
  if (rest && rest[0] !== '/' && rest[0] !== '\\') return undefined
  const renamed = join(state.cwd, FILES_FOLDER) + rest
  // Moved in part: the new name only where the file is there and no longer in the old folder.
  if (!state.done && (existsSync(path) || !existsSync(renamed))) return undefined
  return renamed
}

/** Every string in `value` (objects and arrays walked, in place) that is a path under the old files folder. */
function renamePaths(value: unknown, state: FilesFolderState): number {
  if (!value || typeof value !== 'object') return 0
  const holder = value as Record<string, unknown>
  let changed = 0
  for (const key of Object.keys(holder)) {
    const item = holder[key]
    if (typeof item !== 'string') {
      changed += renamePaths(item, state)
      continue
    }
    const renamed = renamedPath(item, state)
    if (renamed === undefined) continue
    holder[key] = renamed
    changed++
  }
  return changed
}

/**
 * A session file as loaded (meta, findings, Attachables, the agent's artifacts, comments): its paths under the old files
 * folder read with the new name, in place. Returns how many changed (the next save writes them).
 */
export function renameSessionPaths(file: object, state: FilesFolderState): number {
  return renamePaths(file, state)
}

/**
 * A chat as loaded: the Attachables its messages carried (`items[].artifacts`), in place. The rest of the transcript
 * (tool calls, outputs, text) is what happened then and stays as it was.
 */
export function renameChatPaths(chat: { items: readonly object[] }, state: FilesFolderState): number {
  let changed = 0
  for (const item of chat.items) {
    const artifacts = (item as { artifacts?: unknown }).artifacts
    if (artifacts) changed += renamePaths(artifacts, state)
  }
  return changed
}
