import type { ReactNode } from 'react'
import type { ChatId } from '../../../shared/core/ids'
import { alwaysSentText, hasLogs, turnsLabel, type FeedbackDiagnostics } from '../shared'
import type { FeedbackDraft } from './feedback-store'
import { clipTime } from './recording'
import { ChatText } from './ChatRow'
import { SentText } from './ItemRow'
import { LogsText } from './LogsRow'
import { ShotPictures } from './ShotsRow'

/** The chat on screen, when it has a turn: what "Conversation" can send. */
export interface ChatOnScreen {
  id: ChatId
  total: number
}

/** The kind's words in Preview. */
const KIND_LABEL = { bug: 'A bug', idea: 'An idea' } as const

/** The whole report as received: the message, then each row that is on, then what is always sent. */
export function FeedbackPreview({
  draft,
  email,
  name,
  diagnostics,
  chat
}: {
  draft: FeedbackDraft
  email: string
  name: string | undefined
  diagnostics: FeedbackDiagnostics | null
  chat: ChatOnScreen | null
}) {
  const { rows } = draft
  const sections: Array<{ title: string; body: ReactNode }> = []
  if (draft.error) sections.push({ title: 'The error you’re reporting', body: <SentText text={draft.error} /> })
  if (rows.screenshot && draft.shots.length) sections.push({ title: draft.shots.length > 1 ? 'Screenshots' : 'Screenshot', body: <ShotPictures shots={draft.shots} /> })
  if (rows.recording && draft.clip)
    sections.push({ title: `Recording (${clipTime(draft.clip.ms)})`, body: <video src={draft.clip.url} controls className="w-full rounded-md" /> })
  if (rows.activity && diagnostics && hasLogs(diagnostics)) sections.push({ title: 'Logs', body: <LogsText diagnostics={diagnostics} /> })
  if (rows.chat && chat) sections.push({ title: `Conversation: ${turnsLabel(draft.turns, chat.total).toLowerCase()}`, body: <ChatText chatId={chat.id} turns={draft.turns} /> })
  if (diagnostics) sections.push({ title: 'Always sent', body: <SentText text={alwaysSentText(diagnostics, name)} /> })
  return (
    <dl className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <dt className="text-xs font-medium text-muted-foreground">{KIND_LABEL[draft.kind]}</dt>
        <dd className="whitespace-pre-wrap">
          {draft.message.trim() || <span className="text-muted-foreground">Nothing written yet</span>}
          {email.trim() && <div className="mt-1 text-xs text-muted-foreground">Reply to {email.trim()}</div>}
        </dd>
      </div>
      {sections.map((s) => (
        <div key={s.title} className="flex flex-col gap-1">
          <dt className="text-xs font-medium text-muted-foreground">{s.title}</dt>
          <dd className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-2">{s.body}</dd>
        </div>
      ))}
    </dl>
  )
}
