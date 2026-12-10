import { CheckIcon, DownloadIcon, FolderOpenIcon, MailIcon, MailOpenIcon, PencilIcon, Trash2Icon, Undo2Icon } from 'lucide-react'
import { sessionStatus, settleRefusal } from '../../../shared/chats'
import { sessionHasReport } from '../../../shared/profiles'
import type { SessionMeta } from '../../../shared/core/sessions'
import { ContextMenuGroup, ContextMenuItem, ContextMenuSeparator } from '@renshi/design/components/context-menu'
import { useSettings } from '@/hooks/use-settings'

export type SessionAction = 'rename' | 'toggle-unread' | 'settle' | 'unsettle' | 'reveal' | 'export' | 'delete'

/**
 * The session card's menu (right-click, Shift+F10 or the Menu key). Settle reads Unsettle on a settled session; a
 * session that works or waits for the user cannot be settled.
 */
export function SessionMenuItems({ session, onAction }: { session: SessionMeta; onAction: (action: SessionAction, session: SessionMeta) => void }) {
  const run = (action: SessionAction) => () => onAction(action, session)
  const { unread } = sessionStatus(session)
  const settings = useSettings()
  return (
    <>
      <ContextMenuGroup>
        <ContextMenuItem onSelect={run('rename')}>
          <PencilIcon />
          Rename
        </ContextMenuItem>
        <ContextMenuItem onSelect={run('toggle-unread')}>
          {unread ? <MailOpenIcon /> : <MailIcon />}
          {unread ? 'Mark as read' : 'Mark as unread'}
        </ContextMenuItem>
        {session.settledAt ? (
          <ContextMenuItem onSelect={run('unsettle')}>
            <Undo2Icon />
            Unsettle
          </ContextMenuItem>
        ) : (
          <ContextMenuItem onSelect={run('settle')} disabled={!!settleRefusal(session)}>
            <CheckIcon />
            Settle
          </ContextMenuItem>
        )}
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ContextMenuItem onSelect={run('reveal')}>
          <FolderOpenIcon />
          Open folder
        </ContextMenuItem>
        {/* Only where checks and bugs are recorded (a profile with results), or were. */}
        {sessionHasReport(settings, session) && (
          <ContextMenuItem onSelect={run('export')} disabled={!session.counts || !Object.values(session.counts).some(Boolean)}>
            <DownloadIcon />
            Export report…
          </ContextMenuItem>
        )}
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ContextMenuItem variant="destructive" onSelect={run('delete')}>
          <Trash2Icon />
          Delete…
        </ContextMenuItem>
      </ContextMenuGroup>
    </>
  )
}
