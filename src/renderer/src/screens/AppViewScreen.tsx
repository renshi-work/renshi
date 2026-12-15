import { Activity, useEffect, useState } from 'react'
import { AppViewHost } from '../../../features/apps/renderer'
import { SidebarToggle } from '@/components/SidebarToggle'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { useSettings } from '@/hooks/use-settings'
import { keepView, mountOrder, type KeptView } from './kept-views'

/**
 * The views placed in the sidebar: the one on screen (`shown`), and the last few shown before it, kept hidden in an
 * <Activity> so going back to one shows it as it was left (its page, scroll and data) while it asks again quietly.
 */
export function AppViewScreens({ shown, onGone }: { shown: KeptView | null; onGone: () => void }) {
  const settings = useSettings()
  const exists = (v: KeptView) => !!settings.apps?.find((a) => a.id === v.installation)?.views.some((w) => w.id === v.view)
  // `kept`: the most recently shown last; `mounted`: the same views in a steady order (`mountOrder`).
  const [{ kept, mounted }, setKept] = useState<{ kept: KeptView[]; mounted: KeptView[] }>({ kept: [], mounted: [] })
  const next = keepView(kept, shown, exists)
  const order = mountOrder(mounted, next)
  const ids = (list: KeptView[]) => list.map(keyOf).join()
  if (ids(next) !== ids(kept) || ids(order) !== ids(mounted)) setKept({ kept: next, mounted: order })
  return order.map((v) => (
    <Activity key={keyOf(v)} mode={shown && keyOf(v) === keyOf(shown) ? 'visible' : 'hidden'}>
      <AppViewScreen installation={v.installation} view={v.view} onGone={onGone} />
    </Activity>
  ))
}

const keyOf = (v: KeptView) => `${v.installation}:${v.view}`

/** A view placed in the sidebar, full screen: Renshi's row is the window's title bar. */
function AppViewScreen({ installation, view, onGone }: { installation: string; view: string; onGone: () => void }) {
  const settings = useSettings()
  const found = settings.apps?.find((a) => a.id === installation)
  const shown = found?.views.find((v) => v.id === view)
  // Removed (from its ⋯, Settings…) while it shows: back to the home screen.
  const [seen, setSeen] = useState(false)
  if (shown && !seen) setSeen(true)
  const gone = seen && !shown
  useEffect(() => {
    if (gone) onGone()
  }, [gone, onGone])
  if (!found || !shown) return null
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <AppViewHost installation={found} view={shown} chrome leading={<SidebarToggle />} trailing={<TitleBarSpacer />} />
    </div>
  )
}
