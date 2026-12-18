import { useState } from 'react'
import { PlusIcon, XIcon } from 'lucide-react'
import { Spinner } from '@renshi/design/components/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { errorMessage } from '@/lib/errors'
import type { AppObject } from '../../shared'
import { AppLogo } from '../AppLogo'
import { resolveScreen, useScreenFor } from '../commands/store'
import { newChipMemory, screenKey, screenWords, suggestion, type ChipMemory } from './suggestion'

/** Each chat's memory of the chip (dismissed, taken), while Renshi runs: a chat shown again remembers. */
const memories = new Map<string, ChipMemory>()
const memoryOf = (chatId: string) => {
  let found = memories.get(chatId)
  if (!found) memories.set(chatId, (found = newChipMemory()))
  return found
}

/**
 * The chat's suggestion of what is on screen (SDK 1.6, decision 8): an app page in a tab of this session's workspace
 * that says what it shows (`useScreenContext`), offered as a dashed chip at the top of the message box, "Mail · 12
 * selected ＋". A click asks the page for the item and attaches it (`onAdd`); it never adds itself. Gone while its item
 * is in the draft, and once dismissed.
 */
export function ScreenContextChip({
  sessionId,
  chatId,
  shown,
  attached,
  onAdd,
  onError
}: {
  sessionId: string
  chatId: string
  /** The chat is the one on screen (not under the browser). */
  shown: boolean
  /** The ids the draft carries now. */
  attached: readonly string[]
  /** Attaches the item to the draft: its attachable's id, undefined when it could not. */
  onAdd: (object: AppObject) => Promise<string | undefined>
  onError: (message: string) => void
}) {
  const screen = useScreenFor(sessionId)
  const memory = memoryOf(chatId)
  const [, rerender] = useState(0)
  const [busy, setBusy] = useState(false)
  const offered = suggestion({ screen, chatShown: shown, memory, attached })
  if (!offered) return null
  const key = screenKey(offered)
  const words = screenWords(offered.context, offered.name)

  const add = async () => {
    if (busy) return
    setBusy(true)
    try {
      const object = await resolveScreen(offered.place)
      if (!object) return onError(`${offered.name} has nothing on screen to add any more.`)
      const id = await onAdd(object)
      if (id) memory.taken.set(key, id)
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  const dismiss = () => {
    memory.dismissed.add(key)
    rerender((n) => n + 1)
  }

  return (
    <div className="flex min-w-0 px-3 pt-2.5">
      <span className="group/chip flex h-6 max-w-full min-w-0 items-center rounded-md border border-dashed border-muted-foreground/50 text-xs text-muted-foreground">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => void add()}
              aria-busy={busy}
              className="flex h-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1 font-medium outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <AppLogo icon={offered.icon} name={offered.name} size="xs" />
              <span className="min-w-0 truncate">{words.text}</span>
              {words.count && <span className="shrink-0 font-normal">{words.count}</span>}
              {busy ? <Spinner className="size-3" /> : <PlusIcon aria-hidden className="size-3 shrink-0" />}
              <span className="sr-only">Add to the message</span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{`On screen in ${offered.name}. Click to add it`}</TooltipContent>
        </Tooltip>
        <button
          type="button"
          aria-label="Not now"
          onClick={dismiss}
          className="mr-0.5 flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm opacity-0 outline-none group-hover/chip:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <XIcon className="size-3" />
        </button>
      </span>
    </div>
  )
}
