/**
 * How people's names read. Azure DevOps keeps two for each person (people.ts): the one its pages show, often with the
 * company ("BÉTAS Maxime (Electrabel)"), and their own ("Maxime BÉTAS").
 */

/** `provider` their own name (`providerDisplayName`), `custom` as Azure DevOps shows it (`customDisplayName`). */
export type NameStyle = 'provider' | 'custom'

/** In the settings, each way reads as the user's own name in it; these words only when both are the same. */
export const NAME_STYLES: { style: NameStyle; label: string }[] = [
  { style: 'provider', label: 'Their own name' },
  { style: 'custom', label: 'As Azure DevOps shows it' }
]

/** One or two letters for an avatar: the first word's and the last one's, what is in brackets left out. */
export const initials = (name: string) =>
  name
    .replace(/[([][^)\]]*[)\]]/g, ' ')
    .split(/\s+/)
    .map((w) => [...w].find((c) => /[\p{L}\p{N}]/u.test(c)))
    .filter((c): c is string => !!c)
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join('')
    .toLocaleUpperCase()
