import { useCallback, useSyncExternalStore } from 'react'
import type { BrowserId } from '../../../shared/core/ids'
import type { WorkspaceTab } from '../../../shared/core/workspace'
import { WORKSPACE_TABS } from '../../../shared/core/workspace-tabs'
import type { SessionBrowser, SiteView } from '../../../features/browsers/shared'

/*
 * What a session's workspace has open, as the pills on the session bar show it: pure rules (a reducer, the launcher's
 * items, what the agent opened) and a per-launch store by session. Nothing is saved: a session shown again after a
 * restart starts with no pills but its browsers, the workspace hidden.
 */

/**
 * A pill: a fixed tab (`tab:<WorkspaceTab>`), a browser of the session (`browser:<BrowserId>`, as the browsers' Tabs
 * value), a tab a feature adds (`app:<view id>`, `app:page:<id>`: its `DynamicWorkspaceTab.value`) or the Terminal (the
 * session's shells, one pill for all of them).
 */
export type PillKey = `tab:${WorkspaceTab}` | `browser:${string}` | `app:${string}` | 'terminal'

export const TERMINAL_PILL = 'terminal' satisfies PillKey

export const tabPill = (tab: WorkspaceTab): PillKey => `tab:${tab}`
export const browserPill = (id: BrowserId | string): PillKey => `browser:${id}`

/** What a pill stands for. */
export type PillTarget = { kind: 'tab'; tab: WorkspaceTab } | { kind: 'browser'; id: BrowserId } | { kind: 'app'; value: PillKey } | { kind: 'terminal' }

export function pillTarget(key: PillKey): PillTarget {
  if (key === TERMINAL_PILL) return { kind: 'terminal' }
  if (key.startsWith('tab:')) return { kind: 'tab', tab: key.slice('tab:'.length) as WorkspaceTab }
  if (key.startsWith('browser:')) return { kind: 'browser', id: key.slice('browser:'.length) as BrowserId }
  return { kind: 'app', value: key }
}

export interface PillsState {
  /** The open pills, in bar order (browsers and tabs together, ordered by dragging). */
  order: PillKey[]
  /** The pill the workspace shows (or would show, while hidden); null with no pills. */
  shown: PillKey | null
  /** The workspace is hidden (always with no pills). */
  hidden: boolean
  /** The pill shown before `shown` (⌘J leaving the Terminal goes back to it); null when none. */
  previous: PillKey | null
  /** The user hid the workspace in this session: what the agent opens then gets its pill without showing it. */
  userHid: boolean
  /** The launcher's names, as its chevron set them; unset: a list before the first message, a rail after. */
  launcherNames?: boolean
  /**
   * What the agent had open when the session was first shown or since (`newAgentItems`): those never open the
   * workspace again. Null until the first look at the session.
   */
  seen: ReadonlySet<PillKey> | null
}

export const INITIAL_PILLS: PillsState = { order: [], shown: null, previous: null, hidden: true, userHid: false, seen: null }

export type PillsAction =
  /** The user (or a link, a shortcut, a chip) opens something: its pill, shown, the workspace with it. */
  | { type: 'open'; key: PillKey }
  /** Shows an open pill, or with no key the workspace on its shown pill (a handle double-click). */
  | { type: 'show'; key?: PillKey }
  /**
   * Puts a pill in the bar without showing it, nor the workspace (a recording saved: Captures); shown only when nothing
   * is. Nothing when it is already there.
   */
  | { type: 'add'; key: PillKey }
  /** Shows the pill shown before this one (⌘J on the Terminal); with none still open, hides the workspace, not as the user. */
  | { type: 'back' }
  /**
   * Whether the session has a shell, as listed when it is shown or as its last one closes: shells found give the
   * Terminal its pill (not shown), none closes it.
   */
  | { type: 'terminal'; open: boolean }
  /** × on a pill: the one after it shows (else the one before); the last one closed hides the workspace. */
  | { type: 'close'; key: PillKey }
  /** The user hides the workspace (the toggle, a handle double-click or drag): it stays hidden when the agent opens something. */
  | { type: 'hide'; byUser?: false }
  /** A pill becomes another at its place, shown (an app's page kept as a view). Nothing when it is not open. */
  | { type: 'replace'; key: PillKey; by: PillKey }
  /** A pill dragged before or after another. */
  | { type: 'reorder'; key: PillKey; target: PillKey; side: 'before' | 'after' }
  /**
   * The agent opened these: their pills, `shown` (else the last one) shown, the workspace too unless `userHid`. `seen`:
   * the session's own items (`newAgentItems`). `hold`: the browser's full screen holds the screen: the pills join,
   * nothing is shown or opened.
   */
  | { type: 'agentOpened'; keys: PillKey[]; shown?: PillKey; seen?: ReadonlySet<PillKey>; hold?: boolean }
  /** The session's browsers, in bar order: new ones get a pill at the end (not shown), gone ones close. */
  | { type: 'syncBrowsers'; ids: readonly (BrowserId | string)[] }
  /** Tabs the session does not have (and, when given, the features' own tabs it has, by value): other pills close. */
  | { type: 'pruneAbsent'; absent: readonly WorkspaceTab[]; appViews?: readonly string[] }
  | { type: 'setLauncherNames'; names: boolean | undefined }

/** Takes pills off: the shown one gives way to its neighbour, and with none left the workspace hides (not `userHid`). */
function remove(state: PillsState, gone: (key: PillKey) => boolean): PillsState {
  if (!state.order.some(gone)) return state
  const order = state.order.filter((k) => !gone(k))
  if (!order.length) return { ...state, order, shown: null, previous: null, hidden: true }
  if (state.shown === null || !gone(state.shown)) return { ...state, order }
  const at = state.order.indexOf(state.shown)
  const after = state.order.slice(at + 1).find((k) => !gone(k))
  const before = state.order.slice(0, at).reverse().find((k) => !gone(k))
  return { ...state, order, shown: after ?? before ?? order[0] }
}

function show(state: PillsState, key: PillKey): PillsState {
  // A press on the pill already on screen changes nothing.
  if (state.shown === key && !state.hidden && !state.userHid && state.order.includes(key)) return state
  const previous = state.shown !== key ? state.shown : state.previous
  return { ...state, order: state.order.includes(key) ? state.order : [...state.order, key], shown: key, previous, hidden: false, userHid: false }
}

export function pillsReducer(state: PillsState, action: PillsAction): PillsState {
  switch (action.type) {
    case 'open':
      return show(state, action.key)
    case 'show':
      if (action.key === undefined) {
        // Nothing to show: the workspace stays hidden and the launcher stays.
        if (!state.order.length) return state
        return { ...state, shown: state.shown ?? state.order[0], hidden: false, userHid: false }
      }
      return state.order.includes(action.key) ? show(state, action.key) : state
    case 'add':
      if (state.order.includes(action.key)) return state
      return { ...state, order: [...state.order, action.key], shown: state.shown ?? action.key }
    case 'back': {
      const { previous } = state
      if (previous && previous !== state.shown && state.order.includes(previous)) return show(state, previous)
      return pillsReducer(state, { type: 'hide', byUser: false })
    }
    case 'terminal':
      if (!action.open) return remove(state, (k) => k === TERMINAL_PILL)
      if (state.order.includes(TERMINAL_PILL)) return state
      return { ...state, order: [...state.order, TERMINAL_PILL], shown: state.shown ?? TERMINAL_PILL }
    case 'close':
      return remove(state, (k) => k === action.key)
    case 'hide': {
      const userHid = action.byUser === false ? state.userHid : true
      return state.hidden && state.userHid === userHid ? state : { ...state, hidden: true, userHid }
    }
    case 'replace': {
      const { key, by } = action
      if (key === by || !state.order.includes(key)) return state
      const becomes = (k: PillKey | null) => (k === key ? by : k)
      const order = state.order.filter((k) => k !== by).map((k) => (k === key ? by : k))
      return show({ ...state, order, shown: becomes(state.shown), previous: becomes(state.previous) }, by)
    }
    case 'reorder': {
      const { key, target, side } = action
      if (key === target || !state.order.includes(key) || !state.order.includes(target)) return state
      const order = state.order.filter((k) => k !== key)
      const at = order.indexOf(target)
      order.splice(side === 'before' ? at : at + 1, 0, key)
      return { ...state, order }
    }
    case 'agentOpened': {
      const { seen = state.seen, shown = action.keys.at(-1) } = action
      const order = [...state.order, ...action.keys.filter((k, i) => !state.order.includes(k) && action.keys.indexOf(k) === i)]
      if (shown === undefined) return { ...state, seen }
      if (action.hold) return { ...state, order, seen }
      return { ...state, order, seen, shown, hidden: state.userHid ? state.hidden : false }
    }
    case 'syncBrowsers': {
      const present = new Set(action.ids.map(browserPill))
      const pruned = remove(state, (k) => k.startsWith('browser:') && !present.has(k))
      const added = [...present].filter((k) => !pruned.order.includes(k))
      return added.length ? { ...pruned, order: [...pruned.order, ...added], shown: pruned.shown ?? added[0] } : pruned
    }
    case 'pruneAbsent': {
      const absent = new Set(action.absent.map(tabPill))
      const views = action.appViews && new Set(action.appViews)
      return remove(state, (k) => absent.has(k) || (!!views && k.startsWith('app:') && !views.has(k)))
    }
    case 'setLauncherNames':
      return state.launcherNames === action.names ? state : { ...state, launcherNames: action.names }
  }
}

/**
 * Whether a session's recordings rose since last looked at (a recording saved: the Captures pill is added): `seen`
 * holds each session's last count, the first one of a session not new. Records `count`.
 */
export function recordingsRose(seen: Map<string, number>, sessionId: string, count: number): boolean {
  const before = seen.get(sessionId)
  seen.set(sessionId, count)
  return before !== undefined && count > before
}

/** Whether the launcher sits beside the chat: no pills, and the workspace hidden (else the + on the bar opens things). */
export const launcherShows = (state: PillsState): boolean => !state.order.length && state.hidden

/** Whether the launcher shows names (a list) or icons only (a rail): the chevron's choice, else a list until the first message. */
export const launcherShowsNames = (state: PillsState, beforeFirstMessage: boolean): boolean => state.launcherNames ?? beforeFirstMessage

/**
 * The room the transcript leaves the launcher on its right, so the card never covers a message: the rail's (`'rail'`)
 * in a pane narrower than the transcript and twice the rail, the list's (`'list'`) in one narrower than the transcript
 * and twice the list. Null with no launcher, or room enough.
 */
export function launcherGap(
  state: PillsState,
  beforeFirstMessage: boolean,
  narrow: { rail: boolean; list: boolean }
): 'rail' | 'list' | null {
  if (!launcherShows(state)) return null
  if (launcherShowsNames(state, beforeFirstMessage)) return narrow.list ? 'list' : null
  return narrow.rail ? 'rail' : null
}

/**
 * Why a row of the new session page (a draft) cannot open yet: it comes with the first message, or (Files) the
 * separate copy chosen is made only when the message is sent.
 */
export type LaunchDisabled = 'first-message' | 'separate-copy'

/** The new session page (docs/adr/0009) as what opens on it reads it: `separateCopy` when it will work in a separate copy. */
export interface DraftWorkspace {
  separateCopy: boolean
}

/** A draft's `DraftWorkspace`, from its meta's `draft`. */
export const draftWorkspace = (draft: { separate: boolean }): DraftWorkspace => ({ separateCopy: draft.separate })

/**
 * What asks to open on a draft: a browser (New browser, a site view, one of its browsers, a browser command), an app's
 * view (`needsSession`: one that waits for its session), a fixed tab, or the Terminal (Run too).
 */
export type DraftOpening = { kind: 'browser' } | { kind: 'view'; needsSession?: boolean } | { kind: 'tab'; tab: WorkspaceTab } | { kind: 'terminal' }

/**
 * What opens on the new session page, the one rule the launcher's and the + menu's rows (`launchItems`), its pills
 * (`draftPillDisabled`) and App's requests (`draftTakes`) read: its browsers, the views but an app's that waits for its
 * session, and Files while no separate copy is chosen. Undefined: it opens; else why not.
 */
export function draftDisabled(opening: DraftOpening, draft: DraftWorkspace): LaunchDisabled | undefined {
  switch (opening.kind) {
    case 'browser':
      return undefined
    case 'view':
      return opening.needsSession ? 'first-message' : undefined
    case 'tab':
      if (opening.tab !== 'files') return 'first-message'
      return draft.separateCopy ? 'separate-copy' : undefined
    case 'terminal':
      return 'first-message'
  }
}

/** A row of the launcher and of the + menu; `disabled`: drawn greyed, never launched (only on a draft). */
export type LaunchItem<V> = (
  | { kind: 'new-browser' }
  | { kind: 'tab'; tab: WorkspaceTab; key: PillKey }
  | { kind: 'app'; view: V; key: PillKey }
  /** A site view of the project: each click opens a new browser on it (it has no pill of its own). */
  | { kind: 'site-view'; view: SiteView }
  | { kind: 'terminal' }
  | { kind: 'run' }
) & { disabled?: LaunchDisabled }

/** The fixed tab the apps' views come before in the launcher and the + menu: they sit where the test tabs are, after Uploads. */
const VIEWS_BEFORE: WorkspaceTab = 'files'

/**
 * What the workspace can open, in the launcher's and the + menu's fixed order: New browser, the fixed tabs offered (all
 * but `unoffered`: those the session lacks or that hold nothing yet) with the apps' views among them, before Files (a tab
 * that is only ever open, `unlisted`, or that cannot open here, `unavailable`, left out), then the project's site views,
 * Terminal, and Run when `withRun` (the + menu). For a `draft` every row is still listed, but only the views (an
 * app's needing its session aside), New browser and Files (not with a separate copy) open: the others are `disabled`.
 */
export function launchItems<V extends { value: string; unlisted?: boolean; unavailable?: string; needsSession?: boolean }>({
  unoffered,
  appViews,
  siteViews = [],
  withRun = false,
  draft
}: {
  unoffered: readonly WorkspaceTab[]
  appViews: readonly V[]
  /** The project's site views to list (browsers' `listedSiteViews`), in order. */
  siteViews?: readonly SiteView[]
  withRun?: boolean
  /** The new session page's (docs/adr/0009). */
  draft?: DraftWorkspace
}): LaunchItem<V>[] {
  const tabs = WORKSPACE_TABS.filter((tab) => !unoffered.includes(tab)).map((tab): LaunchItem<V> => ({ kind: 'tab', tab, key: tabPill(tab) }))
  const views = [
    ...appViews.filter((view) => !view.unlisted && !view.unavailable).map((view): LaunchItem<V> => ({ kind: 'app', view, key: view.value as PillKey })),
    ...siteViews.map((view): LaunchItem<V> => ({ kind: 'site-view', view }))
  ]
  const after = WORKSPACE_TABS.indexOf(VIEWS_BEFORE)
  const at = tabs.findIndex((item) => item.kind === 'tab' && WORKSPACE_TABS.indexOf(item.tab) >= after)
  const place = at === -1 ? tabs.length : at
  const items: LaunchItem<V>[] = [
    { kind: 'new-browser' },
    ...tabs.slice(0, place),
    ...views,
    ...tabs.slice(place),
    { kind: 'terminal' },
    ...(withRun ? [{ kind: 'run' } as const] : [])
  ]
  if (!draft) return items
  return items.map((item) => {
    const disabled = disabledInDraft(item, draft)
    return disabled ? { ...item, disabled } : item
  })
}

/** Why a row cannot open on a draft, or undefined when it can (`draftDisabled`). */
function disabledInDraft<V extends { needsSession?: boolean }>(item: LaunchItem<V>, draft: DraftWorkspace): LaunchDisabled | undefined {
  switch (item.kind) {
    case 'new-browser':
    case 'site-view':
      return draftDisabled({ kind: 'browser' }, draft)
    case 'app':
      return draftDisabled({ kind: 'view', needsSession: item.view.needsSession }, draft)
    case 'tab':
      return draftDisabled({ kind: 'tab', tab: item.tab }, draft)
    case 'terminal':
    case 'run':
      return draftDisabled({ kind: 'terminal' }, draft)
  }
}

/**
 * Why a pill cannot open on a draft, or undefined when it can (`draftDisabled`), for whatever opens a pill there (a
 * shortcut, a request, a capture's link). `needsSession`: an app's view that waits for its session.
 */
export function draftPillDisabled(key: PillKey, draft: DraftWorkspace, needsSession: (key: PillKey) => boolean): LaunchDisabled | undefined {
  const target = pillTarget(key)
  switch (target.kind) {
    case 'browser':
      return draftDisabled({ kind: 'browser' }, draft)
    case 'app':
      return draftDisabled({ kind: 'view', needsSession: needsSession(key) }, draft)
    case 'tab':
      return draftDisabled({ kind: 'tab', tab: target.tab }, draft)
    case 'terminal':
      return draftDisabled({ kind: 'terminal' }, draft)
  }
}

/**
 * The muted lines at the foot of the launcher, the + menu and the palette over these rows: why the greyed ones are,
 * said once. None when nothing is disabled.
 */
export function launchFooter(items: readonly { disabled?: LaunchDisabled }[]): string[] {
  if (!items.some((item) => item.disabled)) return []
  return [
    'Greyed items come with the first message',
    ...(items.some((item) => item.disabled === 'separate-copy') ? ['Files: in a separate copy, made when the message is sent'] : [])
  ]
}

/**
 * What the agent opened since the session was last looked at: a browser a chat's agent opened, and the Artifacts tab
 * when the session's first agent artifact appeared (once: a later one does not reopen it). With `seen` null (the first
 * look at the session) everything there is becomes seen and nothing opens. `seen` is the same set when nothing changed.
 */
export function newAgentItems(
  seen: ReadonlySet<PillKey> | null,
  browsers: readonly Pick<SessionBrowser, 'id' | 'openedBy'>[],
  artifactCount: number
): { open: PillKey[]; seen: ReadonlySet<PillKey> } {
  const present: [PillKey, boolean][] = browsers.map((b) => [browserPill(b.id), b.openedBy !== 'user'])
  if (artifactCount > 0) present.push([tabPill('artifacts'), true])
  const fresh = present.filter(([key]) => !seen?.has(key))
  if (seen && !fresh.length) return { open: [], seen }
  const next = new Set([...(seen ?? []), ...fresh.map(([key]) => key)])
  return { open: seen ? fresh.filter(([, agent]) => agent).map(([key]) => key) : [], seen: next }
}

// The store: each session's pills, for this launch.
const sessions = new Map<string, PillsState>()
const listeners = new Set<() => void>()

export const readPills = (sessionId: string): PillsState => sessions.get(sessionId) ?? INITIAL_PILLS

export function dispatchPills(sessionId: string, action: PillsAction): void {
  const before = readPills(sessionId)
  const after = pillsReducer(before, action)
  if (after === before) return
  sessions.set(sessionId, after)
  for (const listener of [...listeners]) listener()
}

export function subscribePills(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** A session's pills and the dispatch that changes them. */
export function useWorkspacePills(sessionId: string): [PillsState, (action: PillsAction) => void] {
  const state = useSyncExternalStore(subscribePills, () => readPills(sessionId))
  const dispatch = useCallback((action: PillsAction) => dispatchPills(sessionId, action), [sessionId])
  return [state, dispatch]
}
