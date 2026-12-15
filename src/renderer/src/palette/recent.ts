import { PREFS, readPref, writePref } from '@/lib/prefs'

const KEPT = 20

/** The picks kept, the latest first: `id` moves to the front. */
export const withPick = (recent: readonly string[], id: string): string[] => [id, ...recent.filter((r) => r !== id)].slice(0, KEPT)

const parse = (raw: string | null): string[] | undefined => {
  const value: unknown = raw ? JSON.parse(raw) : undefined
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string').slice(0, KEPT) : undefined
}

/** The ids of the rows run or opened from the palette lately, kept on this computer. */
export const readRecent = (): string[] => readPref(PREFS.paletteRecent, parse, [])
export const recordPick = (id: string): void => writePref(PREFS.paletteRecent, JSON.stringify(withPick(readRecent(), id)))
