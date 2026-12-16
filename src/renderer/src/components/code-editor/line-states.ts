/**
 * Which lines are still to highlight, and where each one starts from. A line's colours depend on the line before it
 * only through the grammar's state at its end, so after an edit the work stops at the first line that ends as it did
 * before. Holds no text and no colours: highlight.ts colours a line and says how it ended.
 *
 * Kept true throughout: a line that is not waiting was coloured from the end now held for the line before it.
 */
export class LineStates<State> {
  /** How each line ended when it was last coloured; undefined: never. */
  private ends: (State | undefined)[]
  private waiting: boolean[]
  /** No line before this one is waiting. */
  private first = 0

  constructor(
    lines: number,
    private readonly same: (a: State, b: State) => boolean
  ) {
    this.ends = new Array<State | undefined>(lines).fill(undefined)
    this.waiting = new Array<boolean>(lines).fill(true)
  }

  /** The first line to colour (from 0), or -1. */
  next(): number {
    while (this.first < this.waiting.length && !this.waiting[this.first]) this.first++
    return this.first < this.waiting.length ? this.first : -1
  }

  isWaiting(line: number): boolean {
    return this.waiting[line] ?? false
  }

  /** Coloured once, in order or from a guess; the edit that replaced a line may have left it so. */
  wasColoured(line: number): boolean {
    return this.ends[line] !== undefined
  }

  /** The state a line starts in; undefined is the grammar's own start. */
  start(line: number): State | undefined {
    return line > 0 ? this.ends[line - 1] : undefined
  }

  /** A line was coloured from its `start` and ended so. */
  done(line: number, end: State | undefined) {
    const before = this.ends[line]
    this.ends[line] = end
    this.waiting[line] = false
    const unchanged = before === end || (before !== undefined && end !== undefined && this.same(before, end))
    if (!unchanged && line + 1 < this.waiting.length) this.waiting[line + 1] = true
  }

  /** A waiting line was coloured for now, from a start that may be wrong: its turn still comes. */
  guessed(line: number, end: State | undefined) {
    // An end that was there stays: the next line may hold to it.
    if (this.waiting[line]) this.ends[line] ??= end
  }

  /** `removed` lines from `line` on are now `added` others. The last one is held to how the last of the old ones ended. */
  replace(line: number, removed: number, added: number) {
    const end = this.ends[line + removed - 1]
    this.ends = [...this.ends.slice(0, line), ...new Array<State | undefined>(added).fill(undefined), ...this.ends.slice(line + removed)]
    this.waiting = [...this.waiting.slice(0, line), ...new Array<boolean>(added).fill(true), ...this.waiting.slice(line + removed)]
    if (added > 0) this.ends[line + added - 1] = end
    this.first = Math.min(this.first, line)
  }
}
