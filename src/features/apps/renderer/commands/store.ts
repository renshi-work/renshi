import { useMemo, useSyncExternalStore } from 'react'
import type { DeclaredGroup } from '../../shared/commands'
import type { AppObject } from '../../shared'
import type { FrameOps } from '../../shared/frame'

/**
 * The commands of each place an app's page shows in (`AppFrame`, one per mount: a view, a tab, the full app), as its
 * page last declared them (`useCommands`), with what the palette says of it: the app, its logo, the page's title.
 */
export interface AppPlace {
  /** The place's own id (an `AppFrame`'s), not the view's: a view may show in two places at once. */
  place: string
  /** The installation; none for a preview. */
  installation?: string
  /** The session whose workspace shows it (a tab beside its chat); none in the sidebar, Settings or full screen. */
  sessionId?: string
  name: string
  /** The app's logo (a data URL). */
  icon?: string
  /** The page's `setTitle`. */
  title?: string
  groups: DeclaredGroup[]
}

/** What only the place knows now, asked when the palette opens. */
export interface PlaceLive {
  /** Visible to the user: shown, not under another tab, not hidden by an <Activity>. */
  onScreen(): boolean
  /** When Renshi's focus last went into its frame (`performance.now()`); -Infinity never. */
  keyboardAt(): number
  /** The keyboard is in its frame now. */
  focused(): boolean
  /** Runs one of its commands (the `command` push to its frame), of the group titled `group`. */
  run(id: string, group?: string): void
  /** SDK 1.6: its screen context's item, made by its page now (`AppFrameHost.screenItem`). */
  screenItem?(): Promise<AppObject | null>
}

/** The keys an installation's pages declared, by group title, as Settings → Shortcuts lists them. */
export interface SavedKeys {
  groups: { title: string; commands: { label: string; keys: string[] }[] }[]
}

/** Where an installation's keys are kept, on this computer. */
export const savedKeysKey = (installation: string) => `renshi:app-keys:${installation}`

/** At most this many groups kept per installation: the latest declared stay. */
const KEPT_GROUPS = 12
/** At most this many keyed commands kept per group: Renshi's localStorage is shared by all of it. */
const KEPT_COMMANDS = 40

const places = new Map<string, AppPlace>()
const live = new Map<string, PlaceLive>()
const listeners = new Set<() => void>()
/** The place whose keys Renshi's `?` sheet shows, or none. */
let sheet: string | null = null
/** Bumped each time keys are saved: Settings reads them again. */
let saves = 0

const changed = () => {
  for (const l of [...listeners]) l()
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** A place shows a page: it is listed (without commands until its page declares them). */
export function openPlace(place: string, info: Omit<AppPlace, 'place' | 'groups'>, now: PlaceLive) {
  places.set(place, { place, ...info, groups: places.get(place)?.groups ?? [] })
  live.set(place, now)
  changed()
}

/** What the place says of its app or page changed (its build's name and logo, the page's title). */
export function updatePlace(place: string, patch: Partial<Pick<AppPlace, 'name' | 'icon' | 'title'>>) {
  const found = places.get(place)
  if (!found || (Object.keys(patch) as (keyof typeof patch)[]).every((k) => found[k] === patch[k])) return
  places.set(place, { ...found, ...patch })
  changed()
}

/** The place is gone or hidden: nothing of it is listed. */
export function closePlace(place: string) {
  live.delete(place)
  // What its page shows stays until the page says otherwise or its AppFrame goes (`setScreen(place, null)`): the place
  // opens again on the same page when its session changes.
  shownPlaces.delete(place)
  if (sheet === place) sheet = null
  if (places.delete(place)) changed()
}

/** Its page declared its commands (again): kept, and an installation's keys saved for Settings. */
export function declare(place: string, groups: DeclaredGroup[]) {
  const found = places.get(place)
  if (!found) return
  places.set(place, { ...found, groups })
  if (found.installation) saveKeys(found.installation, groups)
  changed()
}

export const placeCommands = (place: string): AppPlace | undefined => places.get(place)

/** The place's commands, live (undefined once it is gone). */
export const usePlaceCommands = (place: string | null | undefined): AppPlace | undefined =>
  useSyncExternalStore(subscribe, () => (place ? places.get(place) : undefined))

/**
 * "The page": the place on screen that had the keyboard last (where it is now first), or undefined when no app's page
 * is on screen. Read as the palette opens, before it takes the focus.
 */
export function pageOnScreen(): AppPlace | undefined {
  let best: { place: AppPlace; rank: number } | undefined
  for (const [id, place] of places) {
    const now = live.get(id)
    if (!now?.onScreen()) continue
    const rank = now.focused() ? Infinity : now.keyboardAt()
    if (!best || rank > best.rank) best = { place, rank }
  }
  return best?.place
}

/** Runs command `id` of the place's page (⌘K), in its group, if it is still there. */
export function runCommand(place: string, id: string, group?: string) {
  live.get(place)?.run(id, group)
}

// ---- Renshi's `?` sheet: the page's keys, one column per group

/** Opens the sheet on the place's commands (its page's `?`, or the palette's row). */
export function showShortcuts(place: string) {
  if (!places.get(place)?.groups.some((g) => g.commands.some((c) => c.keys?.length)) || sheet === place) return
  sheet = place
  changed()
}

export function hideShortcuts() {
  if (sheet === null) return
  sheet = null
  changed()
}

export const useShortcutsSheet = (): string | null => useSyncExternalStore(subscribe, () => sheet)

// ---- the keys kept per installation, for Settings → Shortcuts

/** The keys kept for an installation; none when its pages never declared any. */
export function readSavedKeys(installation: string): SavedKeys {
  try {
    const value = JSON.parse(localStorage.getItem(savedKeysKey(installation)) ?? 'null') as SavedKeys | null
    return Array.isArray(value?.groups) ? value : { groups: [] }
  } catch {
    return { groups: [] }
  }
}

/** The commands with keys, by group: a group declared again replaces what was kept under its title. */
export function mergeKeys(saved: SavedKeys, groups: DeclaredGroup[]): SavedKeys {
  const declared = groups
    .map((g) => ({ title: g.title, commands: g.commands.flatMap((c) => (c.keys?.length ? [{ label: c.label, keys: c.keys }] : [])).slice(0, KEPT_COMMANDS) }))
    .filter((g) => g.commands.length)
  const byTitle = new Map(saved.groups.map((g) => [g.title, g]))
  // Declared again, a group moves to the end: the oldest go first.
  for (const g of declared) {
    byTitle.delete(g.title)
    byTitle.set(g.title, g)
  }
  return { groups: [...byTitle.values()].slice(-KEPT_GROUPS) }
}

function saveKeys(installation: string, groups: DeclaredGroup[]) {
  const before = readSavedKeys(installation)
  const after = mergeKeys(before, groups)
  if (JSON.stringify(after) === JSON.stringify(before)) return
  try {
    localStorage.setItem(savedKeysKey(installation), JSON.stringify(after))
    saves++
  } catch {
    // Storage unavailable: Settings lists what it had.
  }
}

/** An installation's kept keys, read again whenever a page declares new ones. */
export function useSavedKeys(installation: string): SavedKeys {
  const version = useSyncExternalStore(subscribe, () => saves)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` says when to read again
  return useMemo(() => readSavedKeys(installation), [installation, version])
}

// ---- what each place's page shows now (SDK 1.6, `useScreenContext`): the chat's suggestion, `current_app_page`

/** A page's screen context as it declared it: without its item, which `resolveScreen` asks for. */
export type DeclaredScreen = NonNullable<FrameOps['screen']['context']>

/** The screen context of a place in a session's workspace, with what the chip shows of its app. */
export interface PlaceScreen {
  place: string
  installation?: string
  sessionId: string
  name: string
  icon?: string
  context: DeclaredScreen
}

const screens = new Map<string, { context: DeclaredScreen; at: number }>()
/** Whether each place is on screen now, as its element's visibility last said (`setPlaceShown`); unknown = shown. */
const shownPlaces = new Map<string, boolean>()
/** `screenFor`'s last answer per session, kept while it says the same (a stable snapshot for React). */
const screenCache = new Map<string, { json: string; value: PlaceScreen | undefined }>()
let screenOrder = 0

/** The page of the place says what it shows now, or nothing (null). */
export function setScreen(place: string, context: DeclaredScreen | null) {
  const before = screens.get(place)
  if (JSON.stringify(before?.context ?? null) === JSON.stringify(context)) return
  if (context) screens.set(place, { context, at: ++screenOrder })
  else screens.delete(place)
  changed()
}

/** The place's element is visible or not (the workspace hidden, another tab on top). */
export function setPlaceShown(place: string, shown: boolean) {
  if (shownPlaces.get(place) === shown) return
  shownPlaces.set(place, shown)
  changed()
}

/**
 * What the app page on screen in `sessionId`'s workspace shows (a place of that session, visible, with a screen
 * context): the one that had the keyboard last, else the latest declared. Undefined when none does.
 */
export function screenFor(sessionId: string): PlaceScreen | undefined {
  let best: { found: PlaceScreen; rank: [number, number] } | undefined
  for (const [id, declared] of screens) {
    const place = places.get(id)
    if (!place || place.sessionId !== sessionId || shownPlaces.get(id) === false) continue
    const rank: [number, number] = [live.get(id)?.keyboardAt() ?? -Infinity, declared.at]
    if (best && (rank[0] < best.rank[0] || (rank[0] === best.rank[0] && rank[1] <= best.rank[1]))) continue
    best = {
      found: { place: id, sessionId, name: place.name, context: declared.context, ...(place.installation && { installation: place.installation }), ...(place.icon && { icon: place.icon }) },
      rank
    }
  }
  const json = JSON.stringify(best?.found ?? null)
  const cached = screenCache.get(sessionId)
  if (cached?.json === json) return cached.value
  screenCache.set(sessionId, { json, value: best?.found })
  return best?.found
}

/** `screenFor`, followed. */
export const useScreenFor = (sessionId: string | undefined): PlaceScreen | undefined =>
  useSyncExternalStore(subscribe, () => (sessionId ? screenFor(sessionId) : undefined))

/** The item of what the place's page shows, made by the page now; null when it has nothing any more or is gone. */
export async function resolveScreen(place: string): Promise<AppObject | null> {
  return (await live.get(place)?.screenItem?.()) ?? null
}
