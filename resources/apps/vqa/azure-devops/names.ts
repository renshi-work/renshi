/**
 * How people's names read. Azure DevOps gives one display name, the directory's ("BÉTAS Maxime (Electrabel)"): no
 * company, first or last name of its own, so the parts are told apart by how directories write them.
 */

/** `full` as Azure DevOps says it, `short` without what is in brackets, `given` first name first ("Maxime Bétas"). */
export type NameStyle = 'full' | 'short' | 'given'

export const NAME_STYLES: { style: NameStyle; label: string }[] = [
  { style: 'short', label: 'Without the company' },
  { style: 'given', label: 'First name first' },
  { style: 'full', label: 'As in Azure DevOps' }
]

/** Brackets at either end: "(Electrabel)", "[EXT]". */
const BRACKETED = /^\s*[([][^()[\]]*[)\]]\s*|\s*[([][^()[\]]*[)\]]\s*$/

/** A word all in capitals, as directories write last names ("BÉTAS", "VAN", "D'ALMEIDA", "DUPONT-MARTIN"). */
const shouting = (word: string) => /\p{Lu}{2}/u.test(word) && word === word.toLocaleUpperCase() && word !== word.toLocaleLowerCase()

/** "D'ALMEIDA" → "D'Almeida", "DUPONT-MARTIN" → "Dupont-Martin". */
const capitalized = (word: string) => word.toLocaleLowerCase().replace(/(^|[-'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toLocaleUpperCase())

export function personName(name: string, style: NameStyle): string {
  if (style === 'full') return name
  let short = name
  for (let before = ''; before !== short; ) {
    before = short
    short = short.replace(BRACKETED, '')
  }
  short = short.trim() || name
  if (style === 'short') return short
  // "Bétas, Maxime"
  const comma = short.match(/^([^,]+),\s*([^,]+)$/)
  if (comma) return `${comma[2]} ${comma[1]}`
  // "BÉTAS Maxime", "VAN DEN BERG Jan": the capitals first are the last name.
  const words = short.split(/\s+/)
  const last = words.findIndex((w) => !shouting(w))
  if (last > 0) return [...words.slice(last), ...words.slice(0, last).map(capitalized)].join(' ')
  return short
}

/** One or two letters for an avatar: the first word's and the last one's. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => [...w].find((c) => /[\p{L}\p{N}]/u.test(c)))
    .filter((c): c is string => !!c)
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join('')
    .toLocaleUpperCase()
