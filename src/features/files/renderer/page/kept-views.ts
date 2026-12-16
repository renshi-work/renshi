import type { OpenFiles } from './open-files'

/*
 * What the editors of a file leave when another file or tab is shown: the undo history, the caret and the scroll, found
 * again when the file comes back. Kept while the window lives, the ones used last first, within a limit: without one a
 * file opens as it did, only its undo is empty. The text itself is `OpenFiles`'.
 */

/** A place for what one view of a file leaves. */
export interface Keep<T> {
  get(): T | undefined
  /** `size`: the length of its text. */
  set(value: T, size: number): void
}

/** The most that is kept: files, and characters of text in all of them. */
const MAX_VIEWS = 50
const MAX_SIZE = 20_000_000

/** The last values set or read, by key, within `count` values and `size` in all. One larger than the limit alone is not kept. */
export function createKeeper(count: number, size: number) {
  const kept = new Map<string, { value: unknown; size: number }>()
  let total = 0
  const remove = (key: string) => {
    total -= kept.get(key)?.size ?? 0
    kept.delete(key)
  }
  return {
    get(key: string): unknown {
      const entry = kept.get(key)
      if (!entry) return undefined
      // Used: the last to go.
      kept.delete(key)
      kept.set(key, entry)
      return entry.value
    },
    set(key: string, value: unknown, entrySize: number) {
      remove(key)
      if (entrySize > size) return
      kept.set(key, { value, size: entrySize })
      total += entrySize
      for (const oldest of kept.keys()) {
        if (kept.size <= count && total <= size) break
        remove(oldest)
      }
    }
  }
}

const keeper = createKeeper(MAX_VIEWS, MAX_SIZE)
const numbers = new WeakMap<OpenFiles, number>()
let sets = 0

/** Where the view `kind` of a file leaves its state: `code` for the source, `document` for the page. */
export function keptView<T>(files: OpenFiles, id: string, kind: 'code' | 'document'): Keep<T> {
  if (!numbers.has(files)) numbers.set(files, ++sets)
  const key = `${numbers.get(files)}:${kind}:${id}`
  return { get: () => keeper.get(key) as T | undefined, set: (value, size) => keeper.set(key, value, size) }
}
