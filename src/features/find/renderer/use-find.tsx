import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FindBar, type FindField } from './FindBar'
import { FindMarks } from './FindMarks'
import { useFindBottom, useFindRoom } from './use-find-room'
import {
  countLabel,
  findMemory,
  findPattern,
  historyEntry,
  regexError,
  registerFindHost,
  rememberFind,
  replacementFor,
  seedQuery,
  setFindMemory,
  claimFocusRequest,
  useFindMemory,
  type FindCommand,
  type FindForward,
  type FindOptions,
  type FindResult,
  type FindTarget
} from './find'

/** A regular expression waits this long after typing: a pattern can backtrack for a long time. */
const REGEX_DELAY_MS = 150

/**
 * The find widget of a document on screen (an artifact's page or file, Notes), floating in its top right corner
 * as VS Code's. Takes the menu's find commands while mounted (find.ts), searches `target`, and returns
 * the widget and the scrollbar's marks for the view to place, both inside a `relative` wrapper of the scroller: `bar`
 * before the scroller (reading and Tab order), `marks` after it. While it is open the scroller gets a blank band at
 * its top (use-find-room.ts). `bottom`: where the widget and its callout end, in px from the
 * pane's top, 0 while closed. `replace`: whether the document can be edited now ('disabled' keeps the replace row
 * in place, greyed); absent, no replace at all.
 */
export function useFind({
  target,
  scroller,
  replace
}: {
  target: FindTarget | null
  scroller: HTMLElement | null
  replace?: 'enabled' | 'disabled'
}): { bar: ReactNode; marks: ReactNode; bottom: number } {
  const memory = useFindMemory()
  const { open, query, options } = memory
  const [result, setResult] = useState<FindResult | null>(null)
  // Find in selection is on for this document while the row is open.
  const [rangeOn, setRangeOn] = useState<FindTarget | null>(null)
  const inSelection = open && !!target && rangeOn === target
  /** "Replaced 12", until the next key pressed (in the widget or the document), find command or Find closes. */
  const [message, setMessage] = useState<string | null>(null)
  const findRef = useRef<HTMLInputElement>(null)
  const replaceRef = useRef<HTMLInputElement>(null)
  const widgetRef = useRef<HTMLDivElement>(null)
  const calloutRef = useRef<HTMLDivElement>(null)
  /** Per field: the last action was a replacement (or its undo / redo) and the field was not typed in since. */
  const undoable = useRef({ find: false, replace: false })

  // The pattern, a regular expression only once typing pauses.
  const typed = useMemo(() => findPattern(query, options), [query, options])
  const [paused, setPaused] = useState(typed)
  useEffect(() => {
    if (!options.regex) return
    const timer = setTimeout(() => setPaused(typed), REGEX_DELAY_MS)
    return () => clearTimeout(timer)
  }, [typed, options.regex])
  const pattern = options.regex && typed !== null ? paused : typed
  // Gone as soon as the pattern typed compiles, before it is searched.
  const invalid = pattern === 'invalid' && typed === 'invalid'

  useEffect(() => {
    if (!target) return
    const update = () => setResult(target.result())
    update()
    return target.subscribe(update)
  }, [target])

  useEffect(() => {
    if (!target) return
    target.search(open && pattern instanceof RegExp ? pattern : null)
  }, [target, open, pattern])

  const hasReplace = !!replace && !!target?.replace
  const rows = !open || !target ? 0 : hasReplace && memory.unfolded ? 2 : 1
  useFindRoom(scroller, widgetRef, rows)
  const bottom = useFindBottom(widgetRef, calloutRef, rows > 0)

  useEffect(() => {
    if (!message) return
    // Captured: gone before the key's own action, so a Replace All from the keyboard shows its new message.
    const clear = () => setMessage(null)
    window.addEventListener('keydown', clear, true)
    return () => window.removeEventListener('keydown', clear, true)
  }, [message])

  const canReplace = replace === 'enabled' && !!target?.replace
  const replacement = (groups: string[]) => replacementFor(findMemory().replacement, groups, { ...findMemory().options, preserveCase: findMemory().preserveCase })
  const afterReplace = () => {
    undoable.current = { find: true, replace: true }
    rememberFind('find', findMemory().query)
    rememberFind('replace', findMemory().replacement)
  }

  const actions = {
    step(offset: 1 | -1) {
      rememberFind('find', findMemory().query)
      target?.step(offset)
    },
    close() {
      rememberFind('find', findMemory().query)
      setFindMemory({ open: false })
      setRangeOn(null)
      setMessage(null)
      target?.close()
    },
    toggle(name: keyof FindOptions | 'preserveCase') {
      const m = findMemory()
      if (name === 'preserveCase') setFindMemory({ preserveCase: !m.preserveCase })
      else setFindMemory({ options: { ...m.options, [name]: !m.options[name] } })
    },
    toggleInSelection() {
      if (!target) return
      setRangeOn(target.setRange(!inSelection) ? target : null)
    },
    replace() {
      if (!canReplace || !target?.replace?.(replacement)) return
      afterReplace()
    },
    replaceAll() {
      if (!canReplace || !target?.replaceAll) return
      const n = target.replaceAll(replacement)
      if (n === 0) return
      afterReplace()
      setMessage(`Replaced ${n}`)
    },
    history(field: FindField, direction: -1 | 1) {
      const value = field === 'find' ? findMemory().query : findMemory().replacement
      const entry = historyEntry(field, value, direction)
      if (entry === null) return
      undoable.current[field] = false
      setFindMemory(field === 'find' ? { query: entry } : { replacement: entry })
    },
    /** Undo / redo from a field right after a replacement: the document's, the focus stays. */
    undo(field: FindField, action: 'undo' | 'redo'): boolean {
      if (!undoable.current[field] || !target) return false
      setMessage(null)
      if (action === 'undo') target.undo?.()
      else target.redo?.()
      return true
    }
  }

  // The menu's commands (⌘F, ⌥⌘F, ⌘G, ⇧⌘G, ⌘E) and the accelerators forwarded from a find field.
  const handle = (command: FindCommand) => {
    if (!target) return
    setMessage(null)
    const m = findMemory()
    if (command.type === 'find-use-selection') {
      const seed = seedQuery(target.selectionText(), m.options)
      if (seed !== null) setFindMemory({ query: seed })
      return
    }
    if (command.type === 'find-step') {
      if (!m.open) setFindMemory({ open: true })
      else actions.step(command.offset)
      return
    }
    const seed = seedQuery(target.selectionText(), m.options)
    const unfold = !!command.replace && canReplace
    setFindMemory({
      open: true,
      ...(seed !== null && { query: seed }),
      ...(unfold && { unfolded: true }),
      focus: { n: m.focus.n + 1, field: unfold && (seed ?? m.query) ? 'replace' : 'find' }
    })
  }
  const forward = (what: FindForward): boolean => {
    const field: FindField | null =
      document.activeElement === findRef.current ? 'find' : document.activeElement === replaceRef.current ? 'replace' : null
    if (!field) return false
    if (what === 'whole-word') actions.toggle('wholeWord')
    else if (what === 'in-selection') actions.toggleInSelection()
    else return actions.undo(field, what)
    return true
  }
  const latest = useRef({ handle, forward })
  useEffect(() => {
    latest.current = { handle, forward }
  })
  useEffect(() => {
    if (!target) return
    return registerFindHost({ command: (c) => latest.current.handle(c), forward: (w) => latest.current.forward(w) }, 'workspace')
  }, [target])

  const focus = memory.focus
  const focusRequest = useMemo(() => ({ field: focus.field, claim: () => claimFocusRequest(focus.n) }), [focus])

  if (!open || !target) return { bar: null, marks: null, bottom }

  const bar = (
    <FindBar
      label="Find"
      widgetRef={widgetRef}
      calloutRef={calloutRef}
      query={query}
      onQueryChange={(q) => {
        undoable.current.find = false
        setMessage(null)
        setFindMemory({ query: q })
      }}
      count={countLabel(pattern instanceof RegExp ? result : invalid ? { count: 0, index: -1, capped: false } : null)}
      canStep={!!result && result.count > 0 && pattern instanceof RegExp}
      invalid={invalid}
      message={invalid ? { text: regexError(query), tone: 'error' } : message ? { text: message, tone: 'info' } : null}
      onStep={actions.step}
      onClose={actions.close}
      findRef={findRef}
      replaceRef={replaceRef}
      toggles={{ ...options, onToggle: actions.toggle }}
      inSelection={{ on: inSelection, onToggle: actions.toggleInSelection }}
      replace={
        hasReplace
          ? {
              disabled: replace === 'disabled',
              unfolded: memory.unfolded,
              onUnfold: (unfolded) => setFindMemory({ unfolded }),
              value: memory.replacement,
              onChange: (value) => {
                undoable.current.replace = false
                setMessage(null)
                setFindMemory({ replacement: value })
              },
              preserveCase: memory.preserveCase,
              onReplace: actions.replace,
              onReplaceAll: actions.replaceAll
            }
          : undefined
      }
      onHistory={actions.history}
      onUndo={actions.undo}
      focusRequest={focusRequest}
    />
  )
  return { bar, marks: <FindMarks target={target} scroller={scroller} result={result} />, bottom }
}
