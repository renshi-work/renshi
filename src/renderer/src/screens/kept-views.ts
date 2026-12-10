/** A view placed in the sidebar, as the app-view screen names it. */
export interface KeptView {
  installation: string
  view: string
}

/** The sidebar views kept mounted (hidden) besides the one on screen: going back to one shows it as it was left. */
export const KEPT_VIEWS = 4

/** The views to keep, the one on screen last (the most recently shown), those that no longer exist left out. */
export function keepView(kept: KeptView[], shown: KeptView | null, exists: (v: KeptView) => boolean, max = KEPT_VIEWS): KeptView[] {
  const others = kept.filter((v) => exists(v) && !(shown && v.view === shown.view && v.installation === shown.installation))
  const next = shown ? [...others, shown] : others
  return next.slice(-max)
}
