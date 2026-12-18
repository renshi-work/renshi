import type { PageCommand, PageCommandGroup } from '@renshi/app-sdk'
import { commandKeys, pressedStep, SEQUENCE_MS, type DeclaredGroup, type KeyPress } from '../shared/commands'

/** What the `commands` op takes at most (`shared/frame.ts`'s `commandGroups`). */
export const LIMITS = { groups: 20, commands: 200, text: 200, icon: 100 }

const clip = (value: unknown, max: number) => {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/**
 * The page's commands (`useCommands`, SDK 1.3), kept in its frame with their `run`s: each `useCommands` holds a slot,
 * the latest mounted first (a page's own groups before its layout's: "This conversation", then "Mail"). Renshi gets
 * them without the `run`s (`send`, at most once a task, only when they changed) and runs one by its id (`run`). The
 * keys are matched here (`press`, from `keys.ts`): a sequence ("g i") waits `SEQUENCE_MS` for its second key.
 */
export class PageCommands {
  private next = 0
  private slots = new Map<number, PageCommandGroup[]>()
  private sent = ''
  private scheduled = false
  private pending: { step: string; at: number } | null = null

  constructor(
    private send: (groups: DeclaredGroup[]) => void,
    /** `?` was pressed on a page with commands: Renshi shows them. */
    private shortcuts: () => void,
    private now: () => number = () => Date.now(),
    private defer: (task: () => void) => void = (task) => queueMicrotask(task)
  ) {}

  /** A `useCommands` mounts: its place in the order (the later, the earlier its groups). */
  slot(): number {
    return this.next++
  }

  set(slot: number, groups: PageCommandGroup[]) {
    this.slots.set(slot, groups)
    this.schedule()
  }

  drop(slot: number) {
    if (this.slots.delete(slot)) this.schedule()
  }

  /** Every group now, the latest slot's first, empty ones left out. */
  groups(): PageCommandGroup[] {
    return [...this.slots.entries()]
      .sort(([a], [b]) => b - a)
      .flatMap(([, groups]) => groups)
      .filter((g) => g.commands.length)
  }

  /**
   * The command `id` declared now, in the group titled `group` when there is one (an id may be in several: "Archive" of
   * "This conversation" and of "3 conversations"); false when there is none (gone since Renshi listed it).
   */
  run(id: string, group?: string): boolean {
    const groups = this.groups()
    const command =
      groups.find((g) => g.title === group)?.commands.find((c) => c.id === id) ?? groups.flatMap((g) => g.commands).find((c) => c.id === id)
    if (!command) return false
    command.run()
    return true
  }

  /**
   * A key pressed on the page (in no field, with no menu or dialog of the page open): true when it was a command's, the
   * first of a sequence, or `?` on a page with commands. The caller prevents it then: it never goes on to Renshi.
   */
  press(e: KeyPress): boolean {
    const step = pressedStep(e)
    // No step (Shift alone, a key with mod): a sequence waiting for "g ?" still waits.
    if (!step) return false
    const pending = this.pending
    this.pending = null
    const now = this.now()
    const commands = this.commands().map((c) => ({ command: c, keys: commandKeys(c.keys) }))
    if (pending && now - pending.at <= SEQUENCE_MS) {
      const hit = commands.find((c) => c.keys.includes(`${pending.step} ${step}`))
      if (hit) return this.runCommand(hit.command)
    }
    // A key that starts a sequence waits for the second, even when it is a command's on its own.
    if (commands.some((c) => c.keys.some((k) => k.startsWith(`${step} `)))) {
      this.pending = { step, at: now }
      return true
    }
    const hit = commands.find((c) => c.keys.includes(step))
    if (hit) return this.runCommand(hit.command)
    if (step === '?' && commands.some((c) => c.keys.length)) {
      this.shortcuts()
      return true
    }
    return false
  }

  private runCommand(command: PageCommand) {
    command.run()
    return true
  }

  private commands(): PageCommand[] {
    return this.groups().flatMap((g) => g.commands)
  }

  private schedule() {
    if (this.scheduled) return
    this.scheduled = true
    this.defer(() => {
      this.scheduled = false
      this.publish()
    })
  }

  /** Cut to what the `commands` op takes (`shared/frame.ts`): one long label must not lose the page all its commands. */
  private publish() {
    const declared: DeclaredGroup[] = this.groups()
      .slice(0, LIMITS.groups)
      .map((g) => ({
        title: clip(g.title, LIMITS.text),
        commands: g.commands
          .filter((c) => typeof c.id === 'string' && c.id && c.id.length <= LIMITS.text)
          .slice(0, LIMITS.commands)
          .map(({ id, label, icon, keys }) => {
            const checked = commandKeys(keys)
            return { id, label: clip(label, LIMITS.text), ...(typeof icon === 'string' && icon && icon.length <= LIMITS.icon && { icon }), ...(checked.length && { keys: checked }) }
          })
      }))
    const json = JSON.stringify(declared)
    if (json === this.sent) return
    this.sent = json
    this.send(declared)
  }
}
