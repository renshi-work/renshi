import { useState, type KeyboardEvent, type MouseEvent } from 'react'
import { ArrowUpIcon, CheckIcon, ChevronDownIcon, RotateCcwIcon, SparklesIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Toggle } from '@renshi/design/components/toggle'
import { Kbd } from '@renshi/design/components/kbd'
import { Spinner } from '@renshi/design/components/spinner'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { ariaShortcut, shortcutLabel } from '@/lib/shortcuts'
import { PRESET_INSTRUCTIONS, type AskController, type AskPhase, type AskPreset } from './ask-controller'

/** A press in the bar leaves the selection, and the focus, where they are. */
const keep = (e: MouseEvent) => e.preventDefault()

/** The languages Translate offers. */
const LANGUAGES = ['English', 'French', 'Spanish', 'German', 'Italian', 'Portuguese', 'Dutch', 'Japanese', 'Chinese']

const DEFAULT_PRESETS: AskPreset[] = ['shorter', 'clearer', 'friendlier', 'fix', 'translate']

const Sparkles = () => <SparklesIcon aria-hidden className="size-3.5 shrink-0 text-agent-text" />

/** Ask agent ✦, the last button of the bar over selected text (`NoteBubbleMenu`'s `after`). */
export function AskAgentButton({ ask, pressed }: { ask: AskController; pressed: boolean }) {
  return (
    <Toggle size="sm" pressed={pressed} onMouseDown={keep} onPressedChange={(on) => (on ? ask.open() : ask.close())}>
      Ask agent
      <Sparkles />
    </Toggle>
  )
}

/** The field the user writes the instruction in: ↵ asks, Esc closes. */
function InstructionField({
  ask,
  typed,
  setTyped,
  placeholder,
  onSubmit
}: {
  ask: AskController
  typed: string
  setTyped: (typed: string) => void
  placeholder: string
  onSubmit: (instruction: string) => void
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (typed.trim()) onSubmit(typed)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      ask.close()
    }
  }
  return (
    <input
      autoFocus
      value={typed}
      onChange={(e) => setTyped(e.target.value)}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      aria-label={placeholder}
      spellCheck
      className="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
    />
  )
}

/** Writing…, with Stop. */
function Writing({ ask, label }: { ask: AskController; label: string }) {
  return (
    <div className="flex items-center gap-2 py-0.5 pl-1.5 text-sm">
      <Spinner className="size-3.5 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-muted-foreground">Writing… {label}</span>
      <Button variant="ghost" size="xs" onMouseDown={keep} onClick={() => ask.stop()}>
        Stop
      </Button>
    </div>
  )
}

/** What went wrong, with Retry. */
function Failed({ ask, phase }: { ask: AskController; phase: Extract<AskPhase, { kind: 'failed' }> }) {
  return (
    <div className="flex items-center gap-2 py-0.5 pl-1.5 text-sm">
      <span role="alert" className="min-w-0 flex-1 text-destructive">
        {phase.message}
      </span>
      <Button variant="outline" size="xs" onMouseDown={keep} onClick={() => void ask.submit(phase.instruction, phase.preset, phase.label)}>
        Retry
      </Button>
      <Button variant="ghost" size="xs" onMouseDown={keep} onClick={() => ask.close()}>
        Close
      </Button>
    </div>
  )
}

/**
 * Under the bar over selected text, once Ask agent is pressed: the presets (Shorter, Clearer, Friendlier, Fix,
 * Translate ▸) and a field for the user's own words; then Writing… with Stop, or what failed.
 */
export function NoteAskPanel({ ask, phase, presets = DEFAULT_PRESETS }: { ask: AskController; phase: AskPhase; presets?: AskPreset[] }) {
  const [typed, setTyped] = useState(phase.kind === 'open' ? phase.instruction : '')
  if (phase.kind === 'writing') return <Writing ask={ask} label={phase.label} />
  if (phase.kind === 'failed') return <Failed ask={ask} phase={phase} />
  if (phase.kind !== 'open') return null
  return (
    <div className="flex w-88 max-w-full flex-col gap-2 border-t p-1.5 pt-2">
      <div className="flex flex-wrap gap-1">
        {presets.map((preset) =>
          preset === 'translate' ? (
            <DropdownMenu key={preset}>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="xs">
                  Translate
                  <ChevronDownIcon data-icon="inline-end" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-40">
                {LANGUAGES.map((language) => (
                  <DropdownMenuItem key={language} onSelect={() => void ask.submit(`Translate it into ${language}.`, 'translate', `Translate into ${language}`)}>
                    {language}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button key={preset} variant="outline" size="xs" onMouseDown={keep} onClick={() => void ask.submit(PRESET_INSTRUCTIONS[preset].instruction, preset, PRESET_INSTRUCTIONS[preset].label)}>
              {PRESET_INSTRUCTIONS[preset].label}
            </Button>
          )
        )}
      </div>
      <div className="flex items-center gap-2 rounded-md border px-2 focus-within:ring-2 focus-within:ring-ring/50">
        <InstructionField ask={ask} typed={typed} setTyped={setTyped} placeholder="Or tell the agent what to change" onSubmit={(words) => void ask.submit(words)} />
        <Kbd>{shortcutLabel('enter')}</Kbd>
      </div>
      <span className="px-0.5 text-xs text-muted-foreground">The rewrite keeps bold, links and lists.</span>
    </div>
  )
}

/** ⌘J at the caret: "Tell the agent what to write", a line in the bar's place; Writing… while it comes. */
export function NoteAskLine({ ask, phase }: { ask: AskController; phase: AskPhase }) {
  const [typed, setTyped] = useState(phase.kind === 'line' ? phase.instruction : '')
  if (phase.kind === 'writing') return <Writing ask={ask} label="" />
  if (phase.kind === 'failed') return <Failed ask={ask} phase={phase} />
  if (phase.kind !== 'line') return null
  return (
    <div className="flex w-104 max-w-full flex-col gap-1.5">
      <div className="flex items-center gap-2 pl-1.5">
        <Sparkles />
        <InstructionField ask={ask} typed={typed} setTyped={setTyped} placeholder="Tell the agent what to write" onSubmit={(words) => void ask.submit(words)} />
        <Button size="icon-xs" aria-label="Write" disabled={!typed.trim()} onMouseDown={keep} onClick={() => void ask.submit(typed)}>
          <ArrowUpIcon />
        </Button>
      </div>
      <div className="flex items-center gap-2 px-1.5 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1 truncate">The agent writes it here. Nothing is sent.</span>
        <Kbd>{shortcutLabel('enter')}</Kbd> write
        <Kbd>{shortcutLabel('esc')}</Kbd> close
      </div>
    </div>
  )
}

/** The proposal's bar, in the bar's place: what was asked, the words before → after, Accept / Retry / Discard, who wrote it. */
export function NoteProposalBar({ ask, phase }: { ask: AskController; phase: Extract<AskPhase, { kind: 'proposed' }> }) {
  return (
    <div className="flex items-center gap-1.5 pl-1.5">
      <Sparkles />
      <span className="max-w-40 truncate text-sm font-medium">{phase.label}</span>
      {phase.words && (
        <span className="text-xs whitespace-nowrap text-muted-foreground">
          {phase.words[0]} words → {phase.words[1]}
        </span>
      )}
      {phase.agent && <span className="truncate text-xs text-muted-foreground">via {phase.agent}</span>}
      <span className="flex-1" />
      <Button size="sm" aria-keyshortcuts={ariaShortcut('mod+enter')} onMouseDown={keep} onClick={() => ask.answer('accepted')}>
        <CheckIcon data-icon="inline-start" />
        Accept
        <ButtonShortcut keys="mod+enter" />
      </Button>
      <Button variant="outline" size="sm" onMouseDown={keep} onClick={() => ask.answer('retry')}>
        <RotateCcwIcon data-icon="inline-start" />
        Retry
      </Button>
      <Button variant="ghost" size="sm" aria-keyshortcuts="Escape" onMouseDown={keep} onClick={() => ask.answer('discarded')}>
        Discard
        <ButtonShortcut keys="esc" />
      </Button>
    </div>
  )
}

