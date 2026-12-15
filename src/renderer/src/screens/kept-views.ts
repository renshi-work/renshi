/** A view placed in the sidebar, as the app-view screen names it. */
export interface KeptView {
  installation: string
  view: string
}

/** The sidebar views kept mounted (hidden) besides the one on screen: going back to one shows it as it was left. */
export const KEPT_VIEWS = 4

/** A view's identity: its React key, and what tells two kept views apart. */
export const keptKey = (v: KeptView) => `${v.installation}:${v.view}`

const same = (a: KeptView, b: KeptView) => keptKey(a) === keptKey(b)

/** The views to keep, the one on screen last (the most recently shown), those that no longer exist left out. */
export function keepView(kept: KeptView[], shown: KeptView | null, exists: (v: KeptView) => boolean, max = KEPT_VIEWS): KeptView[] {
  const others = kept.filter((v) => exists(v) && !(shown && same(v, shown)))
  const next = shown ? [...others, shown] : others
  return next.slice(-max)
}

/**
 * The kept views in the order they were mounted (`mounted`: the last render's), new ones after. Never in the order they
 * were shown: React moves a child that changes place, and an iframe moved in the document loads again, its page lost.
 */
export function mountOrder(mounted: KeptView[], kept: KeptView[]): KeptView[] {
  const staying = mounted.filter((m) => kept.some((k) => same(k, m)))
  return [...staying, ...kept.filter((k) => !staying.some((m) => same(m, k)))]
}
