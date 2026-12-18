import { useRef, useState, type KeyboardEvent } from 'react'
import { ArrowUpIcon, ChevronDownIcon, EllipsisIcon, PlusIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Kbd } from '@renshi/design/components/kbd'
import { Spinner } from '@renshi/design/components/spinner'
import { appItemTitle } from '../../../../shared/core/app-items'
import type { ChatId } from '../../../../shared/core/ids'
import { sessionChannel } from '@/commands/session-channel'
import { errorMessage } from '@/lib/errors'
import { isMac } from '@/lib/platform'
import { shortcutLabel } from '@/lib/shortcuts'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { cn } from '@/lib/utils'
import { readOpenSession } from '@/store/sessions/hooks'
import type { FrameAsked, FrameChat } from '../../shared/frame'
import { ChatChoices, DOT } from '../../frame/runtime/AttachToChat'
import { AppLogo } from '../AppLogo'
import { appsClient } from '../client'
import type { FrameAsk } from '../host/frame-host'
import { viewActions } from '../runtime/app-runtime'
import { screenWords } from '../screen/suggestion'
import { askKey, canAsk, defaultTarget, lastTarget, sendAsk, type AskPorts, type AskTarget } from './ask-box'

const NEW_KEYS = shortcutLabel('mod+enter')

/** Renshi's own calls behind the box. */
const ports: AskPorts = {
  ask: (chat, object, prompt) => appsClient.ask(chat as ChatId, object, prompt),
  start: async (objects, options) => (await viewActions()?.start(objects, options)) ?? undefined,
  activeChat: (session) => {
    const open = readOpenSession()
    return open?.meta.id === session ? open.meta.activeChat : undefined
  }
}

/**
 * Ask agent (SDK 1.6 `askAgent`, ⌘J on a page with a screen context), drawn by Renshi over the page's place,
 * bottom-anchored, at most 560 px: what goes with the words as a pill (removable), the words (the page may start them),
 * and where they go (the chat beside the page, else the last one, else New session; the same menu as Attach to chat).
 * Enter sends, ⇧Enter a new line, ⌘Enter to a new session, Esc closes; ⋯ "Write in message box instead". A chat at work
 * queues it. `onDone`: where it went, null when closed.
 */
export function AskAgentBox({
  ask,
  appName,
  icon,
  chats,
  sessionId,
  onDone
}: {
  ask: FrameAsk
  appName: string
  icon?: string
  chats: readonly FrameChat[]
  /** The session whose workspace shows the page, if any. */
  sessionId?: string
  onDone: (asked: FrameAsked | null) => void
}) {
  const [text, setText] = useState(ask.prompt ?? '')
  const pill = ask.object ? { text: appItemTitle(ask.object) } : ask.screen ? screenWords(ask.screen) : null
  const [withItem, setWithItem] = useState(!!pill)
  const [target, setTarget] = useState<AskTarget>(() => defaultTarget(chats, sessionId, lastTarget()))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const chosen = target === 'new' ? undefined : chats.find((c) => c.id === target)
  const ready = canAsk(text, withItem) && !busy

  const send = async (to: AskTarget = target) => {
    if (!canAsk(text, withItem) || busy) return
    setBusy(true)
    setError('')
    try {
      const asked = await sendAsk(ports, ask, to, chats, text, withItem)
      if (asked && to !== 'new') {
        const name = chats.find((c) => c.id === to)?.name ?? 'the chat'
        toast(`Sent to ${name}`, { toasterId: RENSHI_TOASTER, action: { label: 'Open', onClick: () => viewActions()?.openChat(asked.chat as ChatId) } })
      }
      onDone(asked)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  /** The item and the words go into the chosen chat's message box instead, not sent. */
  const writeInstead = async () => {
    setBusy(true)
    try {
      const object = withItem ? await ask.item() : null
      const actions = viewActions()
      if (target === 'new') await actions?.start(object ? [object] : [], { prompt: text.trim() })
      else {
        if (object) await actions?.attach(object, target as ChatId)
        actions?.openChat(target as ChatId)
        const session = chats.find((c) => c.id === target)?.session
        if (session && text.trim()) sessionChannel.post(session, { kind: 'compose', text: text.trim(), append: true })
      }
      onDone(null)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const action = askKey(e.nativeEvent, isMac)
    if (!action) return
    e.preventDefault()
    if (action === 'close') onDone(null)
    else void send(action === 'sendNew' ? 'new' : target)
  }

  return (
    // Over the page's place, dimming it; a press beside the box closes it.
    <div className="absolute inset-0 z-20 flex items-end justify-center bg-foreground/10 p-4" onMouseDown={(e) => e.target === e.currentTarget && onDone(null)}>
      <div role="dialog" aria-label="Ask the agent" className="flex w-full max-w-140 flex-col rounded-2xl border bg-popover text-popover-foreground shadow-lg">
        {pill && withItem && (
          <div className="flex min-w-0 px-3 pt-3">
            <span className="flex h-6 max-w-full min-w-0 items-center gap-1.5 rounded-md border px-1 text-xs font-medium">
              <AppLogo icon={icon} name={appName} size="xs" />
              <span className="min-w-0 truncate">{pill.text}</span>
              {'count' in pill && pill.count && <span className="shrink-0 font-normal text-muted-foreground">{pill.count}</span>}
              {'where' in pill && pill.where && <span className="shrink-0 truncate font-normal text-muted-foreground">{pill.where}</span>}
              <button
                type="button"
                aria-label="Remove"
                onClick={() => {
                  setWithItem(false)
                  field.current?.focus()
                }}
                className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <XIcon className="size-3" />
              </button>
            </span>
          </div>
        )}
        <textarea
          ref={field}
          autoFocus
          rows={2}
          value={text}
          disabled={busy}
          placeholder={`Ask the agent about ${withItem && pill ? 'this' : appName}`}
          aria-label="Ask the agent"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          className="max-h-48 min-h-14 resize-none bg-transparent px-4 pt-2 pb-1 text-sm outline-none placeholder:text-muted-foreground"
        />
        {error && <p className="px-4 pb-1 text-xs text-destructive">{error}</p>}
        <div className="flex min-w-0 items-center gap-2 px-2 pb-2 pl-3">
          <span className="shrink-0 text-xs text-muted-foreground">Send to</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary" size="xs" className="min-w-0" disabled={busy}>
                {chosen ? <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOT[chosen.status])} /> : <PlusIcon />}
                <span className="min-w-0 truncate">{chosen ? chosen.name : 'New session'}</span>
                {chosen && <span className="max-w-24 shrink-0 truncate font-normal text-muted-foreground">{chosen.project}</span>}
                <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-80">
              <ChatChoices chats={chats} newKeys={NEW_KEYS} onAttach={(to) => setTarget(to ?? 'new')} />
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="flex-1" />
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Kbd>↵</Kbd> send <Kbd>Esc</Kbd> close
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-xs" aria-label="More" disabled={busy}>
                <EllipsisIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => void writeInstead()}>Write in message box instead</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="icon-sm" shape="pill" aria-label="Send" disabled={!ready} aria-busy={busy} onClick={() => void send()}>
            {busy ? <Spinner /> : <ArrowUpIcon className="size-4" />}
          </Button>
        </div>
      </div>
    </div>
  )
}
