import { useEffect, useState } from 'react'
import { MinusIcon, PlusIcon, TriangleAlertIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { chatTraceNote, turnsLabel, type ChatTurnsText } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { errorMessage } from '@/lib/errors'
import { feedbackClient } from './client'
import { updateDraft } from './feedback-store'
import { SentText } from './ItemRow'

/** "Conversation", ticked: [−] Last n of N messages [+] and All, and what it holds. */
export function ChatTurns({ turns, total }: { turns: number | 'all'; total: number }) {
  const all = turns === 'all' || turns >= total
  const n = turns === 'all' ? total : Math.min(turns, total)
  const setTurns = (next: number | 'all') => updateDraft((d) => ({ ...d, turns: next }))
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <div className="flex items-center rounded-md border" role="group" aria-label="How many messages to send">
          <Button variant="ghost" size="icon-xs" aria-label="One message fewer" disabled={n <= 1} onClick={() => setTurns(n - 1)}>
            <MinusIcon />
          </Button>
          <span className="min-w-32 px-1 text-center text-xs tabular-nums">{turnsLabel(turns, total)}</span>
          <Button variant="ghost" size="icon-xs" aria-label="One message more" disabled={all} onClick={() => setTurns(n + 1 >= total ? 'all' : n + 1)}>
            <PlusIcon />
          </Button>
        </div>
        <Button variant={all ? 'secondary' : 'outline'} size="xs" aria-pressed={all} onClick={() => setTurns(all ? Math.max(1, total - 1) : 'all')}>
          All
        </Button>
      </div>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <TriangleAlertIcon className="size-3.5 text-warning" />
        Includes your messages and everything the agent did
      </div>
    </div>
  )
}

/** The chat's turns as sent, read from main: `chat.md`, then what each tool call received and returned (its trace). */
export function ChatText({ chatId, turns }: { chatId: ChatId; turns: number | 'all' }) {
  const [sent, setSent] = useState<ChatTurnsText | null>(null)
  const [failed, setFailed] = useState('')
  useEffect(() => {
    let live = true
    feedbackClient.chatTurns(chatId, turns).then(
      (r) => live && setSent(r),
      (err: unknown) => live && setFailed(errorMessage(err))
    )
    return () => {
      live = false
    }
  }, [chatId, turns])
  if (failed) return <div className="text-xs text-destructive">{failed}</div>
  if (sent === null) return <Spinner />
  return (
    <div className="flex flex-col gap-2">
      <SentText text={sent.text} />
      {sent.trace && (
        <div className="flex flex-col gap-1">
          <div className="text-xs font-medium">{chatTraceNote}</div>
          <SentText text={sent.trace} />
        </div>
      )}
    </div>
  )
}
