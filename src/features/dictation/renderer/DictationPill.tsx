import { useEffect, useState, useSyncExternalStore } from 'react'
import { CheckIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Spinner } from '@renshi/design/components/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import { LEVEL_BARS, type DictationController, type DictationSnapshot } from './controller'
import { languageName } from './popovers'
import { useDictationState } from './use-dictation-state'

/** Bars under `@sm` (the composer's container): the newest ones. */
const NARROW_BARS = 8

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The live level, the newest at the right: its own subscription (ten changes a second). */
function Level({ controller }: { controller: DictationController }) {
  const levels = useSyncExternalStore(controller.subscribeLevels, controller.getLevels)
  return (
    <span role="img" aria-label="Sound level" className="flex h-4 items-center gap-0.5">
      {levels.map((level, i) => (
        <span
          key={i}
          className={cn('w-0.5 shrink-0 rounded-full bg-foreground', i < LEVEL_BARS - NARROW_BARS && 'hidden @sm/composer:block')}
          // 3 px at rest, 16 at the loudest.
          style={{ height: `${3 + Math.round(level * 13)}px` }}
        />
      ))}
    </span>
  )
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])
  return <span className="px-0.5 text-xs text-foreground tabular-nums">{clock(now - since)}</span>
}

/**
 * The dictation widget: a small pill floating just above the message box, at its right, over the end of the chat
 * (it moves neither): the level, the time, × (cancel, Esc) and ✓ (finish). Transcribing, or macOS fetching its speech
 * pack, a spinner and a few words take the level's place; × stays.
 */
export function DictationPill({ controller, snapshot }: { controller: DictationController | null; snapshot: DictationSnapshot }) {
  const { phase, ready, since } = snapshot
  const state = useDictationState()
  if (!controller || (phase !== 'listening' && phase !== 'transcribing')) return null
  const pack = state?.apple.pack
  const busy =
    phase === 'transcribing'
      ? 'Transcribing…'
      : !ready && pack?.state === 'downloading'
        ? `macOS is getting the ${languageName(pack.locale)} speech pack · ${Math.round(pack.progress <= 1 ? pack.progress * 100 : pack.progress)}%`
        : null
  return (
    <div
      role="status"
      aria-label="Dictation"
      className="absolute right-0 bottom-full z-10 mb-1.5 flex h-8 items-center gap-1.5 rounded-full border bg-popover pr-1 pl-3 text-popover-foreground shadow-md"
      // The caret stays in the box; Esc on the pill's own buttons cancels too.
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') controller.cancel()
      }}
    >
      {busy ? (
        <>
          <Spinner className="size-3.5 text-muted-foreground" />
          <span className="truncate px-0.5 text-xs text-muted-foreground">{busy}</span>
        </>
      ) : (
        <>
          <Level controller={controller} />
          <Elapsed since={since} />
        </>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="quiet" size="icon-xs" aria-label="Cancel dictation" onClick={() => controller.cancel()}>
            <XIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">
          Cancel
          <Kbd>Esc</Kbd>
        </TooltipContent>
      </Tooltip>
      {!busy && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-xs" aria-label="Finish dictation" onClick={() => void controller.finish()}>
              <CheckIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">
            Finish
            <Kbd>{shortcutLabel(SHORTCUTS.dictate.keys)}</Kbd>
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}
