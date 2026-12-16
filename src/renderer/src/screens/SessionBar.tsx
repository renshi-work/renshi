import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { SessionMeta } from '../../../shared/core/sessions'
import { OpenInButton } from '../../../features/open-in/renderer'
import { SidebarToggle } from '@/components/SidebarToggle'
import { TitleBarSpacer } from '@/components/TitleBarSpacer'
import { cn } from '@/lib/utils'

/**
 * The session's one bar, above the chat / workspace split: its empty parts drag the window, no
 * tooltips (`aria-label`s only). The left section is as wide as the chat pane (`--chat-pane`, written by a
 * ResizeObserver on the pane, so it follows a drag or the glide in the same frame): the sidebar's toggle while the
 * sidebar is hidden, then the chats (`chats`: pills or "New chat", the +, Closed chats). The right section, over the
 * workspace: its tabs and + (`children`), then Open in, the workspace's toggle (`toggle`) and `TitleBarSpacer`. While the
 * workspace is shown that section is its tab bar: the `tab-bar` ground and a line under it, which the selected tab covers
 * to join the content below, and a 1 px line at the split, continuing the handle. While it is hidden the chats take the
 * bar's width, the workspace's tabs (if any) at its right end, plain pills that scroll before they cover the chats. The
 * new session page (`SessionMeta.draft`) has no chats, tabs or Open in.
 */
export function SessionBar({
  meta,
  chatPane,
  workspaceShown,
  chats,
  children,
  toggle
}: {
  meta: SessionMeta
  /** The chat pane, whose width the left section follows. */
  chatPane: RefObject<HTMLElement | null>
  workspaceShown: boolean
  /** The chat side: the pills or "New chat", the +, Closed chats. */
  chats: ReactNode
  /** The workspace side, before Open in: the slot its tabs render into. */
  children?: ReactNode
  /** At the far right, after Open in: the slot of the button hiding or showing the workspace. */
  toggle?: ReactNode
}) {
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const pane = chatPane.current
    const el = bar.current
    if (!pane || !el) return
    const update = () => el.style.setProperty('--chat-pane', `${pane.getBoundingClientRect().width}px`)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [chatPane])

  return (
    <div ref={bar} className="flex h-11 shrink-0 items-center bg-background app-drag">
      <div className={cn('flex h-full items-center gap-1 px-2', workspaceShown ? 'w-(--chat-pane) shrink-0' : 'min-w-40 flex-auto')}>
        <SidebarToggle />
        {chats}
      </div>
      <div className={cn('flex h-full min-w-0 items-center gap-2 pr-2', workspaceShown && 'flex-1 items-end border-b border-l bg-tab-bar pl-2')}>
        <div className={cn('flex min-w-0 flex-1 items-center', workspaceShown && 'items-end')}>{children}</div>
        {/* On the tabs' line: they sit on the bar's bottom edge. */}
        <div className={cn('flex shrink-0', workspaceShown && 'pb-1.5')}>
          {!meta.draft && <OpenInButton sessionId={meta.id} cwd={meta.cwd} />}
        </div>
        {toggle}
        <TitleBarSpacer />
      </div>
    </div>
  )
}
