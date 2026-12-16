import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { LIMITS, type ResultFailure, type ResultOutcome, type ResultPage, type ResultTool } from '../shared'
import { interactiveResultsClient } from './client'
import { frameHeight, LOADING_HEIGHT } from './frame-height'
import { PageFrame } from './page-frame'
import type { ResultActions } from './requests'
import { ResultHeader } from './ResultHeader'

export interface InteractiveResultProps extends ResultActions {
  /** The page as main registered it (`ResultPages.register`). Another address is another page: the frame starts again. */
  page: ResultPage
  /** The server's name, as the user knows it. */
  server: string
  /** What was asked of it, in a few words ("scheduled tasks"). */
  asked?: string
  /** The tool call's arguments, whole. Read when the page is ready, sent once. */
  input: Record<string, unknown>
  /** How the call ended; left out while it runs. Sent once. */
  outcome?: ResultOutcome
  /** The server's tools: the page may call those its server lets pages call, through `onCallTool`. */
  tools?: readonly ResultTool[]
  /** The height it had last time (`onHeight`), so a reopened chat does not jump. */
  height?: number
  /** The page's height in the frame, each time it changes: to keep with the result. */
  onHeight?(height: number): void
  /** The page is not shown: said once, and the component draws nothing from then on. Its tool row takes its place. */
  onFailed(reason: ResultFailure): void
}

const NO_TOOLS: readonly ResultTool[] = []

/** A page shipped by an MCP server for a tool's result, in a frame of its own under a header Renshi draws. */
export function InteractiveResult(props: InteractiveResultProps) {
  return <Result key={props.page.url} {...props} />
}

function Result({ page, server, asked, input, outcome, tools = NO_TOOLS, height: lastHeight, onHeight, onFailed, ...actions }: InteractiveResultProps) {
  const section = useRef<HTMLElement>(null)
  const place = useRef<HTMLDivElement>(null)
  const frame = useRef<PageFrame>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [height, setHeight] = useState<number>()
  // The page said it has no height: it is empty so far, unlike one that says nothing of its size.
  const [empty, setEmpty] = useState(false)

  // What the page may ask is answered by the chat as it is at that moment.
  const latest = useRef({ actions, tools })
  useLayoutEffect(() => {
    latest.current = { actions, tools }
  })
  const failed = useEffectEvent((reason: ResultFailure) => {
    setState('failed')
    onFailed(reason)
  })
  const resized = useEffectEvent((asked: number) => {
    const next = frameHeight(asked)
    setEmpty(next === undefined)
    if (next === undefined || next === height) return
    setHeight(next)
    onHeight?.(next)
  })
  const start = useEffectEvent((into: HTMLElement) => {
    const made = new PageFrame({
      page,
      title: `Interactive result from ${server}`,
      input,
      actions: () => latest.current.actions,
      tools: () => latest.current.tools,
      onReady: () => setState('ready'),
      onHeight: (asked) => resized(asked),
      onFailed: (reason) => failed(reason),
      onEscape: () => section.current?.focus()
    })
    into.append(made.element)
    made.start().catch(() => made.fail('load'))
    return made
  })

  // A layout effect: its cleanup runs while the frame is still in the document, so the page can be told it is closing.
  useLayoutEffect(() => {
    const made = start(place.current!)
    frame.current = made
    const heard = interactiveResultsClient.on('input', ({ input }) => made.heard(input))
    const lost = interactiveResultsClient.on('failed', ({ url, reason }) => url === page.url && made.fail(reason))
    const theme = new MutationObserver(() => made.refresh())
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    const width = new ResizeObserver(() => made.refresh())
    width.observe(place.current!)
    return () => {
      heard()
      lost()
      theme.disconnect()
      width.disconnect()
      made.close()
    }
  }, [page.url])

  useEffect(() => {
    if (outcome) frame.current?.end(outcome)
  }, [outcome])

  useEffect(() => {
    if (state !== 'loading') return
    const timer = setTimeout(() => frame.current?.fail('timeout'), LIMITS.readyMs)
    return () => clearTimeout(timer)
  }, [state])

  // With its result, a page that gives no height is shown at the one it was loading at; one that says it is empty is not.
  const shown = state === 'ready' && height !== undefined
  const waiting = state === 'ready' && height === undefined && !!outcome
  const loadingHeight = (lastHeight && frameHeight(lastHeight)) || LOADING_HEIGHT
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => (empty ? frame.current?.fail('empty') : setHeight(loadingHeight)), empty ? LIMITS.emptyMs : LIMITS.unsizedMs)
    return () => clearTimeout(timer)
  }, [waiting, empty, loadingHeight])

  if (state === 'failed') return null
  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label={`Interactive result from ${server}`}
      aria-busy={!shown}
      className="min-w-0 rounded-xl border bg-muted/60 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <ResultHeader server={server} asked={asked} sites={page.sites} />
      <div className="px-1.5 pb-1.5">
        <div className="relative overflow-hidden rounded-lg bg-background" style={{ height: height ?? loadingHeight }}>
          {/* Unseen and out of reach until it has something to show: the page paints its own ground, white in a dark window. */}
          <div ref={place} inert={!shown} className={cn('size-full', !shown && 'opacity-0')} />
          {!shown && <div role="status" aria-label="Loading" className="absolute inset-0 animate-pulse bg-muted" />}
        </div>
      </div>
    </section>
  )
}
