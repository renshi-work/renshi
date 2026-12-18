import { useEffect, useRef, type ReactNode } from 'react'
import { cn, Progress } from '@renshi/ui'
import { CircleAlertIcon, WifiOffIcon } from 'lucide-react'
import { mail } from './calls'
import { mailboxState } from './format'
import type { AccountView, Prefs } from './types'

/** Typing pauses this long before what was typed is saved (and as the page goes). */
export const SAVE_MS = 400

/**
 * Saves a change of the prefs after typing pauses, the changes since the last save together; what is waiting is saved
 * as the page goes (Settings closed, another tab, back to the list).
 */
export function useSaveAsTyped() {
  const waiting = useRef<Partial<Prefs> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const flush = () => {
    clearTimeout(timer.current)
    const change = waiting.current
    waiting.current = null
    if (change) void mail.setPrefs(change)
  }
  useEffect(() => flush, [])
  return (patch: Partial<Prefs>) => {
    waiting.current = { ...waiting.current, ...patch }
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_MS)
  }
}

/** A section's head in Mail's settings: its title, a line under it, a button at its right. */
export function SectionHead({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  )
}

/**
 * A mailbox's state under its name (`format.ts` `mailboxState`): Connected with its dot, its first sync's progress, or
 * the problem in red.
 */
export function StateLine({ account, className }: { account: AccountView; className?: string }) {
  const state = mailboxState(account)
  if (state.trouble) {
    return (
      <span className={cn('flex items-start gap-1.5 text-xs font-medium text-destructive', className)}>
        {state.trouble === 'offline' ? <WifiOffIcon className="mt-px size-3.5 shrink-0" /> : <CircleAlertIcon className="mt-px size-3.5 shrink-0" />}
        <span className="min-w-0 break-words">{state.text}</span>
      </span>
    )
  }
  return (
    <span className={cn('flex items-center gap-2 text-xs text-muted-foreground', className)}>
      {account.progress !== undefined ? (
        <Progress value={Math.round(account.progress * 100)} aria-label="First sync" className="h-1 w-16 shrink-0" />
      ) : (
        account.state === 'connected' && <span aria-hidden className="size-2 shrink-0 rounded-full bg-success" />
      )}
      <span className="min-w-0 truncate">{state.text}</span>
    </span>
  )
}
