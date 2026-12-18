import { useEffect, useState } from 'react'
import { Button, cn, Spinner } from '@renshi/ui'
import { SendIcon, Undo2Icon } from 'lucide-react'
import { heldFor, sendingText } from '../format'

/**
 * A message being sent, held for Undo (`compose.ts` `sendDraft`): its time left, said where it was written (the
 * conversation's reply row, the review's), and in the toast after Send.
 */

/** Now, again each half second until `sendAt`. */
function useNow(sendAt: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (now >= sendAt) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(500, sendAt - now))
    return () => clearTimeout(timer)
  }, [now, sendAt])
  return now
}

/** "Sending in 8 s" ("Sending to Rui Tavares in 8 s"), again each half second, then "Sending…". */
export function useSendingText(sendAt: number, to?: string): string {
  return sendingText(sendAt, useNow(sendAt), to)
}

/** The toast's words after Send: "Sending in 8 s" (its action is Undo). */
export function SendingToast({ sendAt }: { sendAt: number }) {
  return <span className="tabular-nums">{useSendingText(sendAt)}</span>
}

/** A quiet line where the message was written: "Sending in 8 s · Undo" ("Sending to Rui Tavares in 8 s · Undo"). */
export function SendingLine({ sendAt, to, onUndo, undoing = false, className }: { sendAt: number; to?: string; onUndo?: () => void; undoing?: boolean; className?: string }) {
  const text = useSendingText(sendAt, to)
  return (
    <div role="status" className={cn('flex min-h-8 min-w-0 items-center gap-2 text-sm text-muted-foreground', className)}>
      {text.endsWith('…') ? <Spinner className="size-3.5 flex-none" /> : <SendIcon className="size-3.5 flex-none" />}
      <span className="min-w-0 truncate tabular-nums">{text}</span>
      {onUndo && (
        <>
          <span aria-hidden>·</span>
          <Button variant="link" size="inline-xs" disabled={undoing} onClick={onUndo}>
            Undo
          </Button>
        </>
      )}
    </div>
  )
}

/**
 * Send's row while the message is held (the review's): what is left, a bar running down to it, and Undo where the
 * pointer already is.
 */
export function SendingBar({ sendAt, to, onUndo, undoing = false }: { sendAt: number; to?: string; onUndo?: () => void; undoing?: boolean }) {
  const now = useNow(sendAt)
  const [whole] = useState(() => heldFor(sendAt - Date.now()))
  const left = Math.max(0, sendAt - now)
  const text = sendingText(sendAt, now, to)
  return (
    <div role="status" className="relative flex min-h-11 items-center gap-2 border-t px-3 py-2 text-sm">
      <span aria-hidden className="absolute -top-px left-0 h-0.5 bg-foreground transition-all duration-500 ease-linear" style={{ width: `${(left / whole) * 100}%` }} />
      {left > 0 ? <SendIcon className="size-4 flex-none text-muted-foreground" /> : <Spinner className="size-4 flex-none" />}
      <span className="min-w-0 flex-1 truncate tabular-nums">{text}</span>
      {onUndo && left > 0 && (
        <Button size="sm" variant="outline" disabled={undoing} onClick={onUndo}>
          <Undo2Icon data-icon="inline-start" />
          Undo
        </Button>
      )}
    </div>
  )
}
