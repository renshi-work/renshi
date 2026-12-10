import { needsYou } from '../../../shared/chats'
import { SidebarTrigger, useSidebar } from '@renshi/design/components/sidebar'
import { isMac } from '@/lib/platform'
import { cn } from '@/lib/utils'
import { useSessionList } from '@/store/sessions/hooks'

/**
 * Re-opens the collapsed sidebar from a screen's title bar (an `aria-label`, no tooltip). On macOS it leaves 88 px for the
 * traffic lights, which the sidebar header normally sits under. A dot while a session needs the
 * user (`needsYou`: an approval, an answer, an error), since the hidden sidebar cannot say it. It fades in after the
 * sidebar's slide.
 */
export function SidebarToggle() {
  const { state } = useSidebar()
  if (state === 'expanded') return null
  return (
    // Fades in once the sidebar has slid out (its 200 ms), so the sidebar's own button and this one are never on screen
    // together; it goes at once when the sidebar comes back with its own.
    <div
      className={cn(
        'flex shrink-0 animate-in items-center delay-200 duration-150 fade-in-0 fill-mode-backwards app-no-drag',
        isMac ? 'pl-22' : 'pl-2'
      )}
    >
      <HiddenSidebarTrigger />
    </div>
  )
}

/** Mounted only while the sidebar is hidden, so the session list is read only then. */
function HiddenSidebarTrigger() {
  const attention = useSessionList().some(needsYou)
  return (
    <span className="relative flex">
      <SidebarTrigger aria-label={attention ? 'Show sidebar, a session needs you' : 'Show sidebar'} />
      {attention && <span aria-hidden className="pointer-events-none absolute top-1 right-1 size-2 rounded-full bg-warning ring-2 ring-background" />}
    </span>
  )
}
