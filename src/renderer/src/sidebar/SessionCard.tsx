import { useState } from 'react'
import { AlarmClockIcon, CheckIcon, Undo2Icon } from 'lucide-react'
import { sessionStatus, settleRefusal } from '../../../shared/chats'
import type { SessionMeta } from '../../../shared/core/sessions'
import { Button } from '@renshi/design/components/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import { SidebarMenuItem } from '@renshi/design/components/sidebar'
import { KeyHint } from '@/components/KeyHint'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { RenameField } from '@/components/RenameField'
import { useProjects } from '@/hooks/use-projects'
import { useTimerNow } from '@/hooks/use-now'
import { menuFromKeys } from '@/lib/menu-from-keys'
import { cardStatus, workingSince, type CardStatus } from '@/lib/session-card'
import { placeName } from '@/lib/sessions'
import { ariaShortcut } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { SessionMenuItems, type SessionAction } from '@/sidebar/SessionMenuItems'

/**
 * One session in the sidebar, a two-line card: the project (avatar and name) and the status slot on line 1, the title
 * on line 2. The slot shows the time since the last activity, or a pulsing blue dot and the turn's length while an
 * agent works; what the session waits for is only in its tooltip, the bold title and the card's place say the rest.
 * Hovering or keyboard focus puts "✓ Settle" (Unsettle in Settled) in the slot, unless the session works or waits on
 * the user; right-click, Shift+F10 or the Menu key opens the session menu; double-clicking the title renames it. `group` is where the sidebar shows it:
 * Working and Settled dim the title. `data-session` is the card's session id, for the sidebar's arrow keys. While ⌘ (Ctrl)
 * is held (`useKeyHints`), the first nine cards show their key (⌘1…⌘9) in the slot's place; hover and focus still put
 * Settle there. An alarm clock before the time marks a routine's run.
 */
export function SessionCard({
  session,
  active,
  group,
  renaming,
  onRenameDone,
  deleting,
  shortcut,
  showShortcut,
  onOpen,
  onAction
}: {
  session: SessionMeta
  /** The session on screen. */
  active: boolean
  group: 'list' | 'working' | 'settled'
  /** The title is a text field (F2, or Rename in the menu). */
  renaming: boolean
  /** The new title, or null when cancelled or unchanged. */
  onRenameDone: (title: string | null) => void
  /** Its folder is being removed after the Delete confirmation. */
  deleting?: boolean
  /** Its digit for ⌘1…⌘9 (`sessionShortcuts`), for the first nine. */
  shortcut?: number
  /** ⌘ (Ctrl) is held: the slot shows the key, when the card has one. */
  showShortcut: boolean
  onOpen: (id: string) => void
  onAction: (action: SessionAction, session: SessionMeta) => void
}) {
  const place = placeName(session.project, useProjects())
  const now = useTimerNow(workingSince(session))
  const [menuOpen, setMenuOpen] = useState(false)
  const status = cardStatus(session, now)
  const needsYou = status.activity !== 'none' && status.activity !== 'working'
  const strong = needsYou || sessionStatus(session).unread
  const settled = !!session.settledAt
  // Settling is refused while an agent works, the session needs the user or a queue holds messages (`settleRefusal`), so it is not offered.
  const actions = !deleting && !renaming && (settled || !settleRefusal(session))
  // Settle takes the status slot's place on hover, keyboard focus, or while the session menu is open.
  const swap = 'group-hover/menu-item:invisible group-has-focus-visible/menu-item:invisible'

  const card = (
    <>
      <span className="flex h-4 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <ProjectAvatar path={session.project} />
        <span className="min-w-0 flex-1 truncate">{place}</span>
        {session.routine && (
          <span title="From a routine" className={cn('flex shrink-0', actions && swap, actions && menuOpen && 'invisible')}>
            <AlarmClockIcon aria-hidden className="size-3" />
            <span className="sr-only">From a routine</span>
          </span>
        )}
        {deleting ? (
          <span className="flex shrink-0 items-center gap-1 whitespace-nowrap">
            <span aria-hidden className="size-2 shrink-0 rounded-full bg-muted-foreground" />
            Deleting…
          </span>
        ) : showShortcut && shortcut && !renaming ? (
          <span className={cn('flex shrink-0 items-center', actions && swap, actions && menuOpen && 'invisible')}>
            <KeyHint keys={`mod+${shortcut}`} />
          </span>
        ) : (
          <StatusSlot {...status} className={cn(actions && swap, actions && menuOpen && 'invisible')} />
        )}
      </span>
      {renaming ? (
        <RenameField value={session.title} label="Session name" className="h-5 ring-sidebar-ring" onDone={onRenameDone} />
      ) : (
        <span
          className={cn('truncate text-sm', strong && 'font-semibold', (group !== 'list' || deleting) && 'text-muted-foreground')}
          onDoubleClick={() => !deleting && onAction('rename', session)}
        >
          {session.title}
        </span>
      )}
    </>
  )

  const look = cn(
    'flex w-full min-w-0 flex-col gap-1 rounded-lg px-2.5 py-2 text-left text-sidebar-foreground outline-hidden',
    // The open one is a raised card (a surface, never tinted); the others are lit by the whole item's hover, so it stays
    // lit while the pointer is on Settle (a sibling over the card).
    active ? 'bg-card shadow-xs ring-1 ring-sidebar-border' : 'group-hover/menu-item:bg-foreground/8',
    deleting && 'opacity-50'
  )

  return (
    <SidebarMenuItem data-session={session.id}>
      <ContextMenu onOpenChange={setMenuOpen}>
        <ContextMenuTrigger asChild disabled={renaming || deleting}>
          {renaming ? (
            <div title={session.title} className={look}>
              {card}
            </div>
          ) : (
            <button
              type="button"
              data-nav=""
              // Settle covers the routine's mark on hover, so the card says it too.
              title={session.routine ? `${session.title}\nFrom a routine` : session.title}
              aria-current={active ? 'page' : undefined}
              aria-keyshortcuts={shortcut ? ariaShortcut(`mod+${shortcut}`) : undefined}
              disabled={deleting}
              className={cn(look, 'focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset')}
              onClick={() => onOpen(session.id)}
              onKeyDown={menuFromKeys}
              onKeyUp={(e) => e.key === 'ContextMenu' && e.preventDefault()}
            >
              {card}
            </button>
          )}
        </ContextMenuTrigger>
        <ContextMenuContent className="w-52">
          <SessionMenuItems session={session} onAction={onAction} />
        </ContextMenuContent>
      </ContextMenu>
      {actions && (
        // Opaque, the card's own colour (the open card's surface, else the sidebar under the hover tint), so the project
        // name under it does not show through.
        <span
          className={cn(
            'absolute top-1 right-1.5 hidden rounded-md group-hover/menu-item:flex group-has-focus-visible/menu-item:flex',
            active ? 'bg-card' : 'bg-sidebar',
            menuOpen && 'flex'
          )}
        >
          <span className={cn('flex items-center rounded-md', !active && 'group-hover/menu-item:bg-foreground/8')}>
            <Button variant="ghost" size="xs" onClick={() => onAction(settled ? 'unsettle' : 'settle', session)}>
              {settled ? <Undo2Icon /> : <CheckIcon />}
              {settled ? 'Unsettle' : 'Settle'}
            </Button>
          </span>
        </span>
      )}
    </SidebarMenuItem>
  )
}

/**
 * The status slot (`cardStatus`): the time, or a pulsing blue dot and the turn's length while working. What the
 * session waits for is the native tooltip, and read out to screen readers before the time.
 */
function StatusSlot({ activity, text, tooltip, className }: CardStatus & { className?: string }) {
  return (
    <span title={tooltip} className={cn('flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums', className)}>
      {activity === 'working' && <span aria-hidden className="size-2 shrink-0 rounded-full bg-info motion-safe:animate-pulse" />}
      {tooltip && <span className="sr-only">{tooltip}</span>}
      {text}
    </span>
  )
}
