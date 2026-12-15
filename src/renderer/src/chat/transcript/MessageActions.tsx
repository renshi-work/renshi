import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BugIcon, CheckIcon, CopyIcon, GitBranchIcon, PencilIcon, RotateCcwIcon, type LucideIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@renshi/design/components/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { cn } from '@/lib/utils'
import { report } from '@/lib/report'

/** Puts `text` on the clipboard; with `html`, a rich editor pastes it formatted. */
export function copyText(text: string, html?: string): void {
  const write = html
    ? navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })])
    : navigator.clipboard.writeText(text)
  report(write, 'Could not copy')
}

/** What an action does to a message (`copy` swaps its icon for a tick for a moment). */
export type MessageActionKind = 'copy' | 'edit' | 'branch' | 'retry' | 'report'

export interface MessageAction {
  kind: MessageActionKind
  /** Its name in the right-click menu, its button's tooltip and for screen readers ("Copy", "New chat from here"). */
  label: string
  run: () => void
  /** Only in the right-click menu (a second copy, "Copy error"). */
  menuOnly?: boolean
}

const ICONS: Record<MessageActionKind, LucideIcon> = { copy: CopyIcon, edit: PencilIcon, branch: GitBranchIcon, retry: RotateCcwIcon, report: BugIcon }

/**
 * The quiet row of icons under a message: shown while the
 * pointer is over the message's group or the keyboard is in it, its height always kept so the thread never moves. Each
 * button's tooltip names its action, as the right-click menu does.
 */
export function MessageActionRow({ actions, align = 'start' }: { actions: MessageAction[]; align?: 'start' | 'end' }) {
  const shown = actions.filter((a) => !a.menuOnly)
  return (
    <div
      className={cn(
        'flex h-6 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover/message:opacity-100 focus-within:opacity-100',
        align === 'end' && 'justify-end'
      )}
    >
      {shown.map((action) => (
        <ActionButton key={action.kind} action={action} />
      ))}
    </div>
  )
}

function ActionButton({ action }: { action: MessageAction }) {
  const [done, setDone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const Icon = done ? CheckIcon : ICONS[action.kind]
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground"
          aria-label={action.label}
          onClick={() => {
            action.run()
            if (action.kind !== 'copy') return
            setDone(true)
            clearTimeout(timer.current)
            timer.current = setTimeout(() => setDone(false), 1500)
          }}
        >
          <Icon />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{action.label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * The right-click menu of a message or row: the same actions, named, after "Copy selection" when text of it is
 * selected. Text in it stays selectable.
 */
export function MessageActionMenu({ actions, children, className }: { actions: MessageAction[]; children: ReactNode; className?: string }) {
  const [selection, setSelection] = useState('')
  if (!actions.length) return children
  const items: MessageAction[] = selection ? [{ kind: 'copy', label: 'Copy selection', run: () => copyText(selection) }, ...actions] : actions
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className={cn('select-text', className)}
          onContextMenu={(e) => {
            const picked = window.getSelection()
            const inside = picked && !picked.isCollapsed && e.currentTarget.contains(picked.anchorNode) && e.currentTarget.contains(picked.focusNode)
            setSelection(inside ? picked.toString() : '')
          }}
        >
          {children}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        {items.map((action) => {
          const Icon = ICONS[action.kind]
          return (
            <ContextMenuItem key={action.label} onSelect={action.run}>
              <Icon />
              {action.label}
            </ContextMenuItem>
          )
        })}
      </ContextMenuContent>
    </ContextMenu>
  )
}
