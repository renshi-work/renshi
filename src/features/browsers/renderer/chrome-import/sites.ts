import { isGoogleHost, type ChromeProfileContents, type ImportSite } from '../../shared'
import { formatCount, formatDay } from './words'

/**
 * The import dialog's sign-ins list (3, 3f, 3g, 3h, 6b), as pure state: which hosts are ticked, which rows show. The
 * ticks are kept for every host, shown or not, so a search hides rows without losing what was picked.
 */

/**
 * The hosts ticked when the dialog opens: every site in the history (3); on Bring over again only the new ones (6b),
 * as the note counts them: neither those already here nor one last visited before the last import and not brought then.
 */
export function defaultTicks(contents: ChromeProfileContents): Set<string> {
  const again = !!contents.again
  return new Set(contents.sites.filter((s) => !isGoogleHost(s.host) && (again ? !!s.fresh : true)).map((s) => s.host))
}

const matches = (site: ImportSite, query: string) => site.host.toLowerCase().includes(query)

/** The rows shown: the history's sites, then (Show more, 3g) the others, those matching the search (3f). Google's never. */
export function shownSites(contents: ChromeProfileContents, query: string, more: boolean): ImportSite[] {
  const q = query.trim().toLowerCase()
  return [...contents.sites, ...(more ? contents.more : [])].filter((s) => !isGoogleHost(s.host) && (!q || matches(s, q)))
}

/** Google's hosts, greyed at the end of the list while the search leaves any of them (3). */
export function shownGoogle(contents: ChromeProfileContents, query: string): string[] {
  const q = query.trim().toLowerCase()
  return contents.google.filter((h) => !q || h.toLowerCase().includes(q))
}

/** All or None: acts on the rows shown only; the others keep their ticks (3f). */
export function tickShown(ticked: ReadonlySet<string>, shown: ImportSite[], on: boolean): Set<string> {
  const next = new Set(ticked)
  for (const s of shown) {
    if (on) next.add(s.host)
    else next.delete(s.host)
  }
  return next
}

/** One row's tick. */
export function tickSite(ticked: ReadonlySet<string>, host: string, on: boolean): Set<string> {
  const next = new Set(ticked)
  if (on) next.add(host)
  else next.delete(host)
  return next
}

/** The header's checkbox over the rows shown: all, none, or some (indeterminate). */
export function shownState(ticked: ReadonlySet<string>, shown: ImportSite[]): boolean | 'indeterminate' {
  const on = shown.filter((s) => ticked.has(s.host)).length
  if (!shown.length || !on) return false
  return on === shown.length ? true : 'indeterminate'
}

/** The hosts the request sends: those ticked that the profile offers (never Google's, whatever was ticked). */
export function pickedSites(contents: ChromeProfileContents, ticked: ReadonlySet<string>): string[] {
  return [...contents.sites, ...contents.more].filter((s) => ticked.has(s.host) && !isGoogleHost(s.host)).map((s) => s.host)
}

/** The header's words: "142 sites in Anouar’s history"; on Bring over again "4 new since 25 December, 138 already here" (6b). */
export function signInsNote(contents: ChromeProfileContents): string {
  if (contents.again) {
    const fresh = contents.sites.filter((s) => s.fresh).length
    const already = contents.sites.filter((s) => s.already).length
    return `${formatCount(fresh)} new since ${formatDay(contents.again.since)}, ${formatCount(already)} already here`
  }
  const n = contents.sites.filter((s) => !isGoogleHost(s.host)).length
  return `${formatCount(n)} ${n === 1 ? 'site' : 'sites'} in ${contents.profile.name}’s history`
}

/** Show more's words (3g): "Show 1,066 more sites with a cookie but no visit in the history"; open, what they are. */
export function moreWords(contents: ChromeProfileContents, open: boolean): string {
  if (open) return 'Sites not in the history: unticked, and most are trackers'
  const n = contents.more.filter((s) => !isGoogleHost(s.host)).length
  return `Show ${formatCount(n)} more ${n === 1 ? 'site' : 'sites'} with a cookie but no visit in the history`
}

/** What the four kinds start at: each on when there is something to bring (on Bring over again, something new). */
export function defaultKinds(contents: ChromeProfileContents): { bookmarks: boolean; history: boolean; extensions: boolean } {
  const again = contents.again
  if (again) return { bookmarks: again.bookmarks > 0, history: again.pages > 0, extensions: again.extensions.some((e) => e.fromStore) }
  return { bookmarks: contents.bookmarks > 0, history: contents.pages > 0, extensions: contents.extensions.some((e) => e.fromStore) }
}

/** Something is picked (3h: Import is off otherwise). */
export function anythingPicked(sites: string[], kinds: { bookmarks: boolean; history: boolean; extensions: boolean }): boolean {
  return sites.length > 0 || kinds.bookmarks || kinds.history || kinds.extensions
}

/** Collapses spaces, as identity names are kept. */
export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim()

/** Why a new identity can't take that name (an identity has it): the inline refusal, else null. */
export function nameTaken(name: string, identities: { name: string }[]): string | null {
  const clean = cleanName(name).toLowerCase()
  const found = clean ? identities.find((i) => i.name.toLowerCase() === clean) : undefined
  return found ? `An identity named “${found.name}” exists: pick it under An identity that exists.` : null
}
