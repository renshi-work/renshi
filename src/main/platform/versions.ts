/** `1.2.3` from a `--version` line, as numbers. */
export function parseVersion(out: string): number[] | undefined {
  return out.match(/\d+(?:\.\d+)+/)?.[0].split('.').map(Number)
}

export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return d
  }
  return 0
}

const SEMVER = /(\d+(?:\.\d+)+)(?:-([0-9A-Za-z.-]+))?/

/** The version in a `--version` line as it is written, pre-release included: "2.1.346 (Claude Code)" → "2.1.346". */
export function versionNumber(out: string): string | undefined {
  return SEMVER.exec(out)?.[0]
}

/** Pre-release tags in semver order: numbers as numbers, below words. */
function comparePrerelease(a: string, b: string): number {
  const x = a.split('.')
  const y = b.split('.')
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === undefined) return -1
    if (y[i] === undefined) return 1
    const [m, n] = [Number(x[i]), Number(y[i])]
    const d = Number.isInteger(m) && Number.isInteger(n) ? m - n : Number.isInteger(m) ? -1 : Number.isInteger(n) ? 1 : x[i].localeCompare(y[i])
    if (d) return d
  }
  return 0
}

/**
 * Whether the version in `out` (a `--version` line) is older than `min`, pre-releases included: `0.2.2-rc.1` is older
 * than `0.2.2-rc.5`, which is older than `0.2.2`. Undefined when `out` holds no version.
 */
export function olderThan(out: string, min: string): boolean | undefined {
  const have = SEMVER.exec(out)
  const want = SEMVER.exec(min)
  if (!have || !want) return undefined
  const d = compareVersions(have[1].split('.').map(Number), want[1].split('.').map(Number))
  if (d) return d < 0
  if (!have[2] || !want[2]) return !!have[2] && !want[2]
  return comparePrerelease(have[2], want[2]) < 0
}

/**
 * Whether the version in `out` is in a package's `engines` range: `>=26.13.1`, `^24.22.3` (that major only), or several
 * joined by `||`. Undefined when `out` holds no version or the range is written another way.
 */
export function inRange(out: string, range: string): boolean | undefined {
  const have = parseVersion(out)
  if (!have) return undefined
  const parts = range.split('||').map((part) => /^\s*(>=|\^)\s*v?(\d+(?:\.\d+)*)\s*$/.exec(part))
  if (parts.some((part) => !part)) return undefined
  return parts.some((part) => {
    const from = part![2].split('.').map(Number)
    return compareVersions(have, from) >= 0 && (part![1] === '>=' || have[0] === from[0])
  })
}
