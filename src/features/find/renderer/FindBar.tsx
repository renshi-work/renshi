import { useEffect, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaseSensitiveIcon,
  CaseUpperIcon,
  ChevronRightIcon,
  RegexIcon,
  ReplaceAllIcon,
  ReplaceIcon,
  TextSelectIcon,
  WholeWordIcon,
  XIcon
} from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { Kbd } from '@renshi/design/components/kbd'
import { Toggle } from '@renshi/design/components/toggle'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { isMac } from '@/lib/platform'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

export type FindField = 'find' | 'replace'
type Option = 'matchCase' | 'wholeWord' | 'regex'

/** A find option's key: ⌥⌘letter on macOS, Alt+letter elsewhere. */
const optionKey = (letter: string) => shortcutLabel(isMac ? `mod+alt+${letter}` : `alt+${letter}`)


/** Buttons keep the caret in the field they serve. */
const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

/**
 * The find controls: a small widget floating in the top right corner of a document (its parent is `relative`), or
 * `docked` as a row under the browser's toolbar, where nothing can float over the page. An optional replace chevron,
 * the field with its options inside its right end, a fixed-width count ("3 of 12", "No results") so nothing moves when
 * it changes, previous, next, Find in selection, close; the replace row under it. In a pane under 30rem the widget
 * spans it and the field gives up width, down to 6rem; then the count goes (still announced). Longer messages hang in
 * a callout under the widget. Presentational: the browser passes only what its find has (no options, no replace);
 * use-find.tsx drives the document one.
 */
export function FindBar({
  label,
  query,
  onQueryChange,
  count,
  canStep,
  invalid = false,
  message,
  onStep,
  onClose,
  findRef,
  replaceRef,
  toggles,
  inSelection,
  replace,
  onHistory,
  onUndo,
  focusRequest,
  widgetRef,
  calloutRef,
  docked = false
}: {
  label: string
  query: string
  onQueryChange: (query: string) => void
  /** "3 of 12", "No results", or "" before a search. */
  count: string
  /** There are matches to move between. */
  canStep: boolean
  /** The pattern does not compile: a red field. */
  invalid?: boolean
  /** A callout under the widget: the regex error, "Replaced 12". */
  message?: { text: string; tone: 'error' | 'info' } | null
  onStep: (offset: 1 | -1) => void
  onClose: () => void
  findRef: RefObject<HTMLInputElement | null>
  /** The replace field, when there is a replace row. */
  replaceRef?: RefObject<HTMLInputElement | null>
  toggles?: { matchCase: boolean; wholeWord: boolean; regex: boolean; onToggle: (option: Option | 'preserveCase') => void }
  inSelection?: { on: boolean; onToggle: () => void }
  replace?: {
    /** Read-only for now (the agent writes, a version is shown): the row stays, greyed. */
    disabled: boolean
    unfolded: boolean
    onUnfold: (unfolded: boolean) => void
    value: string
    onChange: (value: string) => void
    preserveCase: boolean
    onReplace: () => void
    onReplaceAll: () => void
  }
  /** ↑ / ↓ in a field: an earlier / later entry. */
  onHistory?: (field: FindField, direction: -1 | 1) => void
  /** ⌘Z / ⇧⌘Z in a field; true when the document took it (right after a replacement). */
  onUndo?: (field: FindField, action: 'undo' | 'redo') => boolean
  /** A field to take the caret (⌘F, ⌥⌘F); `claim` is true only the first time a row sees it. */
  focusRequest?: { field: FindField; claim: () => boolean }
  /** The floating surface, for the room the document leaves it (use-find-room.ts). */
  widgetRef?: RefObject<HTMLDivElement | null>
  /** The callout under it, for what must stay clear of both. */
  calloutRef?: RefObject<HTMLDivElement | null>
  /** A row of the browser's bars, its tooltips opening upward: the page's native view hides anything drawn over it. */
  docked?: boolean
}) {
  /** Every control has a tooltip naming it and its key, as in VS Code: an accepted exception to the app's no-tooltip rule. */
  const tip = (text: string, keys: string | undefined, control: ReactNode) => (
    <Tooltip>
      <TooltipTrigger asChild>{control}</TooltipTrigger>
      <TooltipContent side={docked ? 'top' : 'bottom'}>
        {text}
        {keys && <Kbd>{keys}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )

  // Rendered with the request, so the replace field it may name is there.
  const unfoldedNow = !!replace?.unfolded
  useEffect(() => {
    if (!focusRequest?.claim()) return
    const input = focusRequest.field === 'replace' && unfoldedNow ? replaceRef?.current : findRef.current
    input?.focus()
    input?.select()
  }, [focusRequest, unfoldedNow, findRef, replaceRef])

  const unfolded = !!replace?.unfolded
  const canReplace = !!replace && unfolded && !replace.disabled

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const field: FindField | null = e.target === findRef.current ? 'find' : replaceRef && e.target === replaceRef.current ? 'replace' : null
    const mod = isMac ? e.metaKey : e.ctrlKey
    // The options: the physical key, since ⌥ changes the character on macOS (⌥C is "ç").
    if (e.altKey && !e.shiftKey && (isMac ? e.metaKey && !e.ctrlKey : !e.ctrlKey && !e.metaKey)) {
      const action: Record<string, (() => void) | undefined> = {
        KeyC: toggles && (() => toggles.onToggle('matchCase')),
        KeyW: toggles && (() => toggles.onToggle('wholeWord')),
        KeyR: toggles && (() => toggles.onToggle('regex')),
        KeyP: replace && toggles && (() => toggles.onToggle('preserveCase')),
        KeyL: inSelection?.onToggle
      }
      const run = action[e.code]
      if (run) {
        e.preventDefault()
        run()
        return
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key === 'Enter') {
      const all = (isMac ? e.metaKey && e.altKey : e.ctrlKey && e.altKey) || (field === 'replace' && mod)
      if (all) {
        e.preventDefault()
        if (canReplace) replace.onReplaceAll()
      } else if (field === 'replace') {
        e.preventDefault()
        if (canReplace && !e.shiftKey) replace.onReplace()
      } else if (field === 'find') {
        e.preventDefault()
        if (canStep) onStep(e.shiftKey ? -1 : 1)
      }
      return
    }
    if (mod && e.shiftKey && e.code === 'Digit1') {
      e.preventDefault()
      if (canReplace) replace.onReplace()
      return
    }
    if (!field) return
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey && !mod && !e.shiftKey && onHistory) {
      e.preventDefault()
      onHistory(field, e.key === 'ArrowUp' ? -1 : 1)
      return
    }
    // Tab goes between the two fields.
    if (e.key === 'Tab' && unfolded && replace && !replace.disabled) {
      if (field === 'find' && !e.shiftKey) {
        e.preventDefault()
        replaceRef?.current?.focus()
      } else if (field === 'replace' && e.shiftKey) {
        e.preventDefault()
        findRef.current?.focus()
      }
      return
    }
    if (mod && !e.altKey && onUndo) {
      const action = e.code === 'KeyZ' ? (e.shiftKey ? 'redo' : 'undo') : !isMac && e.code === 'KeyY' && !e.shiftKey ? 'redo' : null
      if (action && onUndo(field, action)) e.preventDefault()
    }
  }

  const option = (name: Option | 'preserveCase', pressed: boolean, text: string, letter: string, icon: ReactNode, disabled = false) => (
    tip(
      text,
      optionKey(letter),
      <Toggle
        variant="find"
        size="xs"
        aria-label={text}
        pressed={pressed}
        disabled={disabled}
        onMouseDown={keepFocus}
        onPressedChange={() => toggles?.onToggle(name)}
      >
        {icon}
      </Toggle>
    )
  )
  const iconButton = (text: string, keys: string | undefined, icon: ReactNode, onClick: () => void, disabled = false) => (
    tip(
      text,
      keys,
      <Button variant="ghost" size="icon-xs" aria-label={text} disabled={disabled} onMouseDown={keepFocus} onClick={onClick}>
        {icon}
      </Button>
    )
  )

  const controls = (
    <div
      className={cn(
        'grid items-center gap-1',
        replace ? 'grid-cols-[1.5rem_minmax(0,14rem)_auto]' : 'grid-cols-[minmax(0,14rem)_auto]',
        docked ? 'justify-end' : replace ? '@max-[30rem]:grid-cols-[1.5rem_minmax(0,1fr)_auto]' : '@max-[30rem]:grid-cols-[minmax(0,1fr)_auto]'
      )}
    >
      {replace && (
        tip(
          'Toggle Replace',
          shortcutLabel(isMac ? 'mod+alt+f' : 'mod+h'),
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Toggle Replace"
            aria-expanded={unfolded}
            onMouseDown={keepFocus}
            onClick={() => replace.onUnfold(!unfolded)}
          >
            <ChevronRightIcon className={cn('transition-transform motion-reduce:transition-none', unfolded && 'rotate-90')} />
          </Button>
        )
      )}
      <InputGroup className="h-7 bg-background">
        <InputGroupInput
          ref={findRef}
          value={query}
          placeholder="Find"
          aria-label="Find"
          aria-invalid={invalid || undefined}
          aria-describedby={message?.tone === 'error' ? 'find-message' : undefined}
          spellCheck={false}
          autoComplete="off"
          className="text-xs md:text-xs"
          onChange={(e) => onQueryChange(e.target.value)}
        />
        {toggles && (
          <InputGroupAddon align="inline-end" className="gap-px pr-0.5">
            {option('matchCase', toggles.matchCase, 'Match Case', 'c', <CaseSensitiveIcon />)}
            {option('wholeWord', toggles.wholeWord, 'Match Whole Word', 'w', <WholeWordIcon />)}
            {option('regex', toggles.regex, 'Use Regular Expression', 'r', <RegexIcon />)}
          </InputGroupAddon>
        )}
      </InputGroup>
      <div className="flex items-center gap-0.5">
        {/* A fixed width, so nothing moves when the count changes; longer messages go to the callout. */}
        <output
          aria-live="polite"
          className={cn(
            'w-21 shrink-0 truncate px-1 text-xs text-muted-foreground tabular-nums',
            // The pane's width under which the field would be narrower than 6rem beside the count.
            !docked && (replace ? '@max-[21.375rem]:sr-only' : '@max-[19.625rem]:sr-only')
          )}
        >
          {count}
        </output>
        {iconButton('Previous Match', shortcutLabel('shift+enter'), <ArrowUpIcon />, () => onStep(-1), !canStep)}
        {iconButton('Next Match', shortcutLabel('enter'), <ArrowDownIcon />, () => onStep(1), !canStep)}
        {inSelection && (
          tip(
            'Find in Selection',
            optionKey('l'),
            <Toggle variant="find" size="icon-xs" aria-label="Find in Selection" pressed={inSelection.on} onMouseDown={keepFocus} onPressedChange={inSelection.onToggle}>
              <TextSelectIcon />
            </Toggle>
          )
        )}
        {iconButton('Close', shortcutLabel('esc'), <XIcon />, onClose)}
      </div>
      {replace && unfolded && (
        <>
          <span aria-hidden />
          <InputGroup className="h-7 bg-background">
            <InputGroupInput
              ref={replaceRef}
              value={replace.value}
              placeholder="Replace"
              aria-label="Replace"
              disabled={replace.disabled}
              spellCheck={false}
              autoComplete="off"
              className="text-xs md:text-xs"
              onChange={(e) => replace.onChange(e.target.value)}
            />
            <InputGroupAddon align="inline-end" className="pr-0.5">
              {option('preserveCase', replace.preserveCase, 'Preserve Case', 'p', <CaseUpperIcon />, replace.disabled)}
            </InputGroupAddon>
          </InputGroup>
          <div className="flex items-center gap-0.5">
            {iconButton('Replace', shortcutLabel(isMac ? 'mod+shift+1' : 'ctrl+shift+1'), <ReplaceIcon />, replace.onReplace, !canReplace || !canStep)}
            {iconButton('Replace All', shortcutLabel(isMac ? 'mod+enter' : 'ctrl+alt+enter'), <ReplaceAllIcon />, replace.onReplaceAll, !canReplace || !canStep)}
          </div>
        </>
      )}
    </div>
  )

  if (docked) {
    return (
      <div data-find-bar role="search" aria-label={label} className="shrink-0 border-b py-1 pr-1.5 pl-2" onKeyDown={onKeyDown}>
        {controls}
      </div>
    )
  }
  return (
    // As wide as the pane, for the widget to follow its width; the document under it keeps the pointer.
    <div className="@container pointer-events-none absolute inset-x-0 top-0 z-20">
      <div
        ref={widgetRef}
        data-find-bar
        role="search"
        aria-label={label}
        className="pointer-events-auto relative mt-2 mr-4 ml-auto w-fit animate-in rounded-lg border bg-popover p-1 text-popover-foreground shadow-md duration-100 fade-in-0 slide-in-from-top-1 motion-reduce:animate-none @max-[30rem]:mx-2 @max-[30rem]:w-auto"
        onKeyDown={onKeyDown}
      >
        {controls}
        {/* Out of the flow, over the page: it moves nothing. */}
        <div
          ref={calloutRef}
          id="find-message"
          role="status"
          aria-live="polite"
          hidden={!message}
          className={cn(
            'absolute -inset-x-px top-full mt-1 rounded-md border bg-popover px-2 py-1 text-xs wrap-break-word shadow-md',
            message?.tone === 'error' && 'border-destructive'
          )}
        >
          {message?.text}
        </div>
      </div>
    </div>
  )
}
