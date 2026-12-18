import { memo, useEffect, useEffectEvent, useState, type KeyboardEvent } from 'react'
import { LoaderCircleIcon, WrenchIcon } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import type { ChatId } from '../../../../shared/core/ids'
import type { ResultFailure } from '../../../../features/interactive-results/shared'
import { callRequests, InteractiveResult, ResultLoading, serverName, useCallPage } from '../../../../features/interactive-results/renderer'
import { useOpenChatLink } from '../../../../features/links/renderer'
import { AppResult } from '../../../../features/apps/renderer'
import { putPageDraft } from '@/chat/chats'
import { tabNames, toolLabel, toolSummary, toolTitle } from '@/chat/transcript/tool-labels'
import { callImages, type PageGroup } from '@/chat/transcript/tool-images'
import { ToolCallRow } from '@/chat/transcript/ToolCallRow'
import { ToolThumbnails } from '@/chat/transcript/ToolImages'
import type { ToolItem } from '@/chat/transcript/transcript'
import { cn } from '@/lib/utils'
import { useChatRunning } from '@/store/sessions/hooks'

/** Why a page did not show that a later try may change: the saved images take its place meanwhile, with "Try again". */
const OFFLINE: ReadonlySet<ResultFailure | 'missing'> = new Set(['timeout', 'load', 'crashed', 'offline'])

/** What the saved images' line says of the page they stand for. */
const why = (reason: ResultFailure | 'missing') =>
  reason === 'expired' ? 'the page’s pictures expired, showing the saved ones' : OFFLINE.has(reason) ? 'offline, showing the saved images' : 'its page did not load'

interface FramesProps {
  chatId: ChatId
  sessionId: string
  cwd: string
  group: PageGroup
}

/**
 * The pages one MCP server shipped in a turn: one frame, a tab for each call in its header named by its tool (what it
 * was asked on hover), above the answer and outside the fold (opening it would load them again). The latest call's tab
 * is selected (a search, then the replies drafted from it: the replies) until the user picks one, which then stays; the
 * frame keeps the tallest height it had. A call whose page cannot show takes its place below:
 * its row, or its saved images.
 */
export const ResultFrames = memo(function ResultFrames({ chatId, sessionId, cwd, group }: FramesProps) {
  const [failed, setFailed] = useState<Record<string, ResultFailure | 'missing'>>({})
  const [attempts, setAttempts] = useState<Record<string, number>>({})
  const [picked, setPicked] = useState<string>()
  const [tallest, setTallest] = useState(0)
  const server = serverName(group.server)
  const shown = group.calls.filter((call) => !failed[call.id])
  const selected = shown.find((call) => call.id === picked) ?? shown.at(-1)
  const tabs = selected && shown.length > 1 ? <Tabs calls={shown} selected={selected.id} onSelect={setPicked} /> : undefined
  const fail = (callId: string, reason: ResultFailure | 'missing') => setFailed((all) => ({ ...all, [callId]: reason }))
  const retry = (callId: string) => {
    setFailed(({ [callId]: _gone, ...rest }) => rest)
    setAttempts((all) => ({ ...all, [callId]: (all[callId] ?? 0) + 1 }))
    setPicked(callId)
  }
  return (
    <div data-quote-skip className="flex min-w-0 flex-col gap-3">
      {selected && (
        <CallFrame
          chatId={chatId}
          sessionId={sessionId}
          call={selected}
          server={server}
          tabs={tabs}
          attempt={attempts[selected.id] ?? 0}
          tallest={tallest}
          onHeight={(height) => setTallest((was) => Math.max(was, height))}
          onFailed={(reason) => fail(selected.id, reason)}
        />
      )}
      {group.calls.flatMap((call) => {
        const reason = failed[call.id]
        return reason ? [<FailedCall key={call.id} call={call} reason={reason} sessionId={sessionId} cwd={cwd} onRetry={() => retry(call.id)} />] : []
      })}
    </div>
  )
})

function CallFrame({
  chatId,
  sessionId,
  call,
  server,
  tabs,
  attempt,
  tallest,
  onHeight,
  onFailed
}: {
  chatId: ChatId
  sessionId: string
  call: ToolItem
  server: string
  tabs?: React.ReactNode
  attempt: number
  tallest: number
  onHeight(height: number): void
  onFailed(reason: ResultFailure | 'missing'): void
}) {
  const { page, outcome } = useCallPage(chatId, call.id, { status: call.status, stopped: call.stopped }, attempt)
  const openLink = useOpenChatLink()
  const working = useChatRunning(chatId)
  const requests = callRequests(chatId, call.id)
  // One call: its tool after the server's name, what it was asked on hover. Several: the tabs say it.
  const title = tabs ? undefined : toolTitle(call.name, call.page?.title)
  const asked = tabs ? undefined : toolSummary(call.name, call.input) || undefined
  const failedToOpen = useEffectEvent((reason: ResultFailure | 'missing') => onFailed(reason))
  useEffect(() => {
    if (page.state === 'failed') failedToOpen(page.reason)
  }, [page])
  if (page.state === 'failed') return null
  if (page.state === 'opening') return <ResultLoading server={server} title={title} asked={asked} tabs={tabs} height={tallest} />
  // SDK 1.6: an installed app's own tool that names a page, drawn by the app's own frame.
  if (page.state === 'app')
    return (
      <AppResult
        chatId={chatId}
        sessionId={sessionId}
        callId={call.id}
        opened={page.opened}
        status={call.status === 'running' ? 'running' : call.status === 'error' ? 'error' : 'done'}
        working={working}
        title={title}
        asked={asked}
        tabs={tabs}
        open={call.app?.open}
        onDraft={(text) => putPageDraft(chatId, text, server)}
        onFailed={() => onFailed('missing')}
      />
    )
  const { opened } = page
  return (
    <InteractiveResult
      page={opened.page}
      server={server}
      title={title}
      asked={asked}
      tabs={tabs}
      input={opened.input}
      outcome={outcome}
      tools={opened.tools}
      height={opened.height}
      minHeight={tallest}
      savedImages={callImages(call).some(({ image }) => 'file' in image)}
      onHeight={(height) => {
        onHeight(height)
        requests.onHeight(height)
      }}
      onFailed={(reason) => {
        requests.onFailed(reason)
        onFailed(reason)
      }}
      onOpenLink={openLink}
      onDraft={(text) => putPageDraft(chatId, text, server)}
      onCallTool={requests.onCallTool}
      onReadResource={requests.onReadResource}
    />
  )
}

/**
 * One tab a call, in the frame's header beside the server's or app's name: named by its tool, two of one tool by what
 * the agent asked (`tabNames`), what was asked on hover; a call still running turns its spinner. Arrows move between them.
 */
function Tabs({ calls, selected, onSelect }: { calls: ToolItem[]; selected: string; onSelect(callId: string): void }) {
  const names = tabNames(calls)
  const step = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const to = event.key === 'ArrowRight' ? at + 1 : event.key === 'ArrowLeft' ? at - 1 : undefined
    if (to === undefined || !calls[to]) return
    event.preventDefault()
    onSelect(calls[to].id)
    ;(event.currentTarget.parentElement?.children[to] as HTMLElement | undefined)?.focus()
  }
  return (
    <div role="tablist" aria-label="Results" className="scrollbar-none flex min-w-0 shrink items-center gap-0.5 overflow-x-auto py-1">
      {calls.map((call, i) => {
        const on = call.id === selected
        const asked = toolSummary(call.name, call.input)
        const tab = (
          <button
            key={call.id}
            type="button"
            role="tab"
            aria-selected={on}
            aria-description={asked && asked !== names[i] ? asked : undefined}
            tabIndex={on ? 0 : -1}
            onClick={() => onSelect(call.id)}
            onKeyDown={(event) => step(event, i)}
            className={cn(
              'flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
              on ? 'bg-background text-foreground ring-1 ring-border' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {call.status === 'running' && <LoaderCircleIcon aria-label="Running" className="size-3 animate-spin" />}
            <span className="max-w-60 truncate">{names[i]}</span>
          </button>
        )
        if (!asked || asked === names[i]) return tab
        return (
          <Tooltip key={call.id}>
            <TooltipTrigger asChild>{tab}</TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-96 wrap-break-word">
              {asked}
            </TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}

/**
 * A call whose page did not show, in its frame's place: its saved images with why ("offline", and Try again), else its
 * row, which opens to its input and output.
 */
function FailedCall({ call, reason, sessionId, cwd, onRetry }: { call: ToolItem; reason: ResultFailure | 'missing'; sessionId: string; cwd: string; onRetry(): void }) {
  const images = callImages(call)
  const offline = OFFLINE.has(reason)
  if (!images.some(({ image }) => 'file' in image)) return <ToolCallRow tool={call} cwd={cwd} sessionId={sessionId} note="its page did not load" />
  const label = toolLabel(call.name)
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <WrenchIcon className="size-3.5 shrink-0" />
        <span className="min-w-0 truncate font-medium">{label}</span>
        <span className="shrink-0">· {images.length === 1 ? '1 image' : `${images.length} images`}</span>
        <span className="min-w-0 truncate">· {why(reason)}</span>
        {offline && (
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 cursor-pointer rounded-sm px-0.5 font-medium text-foreground outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            Try again
          </button>
        )}
      </div>
      <ToolThumbnails title={label} images={images} sessionId={sessionId} />
    </div>
  )
}
