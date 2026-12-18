import { memo } from 'react'
import { AlertCircleIcon, InfoIcon } from 'lucide-react'
import type { Attachable } from '../../../../shared/attachables'
import { NEEDS_NEWER } from '../../../../shared/core/newer'
import type { MessagePart } from '../../../../shared/core/transcript'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Bubble, BubbleContent } from '@renshi/design/components/bubble'
import { Marker, MarkerContent, MarkerIcon } from '@renshi/design/components/marker'
import { Message, MessageContent } from '@renshi/design/components/message'
import { MarkdownContent } from '@/components/MarkdownContent'
import { RoutineLinkCard } from '../../../../features/routines/renderer'
import { AttachmentPill } from '@/chat/composer/AttachmentPill'
import { bubbleParts } from '@/chat/composer/message-editor'
import { rendererKind } from '@/attachables'
import { ChatLink, linkify } from '../../../../features/links/renderer'
import { AnswerItemContext } from '@/settings/ask-variables-context'
import { quoteMark } from '@/chat/transcript/transcript-quote'

/**
 * The user's message: a soft bubble on the right. Written with attachments inline (`parts`), they
 * are pills in its words, as in the composer. Older messages show their pills above it. In both, an
 * agent artifact that went with comments follows as a card; sent without words, the cards are the message.
 * Plain text (no markdown), its URLs are `ChatLink`s.
 */
export const UserMessage = memo(function UserMessage({
  itemId,
  sessionId,
  text,
  parts,
  artifacts,
  via,
  onOpenArtifact
}: {
  /** The transcript item (a passage of it can be quoted). */
  itemId: string
  sessionId: string
  text: string
  parts?: MessagePart[]
  artifacts?: Attachable[]
  /** SDK 1.6: the app whose page in the chat sent it, on the user's press (`MessageFrom`): "via Mail" under it. */
  via?: string
  onOpenArtifact: (artifactId: string) => void
}) {
  if (parts)
    return <InlineUserMessage itemId={itemId} sessionId={sessionId} parts={parts} artifacts={artifacts ?? []} via={via} onOpenArtifact={onOpenArtifact} />
  // Sent without places in the text (older messages, the browser's Reply): the pills above the bubble.
  const pills = text.trim() ? artifacts : artifacts?.filter((a) => !hasCard(a))
  return (
    <Message align="end" className="mt-2" {...quoteMark(itemId, 'user')}>
      <MessageContent className="items-end gap-1.5">
        {pills && pills.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {pills.map((a) => (
              <AttachmentPill key={a.id} sessionId={sessionId} target={{ artifact: a }} title="" onOpen={() => onOpenArtifact(a.id)} />
            ))}
          </div>
        )}
        {text.trim() && (
          <Bubble align="end" variant="muted">
            <BubbleContent variant="sent" className="whitespace-pre-wrap">
              <LinkedText text={text} />
            </BubbleContent>
          </Bubble>
        )}
        {artifacts && <AttachmentCards artifacts={artifacts} onOpenArtifact={onOpenArtifact} />}
        {via && <ViaLine app={via} />}
      </MessageContent>
    </Message>
  )
})

/** Whether its kind draws it as a card under a sent message (an agent artifact that went with comments). */
function hasCard(a: Attachable): boolean {
  const { AfterMessage: Card, count } = rendererKind(a).pill
  return !!Card && (!count || count(a, 0) > 0)
}

/** The attachments drawn as cards, in the message's order, on the bubble's right edge. */
function AttachmentCards({ artifacts, onOpenArtifact }: { artifacts: Attachable[]; onOpenArtifact: (artifactId: string) => void }) {
  const carded = artifacts.filter(hasCard)
  if (!carded.length) return null
  return (
    <div className="flex w-full min-w-0 flex-col items-end gap-1.5">
      {carded.map((a) => {
        const Card = rendererKind(a).pill.AfterMessage
        return Card && <Card key={a.id} attachable={a} onOpen={() => onOpenArtifact(a.id)} />
      })}
    </div>
  )
}

/** A user message's words, its URLs as `ChatLink`s (written by the user: their sites' icons are fetched). */
function LinkedText({ text }: { text: string }) {
  return linkify(text).map((segment, i) =>
    segment.kind === 'url' ? (
      <ChatLink
        key={i}
        href={segment.text}
        author="user"
        className="break-all text-info underline-offset-3 hover:underline"
      >
        {segment.text}
      </ChatLink>
    ) : (
      segment.text
    )
  )
}

function InlineUserMessage({
  itemId,
  sessionId,
  parts: saved,
  artifacts,
  via,
  onOpenArtifact
}: {
  itemId: string
  sessionId: string
  parts: MessagePart[]
  artifacts: Attachable[]
  via?: string
  onOpenArtifact: (artifactId: string) => void
}) {
  const carded = new Set(artifacts.filter(hasCard).map((a) => a.id))
  const parts = bubbleParts(saved, carded)
  const words = parts.some((p) => 'text' in p && p.text.trim())
  const inline = new Set(parts.flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))
  // Attached without a place in the text (sent from the browser's Reply, or attached meanwhile): after the words.
  const after = artifacts.filter((a) => !inline.has(a.id) && (words || !carded.has(a.id)))
  const pill = (id: string, key: string) => {
    const artifact = artifacts.find((a) => a.id === id)
    return (
      <AttachmentPill
        key={key}
        sessionId={sessionId}
        target={artifact && { artifact }}
        title="Deleted attachment"
        onOpen={() => onOpenArtifact(id)}
      />
    )
  }
  return (
    <Message align="end" className="mt-2" {...quoteMark(itemId, 'user')}>
      <MessageContent className="items-end gap-1.5">
        {(parts.length > 0 || after.length > 0) && (
          <Bubble align="end" variant="muted">
            <BubbleContent variant="sent" className="whitespace-pre-wrap">
              {/* A pill is taller than a line of text: room for it on every line. */}
              <div className="leading-6">
                {parts.map((p, i) => ('text' in p ? <span key={i}><LinkedText text={p.text} /></span> : 'artifactId' in p ? pill(p.artifactId, `${i}`) : <span key={i} className="text-muted-foreground">[{NEEDS_NEWER}]</span>))}
                {after.map((a) => (
                  <span key={a.id}>
                    {' '}
                    {pill(a.id, a.id)}
                  </span>
                ))}
              </div>
            </BubbleContent>
          </Bubble>
        )}
        <AttachmentCards artifacts={artifacts} onOpenArtifact={onOpenArtifact} />
        {via && <ViaLine app={via} />}
      </MessageContent>
    </Message>
  )
}

/** Under a message an app's page sent (`chat.send`): which app, so the user sees it was not typed. */
function ViaLine({ app }: { app: string }) {
  return <span className="max-w-full truncate px-1 text-xs text-muted-foreground">via {app}</span>
}

/** The agent's answer: full-width markdown, no bubble. */
export const AssistantMessage = memo(function AssistantMessage({ itemId, text }: { itemId: string; text: string }) {
  return (
    <Message {...quoteMark(itemId, 'agent')}>
      <MessageContent>
        <AnswerItemContext.Provider value={itemId}>
          <MarkdownContent text={text} RoutineLink={RoutineLinkCard} />
        </AnswerItemContext.Provider>
      </MessageContent>
    </Message>
  )
})

export const Notice = memo(function Notice({ level, text, note }: { level: 'info' | 'error'; text: string; note?: string }) {
  if (level === 'error') {
    return (
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>Something went wrong</AlertTitle>
        <AlertDescription className="whitespace-pre-wrap">{text}</AlertDescription>
        {note && <p className="col-start-2 mt-1 text-sm text-muted-foreground">{note}</p>}
      </Alert>
    )
  }
  return (
    <Marker>
      <MarkerIcon>
        <InfoIcon />
      </MarkerIcon>
      <MarkerContent className="whitespace-pre-wrap">{text}</MarkerContent>
    </Marker>
  )
})
