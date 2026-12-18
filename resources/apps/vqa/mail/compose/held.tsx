import { useEffect, useState } from 'react'
import { Button, cn, Spinner } from '@renshi/ui'
import { SendIcon } from 'lucide-react'
import { sendingText } from '../format'

/**
 * A message being sent, held for Undo (`compose.ts` `sendDraft`): its time left, said where it was written (the
 * conversation's reply row, the review's), and in the toast after Send.
 */

/** "Sending in 8 s", again each half second, then "Sending…". */
export function useSendingText(sendAt: number): string {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (now >= sendAt) return
    const timer = setTimeout(() => setNow(Date.now()), Math.min(500, sendAt - now))
    return () => clearTimeout(timer)
  }, [now, sendAt])
  return sendingText(sendAt, now)
}

/** The toast's words after Send: "Sending in 8 s" (its action is Undo). */
export function SendingToast({ sendAt }: { sendAt: number }) {
  return <span className="tabular-nums">{useSendingText(sendAt)}</span>
}

/** A quiet line where the message was written: "Sending in 8 s · Undo". */
export function SendingLine({ sendAt, onUndo, undoing = false, className }: { sendAt: number; onUndo?: () => void; undoing?: boolean; className?: string }) {
  const text = useSendingText(sendAt)
  return (
    <div role="status" className={cn('flex min-h-8 items-center gap-2 text-sm text-muted-foreground', className)}>
      {text === 'Sending…' ? <Spinner className="size-3.5" /> : <SendIcon className="size-3.5" />}
      <span className="tabular-nums">{text}</span>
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
