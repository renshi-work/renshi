import { mergeEdits } from '../../shared'
import { errorMessage } from '@/lib/errors'
import { ignore } from '@/lib/report'
import { createStore, type Store } from '@/lib/store'

/*
 * The text of the files a tab has open: what is on disk, what the user made of it, and what happens when someone else
 * writes the file. Pure state over the tab's `FilesAdapter`; no React, no editor, no IPC. Edits belong to the file, not
 * to the page on screen: they stay here when another file is opened, until they are saved or the user drops them.
 *
 * The one rule: text the user typed is never replaced, dropped or written over someone else's without their choice.
 */

/** Why a text file cannot be saved: not UTF-8 (saving would damage it), git's or Renshi's own, or not writable. */
export type ReadOnlyReason = 'encoding' | 'protected' | 'permission'

/** A file as it is on disk. `version` is whatever the tab compares two states with (a hash, a time). */
export type DiskFile =
  /** `linkedTo`: a link leads out of the tab's folder, and this is the file a save changes. */
  | { kind: 'text'; text: string; version: string; size: number; readOnly?: ReadOnlyReason; linkedTo?: string }
  /** Over the limit: `text` is its first part, when it is text. Never edited. */
  | { kind: 'too-large'; version: string; size: number; text?: string }
  | { kind: 'binary'; version: string; size: number }
  | { kind: 'missing' }

/** A save's answer: the new version, or, when nothing was written because the file changed, what is there. */
export type WriteResult = { ok: true; version: string } | { ok: false; disk: DiskFile; by?: Writer }

/** Who else writes the file. */
export type Writer = 'agent' | 'other'

/** What a tab does with its files. `id` is its own name for a file. */
export interface FilesAdapter {
  /** `auto`: a moment after each edit (Artifacts). `manual`: on ⌘S (Files). `never`: read-only (Uploads, Downloads). */
  saving: 'auto' | 'manual' | 'never'
  read(id: string): Promise<DiskFile>
  /** Saves `text` only if the file is still at `base`; `base` null writes a deleted file again, never over another. */
  write?(id: string, text: string, base: string | null): Promise<WriteResult>
  /** Puts text that will not be saved where the user finds it again (Artifacts: a version). */
  keepCopy?(id: string, text: string): Promise<void>
  /** What to call the file when the user is asked about its unsaved edits outside its tab. */
  nameOf?(id: string): string
  /** Keeps unsaved edits apart from the file, where a window that starts over finds them (`backedUp`); null: saved or dropped. */
  backUp?(id: string, edits: Omit<BackedUp, 'id'> | null): Promise<void>
  /** What `backUp` kept, read once as the set is made. */
  backedUp?(): Promise<BackedUp[]>
}

/** Unsaved edits with what they start from, to save or merge them later. */
export interface BackedUp {
  id: string
  text: string
  base: { text: string; version: string }
}

/** What the tab heard about a file on disk. `version`: unknown when left out, null once deleted. */
export interface DiskChange {
  by: Writer
  version?: string | null
  /** More writes may follow. The agent's: the file is read-only until a change without it. */
  writing?: boolean
}

export interface OpenFile {
  id: string
  /** What the edits start from: the file as read, or as last saved. Null until it is read. */
  disk: DiskFile | null
  /** The text in the editor. */
  text: string
  /** Counts the times `text` was replaced other than by the editor (read again, merged, restored): it then shows it anew. */
  revision: number
  /** `text` is not what is on disk. */
  dirty: boolean
  saving: boolean
  /** When the last save ended, 0 for none. */
  savedAt: number
  /** Reading or saving failed, in words. */
  error: { doing: 'read' | 'save'; message: string } | null
  /** The file changed on disk under unsaved edits: what is there, waiting for the user's choice. */
  theirs: { disk: Exclude<DiskFile, { kind: 'missing' }>; by: Writer; at: number } | null
  /** No longer on disk. */
  deleted: boolean
  /** The agent is writing it now: read-only until it stops. */
  writing: boolean
}

/** `theirs` and the edits as one text; null when they touch the same lines (or theirs is not text). */
export function mergedText(file: OpenFile): string | null {
  if (file.theirs?.disk.kind !== 'text' || file.disk?.kind !== 'text') return null
  return mergeEdits(file.disk.text, file.text, file.theirs.disk.text)
}

/** Whether the user can type in it now. */
export const isEditable = (file: OpenFile, saving: FilesAdapter['saving']) =>
  saving !== 'never' && file.disk?.kind === 'text' && !file.disk.readOnly && !file.writing

export interface OpenFiles {
  readonly saving: FilesAdapter['saving']
  readonly store: Store<ReadonlyMap<string, OpenFile>>
  get(id: string): OpenFile | undefined
  /** What the user calls it, with its folder: the tab's `nameOf`, else its own name for it. */
  nameOf(id: string): string
  /** A page shows the file: it is read, or looked at again when its edits were kept. Returns the way to leave it. */
  open(id: string): () => void
  /**
   * The user changed the text. A function when writing it out costs (a document): called once typing pauses, before a
   * save, and before the page goes.
   */
  edit(id: string, text: string | (() => string)): void
  /** Writes out what `edit` was given as a function. */
  settle(id: string): void
  /** Saves now; whether everything typed is on disk. False too while a conflict or a deletion waits for an answer. */
  save(id: string): Promise<boolean>
  /** Someone else wrote, or is writing, the file. */
  changed(id: string, change: DiskChange): void
  /** Takes both sets of edits (`mergedText`). */
  keepBoth(id: string): void
  /** Keeps the edits: the next save replaces what is on disk. */
  keepMine(id: string): void
  useTheirs(id: string): void
  /** Writes a deleted file again. */
  saveAgain(id: string): Promise<boolean>
  /** Keeps unsaved text where the user finds it again (`keepCopy`), before something takes its place. False: it is only here. */
  keep(id: string): Promise<boolean>
  /** Shows what the tab just wrote itself (a version restored). */
  show(id: string, disk: DiskFile): void
  /** The files with unsaved edits. */
  unsaved(): string[]
  /** These files, all the unsaved ones without `ids`; whether they are on disk. */
  saveAll(ids?: string[]): Promise<boolean>
  /** "Don't save": drops the edits of these files. */
  discard(ids?: string[]): void
  /** The files whose edits came back from an earlier window (`backedUp`), and are still not on disk. */
  readonly restored: Promise<string[]>
  /** Saves what saves by itself, and keeps the text of what cannot be (a conflict, a failed save). The files where neither worked. */
  saveByItself(): Promise<string[]>
  /** The window goes without asking: every unsaved edit is backed up, and what saves by itself is saved, or its text kept. */
  leaving(): void
  /**
   * The file was renamed on disk (`from` and `to` are ids): what is open of it, its unsaved edits too, goes by the new id.
   * False, with nothing changed, when `to` is open already or the file is being read or saved.
   */
  rename(from: string, to: string): boolean
  /** The same for every file whose id is `from` or starts with `from/` (a folder renamed). */
  renamePrefix(from: string, to: string): boolean
  /** Nothing is timed or written any more. */
  close(): void
}

/** How long after the last edit a file saves by itself, and how long a document waits to write its text out. */
export const SAVE_DELAY = 600
const SETTLE_DELAY = 300
/** Unsaved edits are backed up this long after the first one since the last time: what a crash can lose. */
export const BACKUP_DELAY = 1000

/** What is not shown: work under way for one file. */
interface Work {
  pages: number
  pending: (() => string) | null
  timer: ReturnType<typeof setTimeout> | undefined
  /** Reads and writes of one file take turns, so an answer is never older than the one before it. */
  turn: Promise<unknown>
  /** Reads and writes asked and not done. */
  busy: number
  /** Counts the times the edits were dropped: a save under way then no longer speaks for what is typed. */
  dropped: number
  /** Counts the texts the tab wrote itself (`show`): what a save from before them found is past. */
  shown: number
  by: Writer
  backUpTimer: ReturnType<typeof setTimeout> | undefined
  /** A copy of its edits is kept. */
  backedUp: boolean
  /** The text `keepCopy` was given last, and whether it has it. */
  copied: { text: string; kept: Promise<boolean> } | null
}

export function createOpenFiles(adapter: FilesAdapter): OpenFiles {
  const store = createStore<ReadonlyMap<string, OpenFile>>(new Map())
  const works = new Map<string, Work>()
  const { saving } = adapter
  let closed = false

  const get = (id: string) => store.get().get(id)
  const set = (id: string, patch: Partial<OpenFile>) => {
    const file = get(id)
    if (!file) return
    store.set((files) => new Map(files).set(id, { ...file, ...patch }))
    if ('dirty' in patch || 'disk' in patch) planBackUp(id)
  }

  /** The edits' copy follows them, at most once every `BACKUP_DELAY`; it goes at once when they are saved or dropped. */
  function planBackUp(id: string) {
    const work = works.get(id)
    if (!adapter.backUp || !work || closed) return
    if (!get(id)?.dirty) {
      if (work.backedUp) backUp(id)
    } else work.backUpTimer ??= setTimeout(() => backUp(id), BACKUP_DELAY)
  }

  function backUp(id: string) {
    const work = works.get(id)
    if (!adapter.backUp || !work) return
    settle(id)
    clearTimeout(work.backUpTimer)
    work.backUpTimer = undefined
    const file = get(id)
    if (file?.dirty && file.disk?.kind === 'text') {
      work.backedUp = true
      const { text, version } = file.disk
      // Not kept (a full disk): the next edit tries again.
      adapter.backUp(id, { text: file.text, base: { text, version } }).catch(() => {})
    } else if (work.backedUp) {
      work.backedUp = false
      adapter.backUp(id, null).catch(() => {})
    }
  }

  function settle(id: string) {
    const work = works.get(id)
    if (!work?.pending) return
    const text = work.pending
    work.pending = null
    const file = get(id)
    if (file) setText(id, file, text())
  }
  const setText = (id: string, file: OpenFile, text: string) => set(id, { text, dirty: file.disk?.kind === 'text' ? text !== file.disk.text : false })

  /** `disk` is what the file is now, and what it shows. */
  function adopt(id: string, disk: DiskFile) {
    const file = get(id)
    if (!file) return
    const text = disk.kind === 'text' || disk.kind === 'too-large' ? (disk.text ?? '') : ''
    const work = works.get(id)
    if (work) {
      clearTimeout(work.timer)
      work.pending = null
    }
    set(id, { disk, text, revision: text === file.text && file.disk ? file.revision : file.revision + 1, dirty: false, theirs: null, deleted: false, error: null })
  }

  /** The file as just read, or as a refused save found it. */
  function arrive(id: string, disk: DiskFile, by: Writer) {
    settle(id)
    const file = get(id)
    if (!file) return
    const base = file.disk
    if (disk.kind === 'missing') {
      // Never read before: there is nothing to keep, the page says it is missing.
      if (!base || base.kind === 'missing') set(id, { disk, error: null })
      // Told again: why it could not be written again still holds.
      else set(id, { deleted: true, theirs: null, ...(!(file.deleted && file.error?.doing === 'save') && { error: null }) })
      return
    }
    if (base && base.kind !== 'missing' && base.version === disk.version) {
      // Back to what the edits started from (or never left it). The text is the same, where it is and who may write it not always.
      const moved = disk.kind === 'text' && base.kind === 'text' && (base.readOnly !== disk.readOnly || base.linkedTo !== disk.linkedTo)
      const again = file.error?.doing === 'read' || (moved && base.linkedTo !== disk.linkedTo)
      set(id, { deleted: false, theirs: null, ...(again && { error: null }), ...(moved && { disk: { ...base, readOnly: disk.readOnly, linkedTo: disk.linkedTo } }) })
      return waiting(id)
    }
    if (!file.dirty) return adopt(id, disk)
    if (disk.kind === 'text' && base?.kind === 'text') {
      if (disk.text === file.text) return adopt(id, disk)
      // Another version of the same text: the edits still start from it.
      if (disk.text === base.text) {
        set(id, { disk, deleted: false, theirs: null, error: null })
        return waiting(id)
      }
    }
    set(id, { theirs: { disk, by, at: file.theirs && file.theirs.disk.version === disk.version ? file.theirs.at : Date.now() }, deleted: false, error: null })
  }

  /** Edits nothing stands in the way of any more: where files save by themselves, they are saved. */
  function waiting(id: string) {
    if (saving === 'auto' && get(id)?.dirty) later(id)
  }

  function inTurn<T>(id: string, run: (work: Work) => Promise<T>, gone: T): Promise<T> {
    const work = works.get(id)
    if (!work) return Promise.resolve(gone)
    work.busy++
    const next = work.turn.then(() => (works.get(id) === work ? run(work) : gone))
    work.turn = next.catch(() => {}).then(() => {
      work.busy--
      forget(id)
    })
    return next
  }

  const look = (id: string) =>
    inTurn(
      id,
      async (work) => {
        try {
          const { shown } = work
          const disk = await adapter.read(id)
          // Read before the text the tab put in the file since.
          if (work.shown === shown) arrive(id, disk, work.by)
          else void look(id)
        } catch (err) {
          set(id, { error: { doing: 'read', message: errorMessage(err) } })
        }
      },
      undefined
    )

  /** Keeps the text beside the file (`keepCopy`), once for the same text; whether it is. */
  function copy(id: string): Promise<boolean> {
    const work = works.get(id)
    const file = get(id)
    if (!work || !file || !adapter.keepCopy) return Promise.resolve(false)
    const { text } = file
    if (work.copied?.text !== text) {
      const kept = adapter.keepCopy(id, text).then(
        () => true,
        () => {
          if (work.copied?.kept === kept) work.copied = null
          return false
        }
      )
      work.copied = { text, kept }
    }
    return work.copied!.kept
  }

  /** Lets go of a file no page shows, once it holds nothing that is only here. */
  function forget(id: string) {
    const work = works.get(id)
    const file = get(id)
    if (!work || work.pages > 0 || work.pending || file?.dirty || file?.theirs || file?.saving) return
    clearTimeout(work.timer)
    clearTimeout(work.backUpTimer)
    works.delete(id)
    store.set((files) => {
      const rest = new Map(files)
      rest.delete(id)
      return rest
    })
  }

  function write(id: string, again: boolean): Promise<boolean> {
    const asked = works.get(id)
    if (asked) clearTimeout(asked.timer)
    return inTurn(
      id,
      async (work) => {
        settle(id)
        const file = get(id)
        if (!file) return true
        const base = file.disk
        const { dropped, shown } = work
        // Permissions may have changed since it was read: `write` says.
        if (!adapter.write || base?.kind !== 'text' || (base.readOnly && base.readOnly !== 'permission') || file.theirs) return !file.dirty
        if (file.deleted !== again) return !file.dirty && !file.deleted
        if (!file.dirty && !again) return true
        const sent = file.text
        set(id, { saving: true })
        try {
          const result = await adapter.write(id, sent, again ? null : base.version)
          set(id, { saving: false })
          if (work.shown !== shown) return over(id)
          if (!result.ok) {
            arrive(id, result.disk, result.by ?? works.get(id)?.by ?? 'other')
            return !get(id)?.dirty
          }
          // Typed on meanwhile: that is still unsaved.
          settle(id)
          const now = { ...base, text: sent, version: result.version, readOnly: undefined }
          if (work.dropped !== dropped && !get(id)?.dirty) {
            // "Don't save", too late for this one: it is what the file says now, not an edit.
            adopt(id, now)
            return true
          }
          const text = get(id)?.text ?? sent
          set(id, { disk: now, dirty: text !== sent, savedAt: Date.now(), deleted: false, error: null })
          if (text !== sent) later(id)
          return text === sent
        } catch (err) {
          if (work.shown !== shown) {
            set(id, { saving: false })
            return over(id)
          }
          settle(id)
          const given = work.dropped !== dropped && !get(id)?.dirty
          set(id, { saving: false, ...(!given && { error: { doing: 'save', message: errorMessage(err) } }) })
          return false
        }
      },
      true
    )
  }

  /** A save that ends after another text was put in the file: what was typed in that one is still to save. */
  function over(id: string): boolean {
    settle(id)
    if (!get(id)?.dirty) return true
    later(id)
    return false
  }

  /** After an edit: the text is written out once typing pauses, and saved where the tab saves by itself. */
  function later(id: string) {
    const work = works.get(id)
    if (!work) return
    clearTimeout(work.timer)
    work.timer = saving === 'auto' ? setTimeout(() => void write(id, false), SAVE_DELAY) : setTimeout(() => settle(id), SETTLE_DELAY)
  }

  const resolved = (id: string) => {
    if (saving === 'auto') void write(id, false)
  }

  function workOn(id: string): Work {
    let work = works.get(id)
    if (!work) {
      // Nothing is read before the edits an earlier window left are back: they come before what is on disk.
      work = { pages: 0, pending: null, timer: undefined, turn: ready, busy: 0, dropped: 0, shown: 0, by: saving === 'auto' ? 'agent' : 'other', backUpTimer: undefined, backedUp: false, copied: null }
      works.set(id, work)
      store.set((all) => new Map(all).set(id, { id, disk: null, text: '', revision: 0, dirty: false, saving: false, savedAt: 0, error: null, theirs: null, deleted: false, writing: false }))
    }
    return work
  }

  /** The edits an earlier window left are in the store. */
  const ready: Promise<string[]> = (adapter.backedUp?.() ?? Promise.resolve([])).then(
    (copies) => {
      for (const { id, text, base } of copies) {
        workOn(id).backedUp = true
        set(id, { disk: { kind: 'text', text: base.text, version: base.version, size: base.text.length }, text, revision: 1, dirty: text !== base.text })
      }
      return copies.map((copy) => copy.id)
    },
    () => []
  )
  // The files may have changed since: that is the conflict, as if the window had stayed.
  const restored = ready.then(async (ids) => {
    await Promise.all(ids.map(look))
    if (saving === 'auto') await Promise.all(ids.map((id) => write(id, false)))
    return ids.filter((id) => get(id)?.dirty)
  })

  /** Moves each file to its new id; none when one cannot (`OpenFiles.rename`). */
  function moveAll(moves: [string, string][]): boolean {
    const leaving = new Set(moves.map(([from]) => from))
    for (const [from, to] of moves) {
      if (works.get(from)?.busy || get(from)?.saving) return false
      if (from !== to && works.has(to) && !leaving.has(to)) return false
    }
    const moved: [string, Work, OpenFile | undefined][] = []
    for (const [from, to] of moves) {
      settle(from)
      const work = works.get(from)
      if (!work) continue
      clearTimeout(work.timer)
      clearTimeout(work.backUpTimer)
      work.timer = work.backUpTimer = undefined
      moved.push([to, work, get(from)])
      works.delete(from)
    }
    store.set((all) => {
      const next = new Map(all)
      for (const [from] of moves) next.delete(from)
      for (const [to, , file] of moved) if (file) next.set(to, { ...file, id: to })
      return next
    })
    for (const [to, work, file] of moved) {
      works.set(to, work)
      // A page leaving the old id lets go of it under the new one; edits still to save are saved there.
      if (file?.dirty) {
        later(to)
        planBackUp(to)
      }
    }
    return true
  }

  const files: OpenFiles = {
    saving,
    store,
    get,
    nameOf: (id) => adapter.nameOf?.(id) ?? id,
    restored,
    open(id) {
      const work = workOn(id)
      work.pages++
      void look(id)
      let left = false
      return () => {
        if (left) return
        left = true
        work.pages--
        settle(id)
        if (saving === 'auto') void write(id, false)
        else forget(id)
      }
    },
    edit(id, text) {
      const work = works.get(id)
      const file = get(id)
      if (!work || !file) return
      work.pending = null
      if (typeof text === 'string') setText(id, file, text)
      else {
        work.pending = text
        if (!file.dirty) set(id, { dirty: true })
      }
      // A failed save says so until the next try, which an edit is where files save by themselves.
      if (saving === 'auto' && file.error?.doing === 'save') set(id, { error: null })
      later(id)
      planBackUp(id)
    },
    settle,
    save: (id) => write(id, false),
    changed(id, change) {
      const { by, version } = change
      // Another app saves in one go: its file is shown, or asked about, at once.
      const writing = by === 'agent' && !!change.writing
      const work = works.get(id)
      const file = get(id)
      if (!work || !file) return
      work.by = by
      if (file.writing !== writing) set(id, { writing })
      if (file.theirs && file.theirs.by !== by && version === file.theirs.disk.version) set(id, { theirs: { ...file.theirs, by } })
      // Unsaved edits wait for the end of the writing, unless the tab saves by itself: that save is refused, and keeps a copy.
      if (saving === 'auto' && (file.dirty || work.pending) && !file.theirs && !file.deleted) void write(id, false)
      else if (!writing || !(file.dirty || work.pending)) void look(id)
    },
    keepBoth(id) {
      settle(id)
      const file = get(id)
      const merged = file && mergedText(file)
      if (!file?.theirs || merged === null || merged === undefined || file.theirs.disk.kind !== 'text') return
      const { disk } = file.theirs
      set(id, { disk, text: merged, revision: file.revision + 1, dirty: merged !== disk.text, theirs: null })
      resolved(id)
    },
    keepMine(id) {
      settle(id)
      const file = get(id)
      if (!file?.theirs) return
      const { disk } = file.theirs
      // Not text any more: the edits replace it all the same, from its version.
      const base: DiskFile = disk.kind === 'text' ? disk : { kind: 'text', text: '', version: disk.version, size: disk.size }
      set(id, { disk: base, dirty: file.text !== base.text, theirs: null })
      resolved(id)
    },
    useTheirs(id) {
      settle(id)
      const file = get(id)
      if (!file?.theirs) return
      void copy(id)
      adopt(id, file.theirs.disk)
    },
    saveAgain: (id) => write(id, true),
    async keep(id) {
      settle(id)
      return !get(id)?.dirty || copy(id)
    },
    show(id, disk) {
      settle(id)
      if (get(id)?.dirty) void copy(id)
      const work = works.get(id)
      if (work) work.shown++
      adopt(id, disk)
    },
    unsaved() {
      for (const id of works.keys()) settle(id)
      return [...store.get().values()].filter((f) => f.dirty).map((f) => f.id)
    },
    async saveAll(ids = files.unsaved()) {
      const saved = await Promise.all(ids.map((id) => write(id, !!get(id)?.deleted)))
      return saved.every(Boolean)
    },
    discard(ids = files.unsaved()) {
      for (const id of ids) {
        // What is still in the page too: it then shows the text it goes back to.
        settle(id)
        const file = get(id)
        if (!file) continue
        if (file.dirty) void copy(id)
        works.get(id)!.dropped++
        const disk = file.theirs?.disk ?? file.disk
        if (disk) {
          const { deleted } = file
          adopt(id, disk)
          if (deleted) set(id, { deleted })
        }
        forget(id)
      }
    },
    async saveByItself() {
      if (saving !== 'auto') return []
      const stuck = await Promise.all(files.unsaved().map(async (id) => ((await write(id, false)) || (await copy(id)) ? [] : [id])))
      return stuck.flat()
    },
    leaving() {
      for (const id of files.unsaved()) {
        const file = get(id)!
        backUp(id)
        if (saving !== 'auto') continue
        // Nothing that comes after an answer runs in a window that goes: a save that would wait its turn, or try again, is none.
        if (works.get(id)!.busy || file.theirs || file.deleted || file.error) void copy(id)
        else write(id, false).then((saved) => saved || copy(id), ignore)
      }
    },
    rename: (from, to) => moveAll([[from, to]]),
    renamePrefix(from, to) {
      const moves = [...works.keys()].filter((id) => id === from || id.startsWith(`${from}/`)).map((id): [string, string] => [id, to + id.slice(from.length)])
      return moveAll(moves)
    },
    close() {
      closed = true
      for (const work of works.values()) {
        clearTimeout(work.timer)
        clearTimeout(work.backUpTimer)
      }
      works.clear()
    }
  }
  return files
}

// ---- one per tab and session ---------------------------------------------------------------

const kept = new Map<string, OpenFiles>()

/** The open files of `key` (a tab of a session): made once, and there when the tab is shown again. */
export function keptOpenFiles(key: string, adapter: () => FilesAdapter): OpenFiles {
  let files = kept.get(key)
  if (!files) {
    kept.set(key, (files = createOpenFiles(adapter())))
    files.store.subscribe(readUnsaved)
  }
  return files
}

/** Whether any file has edits that are not on disk yet, in any tab or session: the window waits before it goes. */
export const anyUnsaved = createStore(false)
function readUnsaved() {
  anyUnsaved.set([...kept.values()].some((files) => [...files.store.get().values()].some((file) => file.dirty || file.saving)))
}

/**
 * Saves the files that save by themselves now rather than in a moment (`OpenFiles.saveByItself`), in `ms` at most. The
 * ones whose text is only here: neither saved nor kept, or not yet.
 */
export async function saveByThemselves(ms = 5000): Promise<{ key: string; files: OpenFiles; ids: string[] }[]> {
  const sets = [...kept].filter(([, files]) => files.saving === 'auto')
  const stuck = await Promise.all(
    sets.map(async ([key, files]) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const late = new Promise<string[]>((done) => (timer = setTimeout(() => done(files.unsaved()), ms)))
      const ids = await Promise.race([files.saveByItself(), late])
      clearTimeout(timer)
      return { key, files, ids }
    })
  )
  return stuck.filter(({ ids }) => ids.length > 0)
}

/** Lets go of a set, its unsaved edits with it: what it belongs to is gone. */
export function dropOpenFiles(key: string) {
  kept.get(key)?.close()
  kept.delete(key)
  readUnsaved()
}

// The window goes (closed, reloaded): no React cleanup runs.
if (typeof window !== 'undefined') window.addEventListener?.('pagehide', () => kept.forEach((files) => files.leaving()))
