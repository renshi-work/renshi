import { memo, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { TranscriptItem } from '../../../../shared/core/transcript'
import type { ChatId } from '../../../../shared/core/ids'
import type { ChatBranch, SessionMeta } from '../../../../shared/core/sessions'
import { MessageActionMenu, MessageActionRow, copyText, type MessageAction } from '@/chat/transcript/MessageActions'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { MessageScrollerItem } from '@renshi/design/components/message-scroller'
import { AppMark } from '@/components/AppMark'
import { AssistantMessage, Notice, UserMessage } from '@/chat/transcript/TranscriptItems'
import { TurnImages } from '@/chat/transcript/ToolImages'
import { turnImages, turnPages } from '@/chat/transcript/tool-images'
import { ResultFrames } from '@/chat/transcript/ResultFrames'
import { TurnFold } from '@/chat/transcript/TurnFold'
import { TurnTimeline } from '@/chat/transcript/TurnTimeline'
import { WorkingIndicator } from '@/chat/transcript/WorkingIndicator'
import { copiedIds, groupTurns, isCopyRow, turnFolds, userMessageText, type Turn, type UserItem } from '@/chat/transcript/transcript'
import { useChatItems } from '@/store/sessions/hooks'
import { cn } from '@/lib/utils'
import { RoutineRunLine } from '../../../../features/routines/renderer'
import { openFeedback, useFeedbackAvailable } from '../../../../features/feedback/renderer'
import { TranscriptPlaceContext } from '@/chat/transcript/transcript-place'

interface QuickPrompt {
  label: string
  prompt: string
}

/** What the thread's actions ask of the chat (copying is the thread's own). */
export type TranscriptAction =
  | { kind: 'edit'; item: UserItem }
  /** "New chat from here": the conversation up to and including this item. */
  | { kind: 'branch'; itemId: string }
  | { kind: 'retry'; itemId: string }

/** What `turnBlocks` draws with: the chat's place and its stable callbacks. */
interface BlockContext {
  /** Scopes the answers' `data-answer` (a branched chat holds items of the same ids). */
  chatId: ChatId
  sessionId: string
  cwd: string
  onOpenArtifact: (artifactId: string) => void
  onAction: (action: TranscriptAction) => void
  /** "Report this…" on a failed turn: Send feedback about its error (absent in a build that cannot send it). */
  onReport?: (error: string) => void
}

/** Send feedback about a failed turn's error (features/feedback). */
const reportTurnError = (error: string) => void openFeedback('turn-error', error)

/**
 * A chat's thread inside its scroller: the turns' blocks, the empty state before the first message, and the working
 * line. It reads the chat's items itself and `ChatView` does not, so a streamed item re-renders this and the live turn
 * only (finished turns keep their objects, `groupTurns`' cache, and their memoized rows skip). Memoized, with stable
 * callbacks from `ChatView`: typing re-renders the composer only.
 */
export const TranscriptView = memo(function TranscriptView({
  chatId,
  sessionId,
  cwd,
  running,
  waiting,
  onOpenArtifact,
  greeting,
  quickPrompts,
  browserHint,
  onQuickPrompt,
  onAction,
  branch,
  onShowChat,
  routine
}: {
  /** The chat whose items this reads (the composer beside it does not). */
  chatId: ChatId
  sessionId: string
  cwd: string
  running: boolean
  /** The agent waits on the user (an approval or questions): no working line. */
  waiting: boolean
  /** Stable. */
  onOpenArtifact: (artifactId: string) => void
  /** The empty state's title. */
  greeting: string
  quickPrompts: QuickPrompt[]
  /** The chat has the browser (any profile): the empty state says the user can use it too. */
  browserHint: boolean
  /** Stable. */
  onQuickPrompt: (prompt: string) => void
  /** Edit, New chat from here, Retry. Stable. */
  onAction: (action: TranscriptAction) => void
  /** The chat was made from another one: its first items came from there (dimmed, the marker after them). */
  branch?: ChatBranch
  /** Shows a chat of the session (the marker's link). Stable. */
  onShowChat: (chatId: ChatId) => void
  /** The routine that sent the chat's first message (a run's first chat only): a line above it. Stable. */
  routine?: SessionMeta['routine']
}) {
  const items = useChatItems(chatId)
  const turns = useMemo(() => groupTurns(items, running), [items, running])
  const canReport = useFeedbackAvailable()
  const ctx = useMemo<BlockContext>(
    () => ({ chatId, sessionId, cwd, onOpenArtifact, onAction, onReport: canReport ? reportTurnError : undefined }),
    [chatId, sessionId, cwd, onOpenArtifact, onAction, canReport]
  )
  // The turns copied from the chat it was branched from: every item among its first `branch.items`.
  const copied = useMemo(() => copiedIds(items, branch), [branch, items])
  const lastCopied = turns.findLastIndex((turn) => turn.items.every((i) => copied.has(i.id)))
  const place = useMemo(() => ({ sessionId, chatId }), [sessionId, chatId])
  const working = running && !waiting && !turns.at(-1)?.preparation.some((t) => t.status === 'running')
  const workingLine = useLingering(working)
  return (
    <TranscriptPlaceContext value={place}>
      {turns.length === 0 && (
        <MessageScrollerItem className="my-auto">
          <Empty className="animate-in p-0 duration-500 fade-in slide-in-from-bottom-2">
            <EmptyHeader>
              <EmptyMedia>
                <AppMark className="size-8" />
              </EmptyMedia>
              <EmptyTitle size="md">{greeting}</EmptyTitle>
              <EmptyDescription>
                {quickPrompts.length ? 'Describe what you need, or start from one of these.' : 'Describe what you need.'}
                {browserHint && ' You can use the browser yourself at any time, for example to sign in.'}
                {' The agent is AI and can make mistakes, so check its work.'}
              </EmptyDescription>
            </EmptyHeader>
            {quickPrompts.length > 0 && (
              <EmptyContent>
                <div className="flex flex-wrap justify-center gap-2">
                  {quickPrompts.map((q) => (
                    <Button key={q.label} variant="outline" size="sm" shape="pill" onClick={() => onQuickPrompt(q.prompt)}>
                      {q.label}
                    </Button>
                  ))}
                </div>
              </EmptyContent>
            )}
          </Empty>
        </MessageScrollerItem>
      )}
      {turns.flatMap((turn, index) => [
        ...turnBlocks(turn, ctx, index === 0 ? routine : undefined).map((block) => (
          <MessageScrollerItem key={block.key} messageId={block.key} scrollAnchor={block.anchor} className={cn(index <= lastCopied && 'opacity-60')}>
            {block.node}
          </MessageScrollerItem>
        )),
        ...(branch && index === lastCopied
          ? [
              <MessageScrollerItem key="branch-marker">
                <BranchMarker branch={branch} onShowChat={onShowChat} />
              </MessageScrollerItem>
            ]
          : [])
      ])}
      {workingLine && (
        <MessageScrollerItem className={cn(!working && 'hidden')}>
          {working && <WorkingIndicator since={turns.at(-1)?.start} className="animate-in duration-300 fade-in" />}
        </MessageScrollerItem>
      )}
    </TranscriptPlaceContext>
  )
})

/**
 * True while `on`, and for one commit after it goes off. A turn ending makes its last note an answer block (+1) as the
 * working line goes (-1): in one commit the scroller reads the equal count as a replaced message and jumps to an old
 * one. Kept one commit (hidden), the line goes in a commit of its own, before any next task (a message sent then must
 * be the last child, or the scroller misses it and never puts it at the top).
 */
function useLingering(on: boolean): boolean {
  const [was, setWas] = useState(on)
  const [lingering, setLingering] = useState(false)
  if (was !== on) {
    setWas(on)
    setLingering(!on)
  }
  useLayoutEffect(() => {
    // After the scroller's MutationObserver callback (queued at this commit's first DOM change).
    if (lingering) queueMicrotask(() => flushSync(() => setLingering(false)))
  }, [lingering])
  return on || lingering
}

/** "Branched from ‹chat›" between the copied turns and the chat's own; the name shows that chat. */
function BranchMarker({ branch, onShowChat }: { branch: ChatBranch; onShowChat: (chatId: ChatId) => void }) {
  return (
    <div className="flex items-center justify-center gap-2 py-1 text-xs text-muted-foreground">
      <span className="h-px w-7 bg-border" />
      <span>
        Branched from{' '}
        <button
          type="button"
          className="rounded-sm text-foreground underline decoration-border underline-offset-3 hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
          onClick={() => onShowChat(branch.from)}
        >
          {branch.fromName}
        </button>
      </span>
      <span className="h-px w-7 bg-border" />
    </div>
  )
}

/** The rendered answer of a turn (its blocks carry `data-answer`), for a rich editor to paste formatted. */
function answerHtml(key: string): string | undefined {
  const blocks = [...document.querySelectorAll<HTMLElement>(`[data-answer="${CSS.escape(key)}"]`)]
  return blocks.length ? blocks.map((b) => b.innerHTML).join('') : undefined
}

function renderItem(
  sessionId: string,
  item: TranscriptItem,
  onOpenArtifact: (artifactId: string) => void
) {
  switch (item.kind) {
    case 'user':
      return (
        <UserMessage
          itemId={item.id}
          sessionId={sessionId}
          text={item.text}
          parts={item.parts}
          artifacts={item.artifacts}
          via={item.from?.app}
          onOpenArtifact={onOpenArtifact}
        />
      )
    case 'assistant':
      return <AssistantMessage itemId={item.id} text={item.text} />
    case 'notice':
      return <Notice level={item.level} text={item.text} note={item.note} />
    // Tool calls are rows of a turn's timeline (`TurnTimeline`); a turn's end is never shown.
    case 'tool':
    case 'turn-end':
      return null
  }
}

/**
 * The blocks a turn shows, each its own scroller item: the user's message (or the variables they entered), what Renshi
 * prepared for it (a session's first one: its branch, its setup script and that script's failure), what the agent said before its first call,
 * then the work (one folded line, live with the latest note and current call under it; or the lone row of a one-call
 * turn), the images its MCP tools returned, the turn's errors and the answer. A finished turn ends in its actions' row (Copy · New chat from here, or Retry
 * when it was stopped or failed); the user's message has its own (Copy · Edit). Each also has them on right-click.
 * `routine`: the routine that sent this turn's message.
 */
function turnBlocks(turn: Turn, ctx: BlockContext, routine?: SessionMeta['routine']): Array<{ key: string; anchor?: boolean; node: ReactNode }> {
  const { chatId, sessionId, cwd, onOpenArtifact, onAction, onReport } = ctx
  const answerKey = `${chatId}:${turn.id}`
  const blocks: Array<{ key: string; anchor?: boolean; node: ReactNode }> = []
  const pushError = (item: Turn['errors'][number]) => {
    const copyError: MessageAction[] = [{ kind: 'copy', label: 'Copy error', run: () => copyText(item.note ? `${item.text}\n\n${item.note}` : item.text) }]
    blocks.push({ key: item.id, node: <MessageActionMenu actions={copyError}>{renderItem(sessionId, item, onOpenArtifact)}</MessageActionMenu> })
  }
  const { user, preparation } = turn
  // Its session is still being made: there is no chat to branch from yet.
  const creating = !!preparation[0] && isCopyRow(preparation[0].name) && preparation[0].status === 'running'
  if (user) {
    const actions: MessageAction[] = [
      { kind: 'copy', label: 'Copy', run: () => copyText(userMessageText(user)) },
      ...(creating ? [] : [{ kind: 'edit' as const, label: 'Edit', run: () => onAction({ kind: 'edit', item: user }) }])
    ]
    blocks.push({
      key: user.id,
      anchor: true,
      node: (
        <div className="group/message flex flex-col gap-1">
          {routine && <RoutineRunLine meta={{ routine }} />}
          <MessageActionMenu actions={actions}>{renderItem(sessionId, user, onOpenArtifact)}</MessageActionMenu>
          <MessageActionRow actions={actions} align="end" />
        </div>
      )
    })
  }
  if (turn.opening) blocks.push({ key: turn.opening.id, node: renderItem(sessionId, turn.opening, onOpenArtifact) })
  if (turn.told) blocks.push({ key: turn.told.id, node: renderItem(sessionId, turn.told, onOpenArtifact) })
  if (preparation.length) {
    blocks.push({ key: `${turn.id}:preparation`, node: <TurnTimeline entries={preparation.map((tool) => ({ kind: 'tool', id: tool.id, tool }))} cwd={cwd} sessionId={sessionId} /> })
  }
  if (turn.preparationError) pushError(turn.preparationError)
  for (const item of turn.lead) blocks.push({ key: item.id, node: renderItem(sessionId, item, onOpenArtifact) })
  if (turn.body.length) {
    blocks.push({
      key: `${turn.id}:work`,
      node: turnFolds(turn) ? (
        <TurnFold turn={turn} cwd={cwd} sessionId={sessionId} />
      ) : (
        <TurnTimeline entries={turn.body} cwd={cwd} sessionId={sessionId} />
      )
    })
  }
  // The pages MCP servers shipped, one frame a server, outside the fold (it would load them again at each opening).
  const pages = turnPages(turn).map((group) => ({ key: `${turn.id}:page:${group.server}`, node: <ResultFrames chatId={chatId} sessionId={sessionId} cwd={cwd} group={group} /> }))
  blocks.push(...pages)
  const images = turnImages(turn).length ? { key: `${turn.id}:images`, node: <TurnImages turn={turn} sessionId={sessionId} /> } : undefined
  if (images) blocks.push(images)
  // Kept in the same element live and finished, with the actions or without: in another one they would load again.
  const steady: Array<{ node: ReactNode }> = [...pages, ...(images ? [images] : [])]
  for (const item of turn.errors) if (item !== turn.preparationError) pushError(item)
  const actions = turnActions(turn, answerKey, onAction, onReport)
  const answerActions = actions.filter((a) => a.kind !== 'retry' && a.kind !== 'report')
  for (const item of turn.answer) {
    blocks.push({
      key: item.id,
      node: (
        <MessageActionMenu actions={answerActions}>
          <div data-answer={answerKey}>{renderItem(sessionId, item, onOpenArtifact)}</div>
        </MessageActionMenu>
      )
    })
  }
  const last = blocks.at(-1)
  if (last && !steady.includes(last) && actions.length && last.key !== user?.id) last.node = withActions(last.node, actions)
  for (const block of steady) block.node = withActions(block.node, last === block ? actions : [])
  return blocks
}

const withActions = (node: ReactNode, actions: MessageAction[]) => (
  <div className="group/message flex flex-col gap-1">
    {node}
    {actions.length > 0 && <MessageActionRow actions={actions} />}
  </div>
)

/**
 * A finished turn's actions: Retry when it was stopped or failed (its message again, as a new turn; a normal answer
 * has none: the agent already changed files and pages), and "Report this…" beside it when it failed (Send feedback
 * about its error); else Copy (its answer as Markdown, formatted for a rich editor) and New chat from here. None while
 * it runs.
 */
function turnActions(turn: Turn, answerKey: string, onAction: (action: TranscriptAction) => void, onReport?: (error: string) => void): MessageAction[] {
  if (turn.live) return []
  if (turn.end?.stopped || turn.errors.length) {
    const error = turn.errors.map((e) => e.text).join('\n\n')
    return [
      ...(turn.user ? [{ kind: 'retry' as const, label: 'Retry', run: () => onAction({ kind: 'retry', itemId: turn.user!.id }) }] : []),
      ...(error && onReport ? [{ kind: 'report' as const, label: 'Report this…', run: () => onReport(error) }] : [])
    ]
  }
  const lastItem = turn.end ?? turn.items.at(-1)
  const answer = turn.answer.map((a) => a.text.trim()).filter(Boolean).join('\n\n')
  return [
    ...(answer ? [{ kind: 'copy' as const, label: 'Copy', run: () => copyText(answer, answerHtml(answerKey)) }] : []),
    ...(lastItem ? [{ kind: 'branch' as const, label: 'New chat from here', run: () => onAction({ kind: 'branch', itemId: lastItem.id }) }] : [])
  ]
}
