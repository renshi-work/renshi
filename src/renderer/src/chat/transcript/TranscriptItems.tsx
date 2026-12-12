import { memo } from 'react'
import { AlertCircleIcon, InfoIcon } from 'lucide-react'
import type { Attachable } from '../../../../shared/attachables'
import type { MessagePart } from '../../../../shared/core/transcript'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Bubble, BubbleContent } from '@renshi/design/components/bubble'
import { Marker, MarkerContent, MarkerIcon } from '@renshi/design/components/marker'
import { Message, MessageContent } from '@renshi/design/components/message'
import { MarkdownContent } from '@/components/MarkdownContent'
import { AttachmentPill } from '@/chat/composer/AttachmentPill'
import { trimMessageParts } from '@/chat/composer/message-editor'
import { rendererKind } from '@/attachables'
import { ChatLink, linkify } from '../../../../features/links/renderer'
import { quoteMark } from '@/chat/transcript/transcript-quote'

/**
 * The user's message: a soft bubble on the right. Written with attachments inline (`parts`), they
 * are pills in its words, as in the composer. Older messages show their pills above it. In both, the
 * comments that went with an agent artifact follow the bubble. Plain text (no markdown), its URLs are `ChatLink`s.
 */
export const UserMessage = memo(function UserMessage({
  itemId,
  sessionId,
  text,
  parts,
  artifacts,
  onOpenArtifact,
  onOpenInApp
}: {
  /** The transcript item (a passage of it can be quoted). */
  itemId: string
  sessionId: string
  text: string
  parts?: MessagePart[]
  artifacts?: Attachable[]
  onOpenArtifact: (artifactId: string) => void
  /** Opens a link in Renshi's browser (⌘/Ctrl-click). Absent: the chat has no browser. */
  onOpenInApp?: (href: string) => void
}) {
  if (parts)
    return <InlineUserMessage itemId={itemId} sessionId={sessionId} parts={parts} artifacts={artifacts ?? []} onOpenArtifact={onOpenArtifact} onOpenInApp={onOpenInApp} />
  // Sent without places in the text (older messages, the browser's Reply): the pills above the bubble.
  return (
    <Message align="end" className="mt-2" {...quoteMark(itemId, 'user')}>
      <MessageContent className="items-end gap-1.5">
        {artifacts && artifacts.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {artifacts.map((a) => (
              <AttachmentPill key={a.id} sessionId={sessionId} target={{ artifact: a }} title="" onOpen={() => onOpenArtifact(a.id)} />
            ))}
          </div>
        )}
        <Bubble align="end" variant="muted">
          <BubbleContent className="rounded-2xl rounded-br-md px-3.5 py-2 whitespace-pre-wrap">
            <LinkedText text={text} onOpenInApp={onOpenInApp} />
          </BubbleContent>
        </Bubble>
        {artifacts && <AfterMessage artifacts={artifacts} onOpenArtifact={onOpenArtifact} />}
      </MessageContent>
    </Message>
  )
})

/**
 * What its kinds draw under a sent message (an agent artifact's comments that went with it), in the order of its
 * attachments: one column on the bubble's right edge, no wider than the bubble. Each group names its attachment
 * when more than one draws something.
 */
function AfterMessage({ artifacts, onOpenArtifact }: { artifacts: Attachable[]; onOpenArtifact: (artifactId: string) => void }) {
  const groups = artifacts.flatMap((a) => {
    const { AfterMessage: After, count } = rendererKind(a).pill
    return After && (!count || count(a, 0) > 0) ? [{ a, After }] : []
  })
  if (!groups.length) return null
  return (
    <div className="flex w-fit max-w-4/5 min-w-0 flex-col gap-2 self-end">
      {groups.map(({ a, After }) => (
        <After key={a.id} attachable={a} labeled={groups.length > 1} onOpen={() => onOpenArtifact(a.id)} />
      ))}
    </div>
  )
}

/** A user message's words, its URLs as `ChatLink`s (written by the user: their sites' icons are fetched). */
function LinkedText({ text, onOpenInApp }: { text: string; onOpenInApp?: (href: string) => void }) {
  return linkify(text).map((segment, i) =>
    segment.kind === 'url' ? (
      <ChatLink
        key={i}
        href={segment.text}
        onOpenInApp={onOpenInApp}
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
  onOpenArtifact,
  onOpenInApp
}: {
  itemId: string
  sessionId: string
  parts: MessagePart[]
  artifacts: Attachable[]
  onOpenArtifact: (artifactId: string) => void
  onOpenInApp?: (href: string) => void
}) {
  // Saved before the composer trimmed its empty last paragraph: no blank line under the words.
  const parts = trimMessageParts(saved)
  const inline = new Set(parts.flatMap((p) => ('artifactId' in p ? [p.artifactId] : [])))
  // Attached without a place in the text (sent from the browser's Reply, or attached meanwhile): after the words.
  const after = artifacts.filter((a) => !inline.has(a.id))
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
        <Bubble align="end" variant="muted">
          <BubbleContent className="rounded-2xl rounded-br-md px-3.5 py-2 leading-6 whitespace-pre-wrap">
            {parts.map((p, i) => ('text' in p ? <span key={i}><LinkedText text={p.text} onOpenInApp={onOpenInApp} /></span> : 'artifactId' in p ? pill(p.artifactId, `${i}`) : null))}
            {after.map((a) => (
              <span key={a.id}>
                {' '}
                {pill(a.id, a.id)}
              </span>
            ))}
          </BubbleContent>
        </Bubble>
        <AfterMessage artifacts={artifacts} onOpenArtifact={onOpenArtifact} />
      </MessageContent>
    </Message>
  )
}

/** The agent's answer: full-width markdown, no bubble. */
export const AssistantMessage = memo(function AssistantMessage({ itemId, text, onOpenInApp }: { itemId: string; text: string; onOpenInApp?: (href: string) => void }) {
  return (
    <Message {...quoteMark(itemId, 'agent')}>
      <MessageContent>
        <MarkdownContent text={text} onOpenInApp={onOpenInApp} />
      </MessageContent>
    </Message>
  )
})

export const Notice = memo(function Notice({ level, text }: { level: 'info' | 'error'; text: string }) {
  if (level === 'error') {
    return (
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>Something went wrong</AlertTitle>
        <AlertDescription className="whitespace-pre-wrap">{text}</AlertDescription>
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
