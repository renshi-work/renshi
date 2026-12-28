import { useState } from 'react'
import { MicIcon, MicOffIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { ariaShortcut, shortcutLabel } from '@/lib/shortcuts'
import { SHORTCUTS } from '../../../shared/core/shortcuts'
import type { DictationController, DictationSnapshot } from './controller'
import { DictationPopover } from './DictationPopover'
import { megabytes } from './popovers'
import { useDictationState } from './use-dictation-state'
import type { ShortcutMode } from './press'

/** What the tooltip adds after the key, by Settings → Voice's shortcut mode (5b). */
const MODE_NOTE: Record<ShortcutMode, string | null> = { auto: 'tap, or hold to talk', tap: null, hold: 'hold to talk' }

/**
 * The mic in the message box's toolbar, right before Stop and Send: a 24 px square that only changes its icon (red
 * tinted while listening, its off icon in red while the system refuses the microphone). What it has to say (first use,
 * downloads, errors) is one popover on it.
 */
export function MicButton({ controller, snapshot, mode }: { controller: DictationController | null; snapshot: DictationSnapshot; mode: ShortcutMode }) {
  const [tip, setTip] = useState(false)
  const { phase, popover, blocked } = snapshot
  const state = useDictationState()
  const listening = phase === 'opening' || phase === 'listening'
  const keys = shortcutLabel(SHORTCUTS.dictate.keys)
  const downloading = phase === 'waiting' && state && state.engine !== 'apple' ? state.models[state.engine] : undefined
  const label = listening ? 'Finish dictation' : blocked ? 'Dictation: microphone blocked' : 'Dictate'
  return (
    <Popover open={!!popover} onOpenChange={(open) => !open && controller?.dismiss()}>
      <Tooltip open={tip && !popover} onOpenChange={setTip}>
        <PopoverAnchor asChild>
          <TooltipTrigger asChild>
            <Button
              variant={listening ? 'destructive' : blocked ? 'ghost-destructive' : 'quiet'}
              size="icon-xs"
              aria-label={label}
              aria-pressed={listening}
              aria-keyshortcuts={ariaShortcut(SHORTCUTS.dictate.keys)}
              disabled={!controller}
              // The caret stays in the box.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => controller?.click()}
            >
              {blocked && !listening ? <MicOffIcon /> : <MicIcon />}
            </Button>
          </TooltipTrigger>
        </PopoverAnchor>
        <TooltipContent side="top">
          {downloading?.state === 'downloading' ? (
            `Downloading the voice model · ${megabytes(downloading.received).replace(' MB', '')} of ${megabytes(downloading.total)}`
          ) : blocked && !listening ? (
            'Microphone blocked'
          ) : (
            <>
              {listening ? 'Finish' : 'Dictate'}
              <Kbd>{keys}</Kbd>
              {!listening && MODE_NOTE[mode] && <span className="text-muted-foreground">{MODE_NOTE[mode]}</span>}
            </>
          )}
        </TooltipContent>
      </Tooltip>
      <PopoverContent side="top" align="end" className="w-80" onOpenAutoFocus={(e) => e.preventDefault()}>
        {popover && controller && <DictationPopover popover={popover} state={state} controller={controller} />}
      </PopoverContent>
    </Popover>
  )
}
