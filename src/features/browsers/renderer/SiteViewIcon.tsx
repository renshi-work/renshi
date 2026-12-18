import { GlobeIcon } from 'lucide-react'
import type { SiteView } from '../shared'

/** A site view's mark in the workspace's lists: its page's favicon, else the globe. Never its identity. */
export function SiteViewIcon({ view }: { view: Pick<SiteView, 'favicon'> }) {
  if (!view.favicon) return <GlobeIcon />
  return <img src={view.favicon} alt="" aria-hidden className="size-4 shrink-0 rounded-sm object-contain" />
}
