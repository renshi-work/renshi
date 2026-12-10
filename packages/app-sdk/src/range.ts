import { SDK_VERSION } from './version'

/**
 * A small semver range check for `renshi.sdk`: `*`, `1`, `1.2`, `1.2.3`, `^1.2`, `~1.2.3`, `>=1.1`, `<2`, a space between
 * comparators that must all hold, `||` between alternatives. No pre-releases (the SDK has none).
 */

type Version = [number, number, number]

const PART = /^(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?$/

/** "1.2" → [1, 2, undefined]; undefined when it is no version. */
function parse(text: string): [number, number | undefined, number | undefined] | undefined {
  const m = PART.exec(text)
  if (!m) return undefined
  const num = (s: string | undefined) => (s === undefined || /[xX*]/.test(s) ? undefined : Number(s))
  const major = num(m[1])
  if (major === undefined) return undefined
  const minor = num(m[2])
  return [major, minor, minor === undefined ? undefined : num(m[3])]
}

const compare = (a: Version, b: Version) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

/** One comparator as the interval [low, high) it allows; undefined when it cannot be read. */
function comparator(text: string): ((v: Version) => boolean) | undefined {
  if (text === '*' || text === 'x' || text === 'X') return () => true
  const [, op = '', rest] = /^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(text) ?? []
  const p = rest === undefined ? undefined : parse(rest)
  if (!p) return undefined
  const [major, minor, patch] = p
  const low: Version = [major, minor ?? 0, patch ?? 0]
  // The first version past what a partial version names: 1 → 2.0.0, 1.2 → 1.3.0.
  const next: Version = minor === undefined ? [major + 1, 0, 0] : patch === undefined ? [major, minor + 1, 0] : [major, minor, patch + 1]
  switch (op) {
    case '':
    case '=':
      return (v) => compare(v, low) >= 0 && compare(v, next) < 0
    case '^': {
      const high: Version = major > 0 ? [major + 1, 0, 0] : minor === undefined ? [1, 0, 0] : minor > 0 ? [0, minor + 1, 0] : next
      return (v) => compare(v, low) >= 0 && compare(v, high) < 0
    }
    case '~': {
      const high: Version = minor === undefined ? [major + 1, 0, 0] : [major, minor + 1, 0]
      return (v) => compare(v, low) >= 0 && compare(v, high) < 0
    }
    case '>=':
      return (v) => compare(v, low) >= 0
    case '>':
      return (v) => compare(v, next) >= 0
    case '<':
      return (v) => compare(v, low) < 0
    case '<=':
      return (v) => compare(v, next) < 0
  }
  return undefined
}

/** Whether `version` (the SDK's by default) is in `range`; undefined when the range cannot be read. */
export function sdkRangeAccepts(range: string, version: string = SDK_VERSION): boolean | undefined {
  const v = parse(version)
  if (!v || v[1] === undefined || v[2] === undefined) return undefined
  const at: Version = [v[0], v[1], v[2]]
  const sets = range.trim().split('||').map((set) => set.trim().replace(/(\^|~|>=|<=|>|<|=)\s+/g, '$1').split(/\s+/).filter(Boolean))
  if (!sets.length || sets.some((set) => !set.length)) return undefined
  const tests = sets.map((set) => set.map(comparator))
  if (tests.some((set) => set.some((t) => !t))) return undefined
  return tests.some((set) => set.every((t) => t!(at)))
}

/** The lowest major a range names ("^2" → 2), to tell "needs a newer Renshi" from "made for an older one". */
export function rangeMajor(range: string): number | undefined {
  const m = /(\d+)/.exec(range)
  return m ? Number(m[1]) : undefined
}
