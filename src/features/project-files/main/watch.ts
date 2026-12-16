import type { ChatId } from '../../../shared/core/ids'
import type { ProjectFileChange, WatchedFile } from '../shared'
import { realTarget } from '../../../main/platform'
import { inTurn, readDisk, stampAt } from './disk'

/** How often the watched files are looked at. */
export const LOOK_MS = 500
/** Changes count as one while they keep coming, as for the agent's artifacts: `writing` until this long without one. */
export const SETTLE_MS = 2000

export interface WatchHost {
  /** The absolute path of a path relative to the session's folder; throws when it leaves it. */
  path(rel: string): string
  /** A chat of the session is working (`except`: another one than this chat). */
  agentWorking(except?: ChatId): boolean
  /** A file was found at `version` (`ProjectFileEdits.saw`). */
  saw(real: string, version: string | null): void
  /** `version` on disk is `told`, or what this session's own save made of it (`ProjectFileEdits.follows`). */
  follows(real: string, told: string | null, version: string | null): boolean
  changed(change: Omit<ProjectFileChange, 'sessionId'>): void
}

interface Watched {
  path: string
  abs: string
  /** Where it really was at the last look (links resolved). */
  real: string
  /** The version the window knows; undefined until the first look when it named none. */
  told: string | null | undefined
  /** What the file looked like when `told` was last checked; undefined before the first look. */
  stamp: string | null | undefined
  by: ProjectFileChange['by']
  /** Set while writing: when it settles. */
  settles?: number
  /** Missing at the last look: told at the next one, since many programs save by deleting or renaming first. */
  gone?: boolean
  looking?: Promise<void>
}

/**
 * Tells when the files open in the window change on disk. It looks at each one's stat every `LOOK_MS`, in one timer
 * that only runs while something is watched, and reads a file only when that stat moved. Not `fs.watch`: it would watch
 * whole folders (recursively, or one watcher per folder), loses a file saved by rename or a folder deleted and made
 * again, sees nothing on network drives, and behaves differently on each OS. A few stats cost the same in any repository.
 */
export class ProjectFileWatch {
  private files = new Map<string, Watched>()
  private timer: NodeJS.Timeout | undefined
  /** A chat worked since the last look: what changed meanwhile is the agent's, even if its turn is over now. */
  private worked = false
  private lookMs: number
  private settleMs: number

  constructor(
    private host: WatchHost,
    { lookMs = LOOK_MS, settleMs = SETTLE_MS }: { lookMs?: number; settleMs?: number } = {}
  ) {
    this.lookMs = lookMs
    this.settleMs = settleMs
  }

  /** The files to watch from now on; one watched already keeps its state. Resolves once the new ones were looked at. */
  async set(files: WatchedFile[]): Promise<void> {
    const next = new Map<string, Watched>()
    for (const { path, version } of files) {
      const abs = this.host.path(path)
      const real = realTarget(abs) ?? abs
      next.set(abs, this.files.get(abs) ?? { path, abs, real, told: version, stamp: undefined, by: 'other' })
    }
    const added = [...next.values()].filter((file) => !this.files.has(file.abs))
    this.files = next
    if (!next.size) return this.stop()
    if (!this.timer) {
      this.worked = this.host.agentWorking()
      this.schedule()
    }
    const byAgent = this.worked
    await Promise.all(added.map((file) => this.look(file, byAgent, false)))
  }

  /** This session saved the file: the window knows. */
  saved(real: string, version: string) {
    for (const file of this.files.values()) if (file.real === real) file.told = version
  }

  /** A chat's turn ended: looks at once, and nothing counts as being written any more unless another chat works. */
  turnEnded(chatId: ChatId) {
    if (!this.files.size) return
    void this.lookAtAll(true, !this.host.agentWorking(chatId))
  }

  stop() {
    clearTimeout(this.timer)
    this.timer = undefined
    this.files = new Map()
    this.worked = false
  }

  private schedule() {
    this.timer = setTimeout(() => {
      const working = this.host.agentWorking()
      const byAgent = working || this.worked
      this.worked = working
      const timer = this.timer
      // The next look only once this one is done: a slow disk never piles them up.
      void this.lookAtAll(byAgent, false).then(() => {
        if (this.timer === timer) this.schedule()
      })
    }, this.lookMs)
    this.timer.unref()
  }

  private async lookAtAll(byAgent: boolean, settle: boolean) {
    await Promise.all([...this.files.values()].map((file) => this.look(file, byAgent, settle)))
  }

  /** One look at a time per file. Never throws: what cannot be read now (locked, no permission) is looked at again later. */
  private look(file: Watched, byAgent: boolean, settle: boolean): Promise<void> {
    const look = (file.looking ?? Promise.resolve()).then(() => this.check(file, byAgent, settle)).catch(() => {})
    file.looking = look
    return look
  }

  private async check(file: Watched, byAgent: boolean, settle: boolean) {
    if ((await stampAt(file.abs)) !== file.stamp) {
      const real = realTarget(file.abs) ?? file.abs
      await inTurn(real, async () => {
        const disk = await readDisk(real)
        file.real = real
        if (disk.version === null && file.told && !file.gone && !settle) {
          file.gone = true
          return
        }
        file.gone = false
        file.stamp = disk.stamp
        this.host.saw(real, disk.version)
        if (file.told === undefined || this.host.follows(real, file.told, disk.version)) {
          file.told = disk.version
          return
        }
        file.told = disk.version
        file.by = byAgent ? 'agent' : 'other'
        file.settles = settle ? undefined : Date.now() + this.settleMs
        this.tell(file)
      })
    } else file.gone = false
    if (file.settles !== undefined && (settle || Date.now() >= file.settles)) {
      file.settles = undefined
      this.tell(file)
    }
  }

  private tell(file: Watched) {
    // Taken off the list, or the session closed, while its file was read.
    if (this.files.get(file.abs) !== file) return
    this.host.changed({ path: file.path, version: file.told ?? null, by: file.by, writing: file.settles !== undefined })
  }
}
