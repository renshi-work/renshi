import type { ReactNode } from 'react'
import type { ChatId } from '../../../shared/core/ids'
import { alwaysSentText, hasLogs, type FeedbackDiagnostics } from '../shared'
import type { FeedbackDraft } from './feedback-store'
import { clipTime } from './recording'
import { ChatText, chatShareLabel } from './ChatTile'
import { LogsText } from './LogsTile'
import { ShotPictures } from './ShotTiles'
import { SentText } from './Tiles'

/** The chat on screen, when it has a turn: what "Conversation" can send. */
export interface ChatOnScreen {
  id: ChatId
  total: number
  /** The user's last (at most 3) messages, oldest first, one line each: the choices quote them. */
  recent: string[]
}

/** The whole report as received: the message, then what is in it, then what is always sent. */
export function FeedbackPreview({
  draft,
  name,
  diagnostics,
  chat
}: {
  draft: FeedbackDraft
  name: string | undefined
  diagnostics: FeedbackDiagnostics | null
  chat: ChatOnScreen | null
}) {
  const sections: Array<{ title: string; body: ReactNode }> = []
  if (draft.error) sections.push({ title: 'The error you’re reporting', body: <SentText text={draft.error} /> })
  if (draft.shots.length) sections.push({ title: draft.shots.length > 1 ? 'Screenshots' : 'Screenshot', body: <ShotPictures shots={draft.shots} /> })
  if (draft.clip) sections.push({ title: `Recording (${clipTime(draft.clip.ms)})`, body: <video src={draft.clip.url} controls className="w-full rounded-md" /> })
  if (draft.logs && diagnostics && hasLogs(diagnostics)) sections.push({ title: 'App logs', body: <LogsText diagnostics={diagnostics} /> })
  if (draft.chat !== null && chat)
    sections.push({ title: `Conversation: ${chatShareLabel(draft.chat, chat.total).toLowerCase()}`, body: <ChatText chatId={chat.id} turns={draft.chat} /> })
  if (diagnostics) sections.push({ title: 'Always sent', body: <SentText text={alwaysSentText(diagnostics, name)} /> })
  return (
    <dl className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <dt className="text-xs font-medium text-muted-foreground">Message</dt>
        <dd className="whitespace-pre-wrap">{draft.message.trim() || <span className="text-muted-foreground">Nothing written yet</span>}</dd>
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
