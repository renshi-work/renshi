import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { SquareArrowOutUpRightIcon } from 'lucide-react'
import type { ChatId } from '../../../../shared/core/ids'
import type { OpenedAppCall } from '../../../interactive-results/shared'
import { CallTitle, interactiveResultsClient } from '../../../interactive-results/renderer'
import { previewSource, savedConnectors, type AppSource, type ForPerson } from '../../shared'
import type { FrameToolCall } from '../../shared/frame'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { useSettings } from '@/hooks/use-settings'
import { cn } from '@/lib/utils'
import { AppLogo } from '../AppLogo'
import { AppHost } from '../host/AppHost'
import type { FrameResult } from '../host/frame-host'
import { showAppPage } from '../pages/app-pages'
import { useApp } from '../use-apps'
import { useLiveResult } from './live-results'

/** The tallest an app's page is in the chat: a taller one scrolls inside its frame. */
export const APP_RESULT_MAX_HEIGHT = 640
/** Its place before the page says its height (or before it runs). */
const LOADING_HEIGHT = 160

export interface AppResultProps {
  chatId: ChatId
  sessionId: string
  callId: string
  /** The call as main kept it (`interactiveResults.open`). */
  opened: OpenedAppCall
  /** How the call stands, as its row says. */
  status: 'running' | 'done' | 'error'
  /** The chat's agent is at work (`useChatWorking`). */
  working: boolean
  /** The call's tool ("Draft replies"), after the app's name, when it has no tabs; the page's `setTitle` follows it. */
  title?: string
  /** What was asked, in a few words: shown on hover over the tool's name. */
  asked?: string
  /** The tabs of the turn's calls of the same server, in the tool's place. */
  tabs?: ReactNode
  /** The button the tool's answer carries (`AgentAnswer.open`: "Open in Mail"), at the header's end once the call ended. */
  open?: ForPerson['open']
  /** The words of a page that sends without the user's press (or a preview's) go to the message box. */
  onDraft(text: string): void
  /** The page cannot show (its app was uninstalled, its route is not found): the call shows as its row. */
  onFailed(): void
}

/** The call as the page reads it (`useToolCall`): its data only once it ended. */
export function frameCall(opened: OpenedAppCall, status: AppResultProps['status']): FrameToolCall {
  const failed = opened.failed || status === 'error'
  const ended = opened.ended || failed
  return {
    tool: opened.app.tool,
    input: opened.input,
    ...(ended && opened.data !== undefined && { data: opened.data }),
    status: failed ? 'failed' : ended ? 'done' : 'running'
  }
}

/** Whether an own tool of the app's writes (not `readOnly`), as its Tools tab has it: unknown ones do. */
function writesOf(connectors: ReturnType<typeof savedConnectors>) {
  return (server: string, name: string) => connectors?.[server]?.tools?.find((t) => t.name === name)?.readOnly !== true
}

/**
 * SDK 1.6: the call of an installed app's own tool (`ToolDef.page`) in the chat, drawn by the app's own frame
 * (docs/architecture/mail-next-plan.md, decision 4): Renshi's header and border ("Mail · Draft replies", the input on
 * hover, the tool answer's Open button at its end), then the app's page embedded, as tall as it is up to `APP_RESULT_MAX_HEIGHT`. It runs only near the visible area, a few per chat
 * (`useLiveResult`); else its saved height is kept.
 */
export function AppResult({ chatId, sessionId, callId, opened, status, working, title, asked, tabs, open, onDraft, onFailed }: AppResultProps) {
  const { holder, path } = opened.app
  const settings = useSettings()
  const installation = settings.apps.find((a) => a.id === holder)
  const app = useApp(installation?.app)
  const source: AppSource | undefined = installation ? { kind: 'installation', installationId: installation.id } : previewSource(holder)
  const gone = !source
  const name = installation?.name ?? app?.manifest.name ?? 'App'
  const place = useRef<HTMLDivElement>(null)
  const { live, near, show } = useLiveResult(chatId, callId, place)
  const [pageTitle, setPageTitle] = useState<string>()
  const [height, setHeight] = useState(opened.height)
  const section = useRef<HTMLElement>(null)
  const connectors = installation && savedConnectors(installation)

  const call = frameCall(opened, status)
  const latest = useRef({ onDraft, onFailed })
  useLayoutEffect(() => {
    latest.current = { onDraft, onFailed }
  })
  useEffect(() => {
    if (gone) latest.current.onFailed()
  }, [gone])
  // Memoized by the React Compiler; `AppFrame` reads the latest and sends the call down only when it changed.
  const result: FrameResult = {
    call,
    working,
    send: (text) => interactiveResultsClient.send({ chatId, callId, text }),
    draft: (text) => latest.current.onDraft(text),
    setContext: (text) => interactiveResultsClient.context({ chatId, callId, text }),
    writes: writesOf(connectors),
    onTitle: setPageTitle,
    onHeight: (next) => {
      setHeight(next)
      interactiveResultsClient.height({ chatId, callId, height: next })
    },
    onEscape: () => section.current?.focus()
  }

  const words = [opened.app.title ?? title, pageTitle].filter(Boolean).join(' · ')
  const reserved = Math.min(height ?? LOADING_HEIGHT, APP_RESULT_MAX_HEIGHT)
  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label={`Interactive result from ${name}`}
      className="@container min-w-0 rounded-xl border bg-muted/60 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <header className="flex h-8 min-w-0 items-center gap-1.5 pr-1 pl-3 text-xs text-muted-foreground">
        <AppLogo icon={app?.icon} name={name} size="xs" />
        <span className="max-w-[45%] shrink-0 truncate font-medium text-foreground">{name}</span>
        {tabs ?? <CallTitle title={words} asked={asked} />}
        <span className="flex-1" />
        {!tabs && status === 'running' && <Spinner aria-label="Running" className="size-3 shrink-0" />}
        {/* A preview's pages are its Artifacts tab's: only an installation's open here. */}
        {open && installation && (
          <Button
            variant="quiet"
            size="xs"
            aria-label={open.label}
            className="shrink-0"
            onClick={() => showAppPage(sessionId, { installationId: installation.id, path: open.path })}
          >
            <SquareArrowOutUpRightIcon data-icon="inline-start" />
            <span className={cn(tabs && 'hidden @md:inline')}>{open.label}</span>
          </Button>
        )}
      </header>
      <div className="px-1.5 pb-1.5">
        <div
          ref={place}
          className={cn('relative max-h-160 overflow-y-auto rounded-lg bg-background', !live && 'min-h-(--reserved)')}
          style={{ '--reserved': `${reserved}px` } as CSSProperties}
        >
          {live && source ? (
            <AppHost
              key={callId}
              source={source}
              version={installation?.updatedAt ?? 0}
              path={path}
              sessionId={sessionId}
              inScroller
              result={result}
              onMissing={(missing) => missing && latest.current.onFailed()}
              onLeave={(to) => installation && showAppPage(sessionId, { installationId: installation.id, path: to })}
            />
          ) : (
            near &&
            source && (
              <div className="flex h-(--reserved) items-center justify-center">
                <Button variant="outline" size="sm" onClick={show}>
                  Show
                </Button>
              </div>
            )
          )}
        </div>
      </div>
    </section>
  )
}
