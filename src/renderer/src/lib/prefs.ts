/**
 * The core renderer's layout choices kept in localStorage, shared by every session. Never renamed: saved layouts must
 * survive. A feature keeps its own keys (ADR 0001).
 */
export const PREFS = {
  /** The app sidebar is open ('false' when closed: App). */
  sidebarOpen: 'renshi:sidebar-open',
  /** The project the sidebar's chip shows, a Project.path; none: All projects (App). */
  sidebarProject: 'renshi:sidebar-project',
  /** The app sidebar's width as dragged, in px (App; sidebar/sidebar-width). */
  sidebarWidth: 'renshi:sidebar-width',
  /** The sidebar's Working group is open ('false' when closed: AppSidebar). */
  workingOpen: 'renshi:sidebar-working-open',
  /** The sidebar's Settled group is open ('true'; closed by default: AppSidebar). */
  settledOpen: 'renshi:sidebar-settled-open',
  /** The chat / workspace split as dragged, JSON `{ chat, workspace }` in percent (SessionView). */
  sessionSplit: 'renshi:session-split',
  /** Where the Artifacts and Uploads lists sit, 'tree', with ':hidden' while hidden (an earlier 'strip' reads as 'tree') (list-tab/list-layout). */
  listLayout: 'renshi:list-layout',
  /** The Files list is hidden ('true'). */
  filesListHidden: 'renshi:files-list-hidden',
  /** The command palette's last picks, a JSON list of row ids, the latest first (palette/recent.ts). */
  paletteRecent: 'renshi:palette-recent',
  /** A list tab's rail as dragged, in px; lists with their own toolbar keep theirs apart (ListDetail). */
  listRail: 'renshi:list-rail',
  listRailWide: 'renshi:list-rail-wide',
  /** The Comments panel beside a file's text as dragged, in px (files' use-comments-size). */
  commentsWidth: 'renshi:comments-width',
  /** The Comments panel under a file's text as dragged, in % of the pane (files' use-comments-size). */
  commentsHeight: 'renshi:comments-height'
} as const

export type PrefKey = (typeof PREFS)[keyof typeof PREFS]

/** Keys no longer read: the workspace's tab and whether it was collapsed are now each session's (`workspace/pills.ts`). */
const RETIRED_PREFS = ['renshi:workspace-collapsed', 'renshi:workspace-tab']

/** Forgets the retired keys (at launch, `main.tsx`); storage that is unavailable is ignored. */
export function clearRetiredPrefs(): void {
  try {
    for (const key of RETIRED_PREFS) localStorage.removeItem(key)
  } catch {
    /* storage unavailable */
  }
}

/**
 * A saved choice: `parse` reads the stored string (null when there is none). Storage that is unavailable, a value
 * `parse` throws on (bad JSON) or rejects (returns undefined) all give `fallback`.
 */
export function readPref<T>(key: PrefKey, parse: (raw: string | null) => T | undefined, fallback: T): T {
  try {
    return parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

/** Saves a choice (null forgets it); storage that is unavailable is ignored. */
export function writePref(key: PrefKey, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* storage unavailable */
  }
}
