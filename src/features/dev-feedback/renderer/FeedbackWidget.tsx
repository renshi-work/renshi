import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { EyeIcon, EyeOffIcon, MessageSquarePlusIcon, MousePointerClickIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Kbd } from '@renshi/design/components/kbd'
import { Spinner } from '@renshi/design/components/spinner'
import { Textarea } from '@renshi/design/components/textarea'
import { BatchList } from './BatchList'
import {
  addNote,
  describeElement,
  nextBatch,
  notesOf,
  orderNotes,
  pickable,
  setNoteDone,
  type FeedbackTarget
} from './feedback-notes'
import { getState, saveState, subscribe } from './feedback-store'
import { PageMarkers, UnpinnedNotes, type MarkedNote } from './PageMarkers'
import { contextLine, getReportedScreen, screenOf, subscribeScreen, type FeedbackScreen } from './screen-context'
import { findTarget, usePageTargets } from './use-page-targets'

const WIDGET_ATTRIBUTE = 'data-feedback-widget'
// Room around the element in its screenshot.
const SHOT_PADDING = 8
// While pointing, every click, press and menu trigger (Radix opens on pointerdown) is swallowed.
const SWALLOWED = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'auxclick', 'contextmenu'] as const

type Draft = {
  target?: FeedbackTarget
  screen: FeedbackScreen
  context: string
  image?: Uint8Array
}

function insideWidget(node: EventTarget | null): boolean {
  return node instanceof Element && !!node.closest(`[${WIDGET_ATTRIBUTE}]`)
}

/** Moves the outline box over `element`, or hides it. */
function outline(box: HTMLElement | null, element: Element | null) {
  if (!box) return
  if (!element) {
    box.hidden = true
    return
  }
  const rect = element.getBoundingClientRect()
  box.hidden = false
  box.style.top = `${rect.top}px`
  box.style.left = `${rect.left}px`
  box.style.width = `${rect.width}px`
  box.style.height = `${rect.height}px`
}

// A data: URL, because the page's CSP (index.html) allows no blob: images.
function dataUrl(png: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < png.length; i += 0x8000) binary += String.fromCharCode(...png.subarray(i, i + 0x8000))
  return `data:image/png;base64,${btoa(binary)}`
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

/**
 * A PNG of `element` (with a little room around it), or of the whole window,
 * taken by main with the widget hidden. Undefined when it could not be taken.
 */
async function screenshot(widget: (HTMLElement | null)[], element: Element | null): Promise<Uint8Array | undefined> {
  const api = window.devFeedback
  if (!api) return undefined
  let rect = null
  if (element) {
    const box = element.getBoundingClientRect()
    const x = Math.max(0, box.left - SHOT_PADDING)
    const y = Math.max(0, box.top - SHOT_PADDING)
    const width = Math.min(window.innerWidth, box.right + SHOT_PADDING) - x
    const height = Math.min(window.innerHeight, box.bottom + SHOT_PADDING) - y
    if (width < 1 || height < 1) return undefined
    rect = { x, y, width, height }
  }
  try {
    for (const el of widget) if (el) el.style.visibility = 'hidden'
    // Two frames: the hidden widget has to reach the compositor before the capture.
    await nextFrame()
    await nextFrame()
    return await api.capture(rect)
  } catch (err) {
    console.warn('[dev feedback] screenshot failed', err)
    return undefined
  } finally {
    for (const el of widget) if (el) el.style.visibility = ''
  }
}

/**
 * Development-only review tool: point at any element of the app, write what to
 * change, and hand the notes over: to Claude Code as one prompt per batch
 * (copied, or saved to `.dev-feedback/batch-<n>.md`), or to Linear as a ticket. A handed-over batch stays in the
 * list until its notes are checked off, and the open notes of the current
 * screen show as pins next to their elements. Mounted from main.tsx only when
 * `import.meta.env.DEV`; the notes live in localStorage.
 */
export function FeedbackWidget() {
  const state = useSyncExternalStore(subscribe, getState)
  const reported = useSyncExternalStore(subscribeScreen, getReportedScreen)
  const screen = useMemo(() => screenOf(reported), [reported])
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [pushingId, setPushing] = useState<string | null>(null)
  // Nothing once its batch is deleted.
  const pushing = state.batches.some((batch) => batch.id === pushingId) ? pushingId : null
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)

  // The notes still to check on this screen.
  const screenNotes = useMemo(() => state.notes.filter((note) => note.screen.key === screen.key && !note.done), [state.notes, screen.key])
  const { statuses, registerMarker, registerOutline } = usePageTargets(screenNotes, state.showMarkers)
  const marked = useMemo(
    () =>
      screenNotes.flatMap((note): MarkedNote[] => {
        const batch = state.batches.find((b) => b.id === note.batchId)
        if (!batch) return []
        const number = orderNotes(notesOf(state, batch.id)).indexOf(note) + 1
        return [{ note, number, batch }]
      }),
    [screenNotes, state]
  )
  const pinned = marked.filter(({ note }) => note.target)
  // Notes with no element to sit next to: the element is gone (or in a closed
  // tab or menu), or the note is about the whole screen.
  const unpinned = marked.filter(({ note }) => !note.target || statuses[note.id] === 'missing')
  const markDone = (noteId: string) => saveState(setNoteDone(state, noteId, true))
  const openCount = state.notes.filter((note) => !note.done).length

  const image = draft?.image
  const imageUrl = useMemo(() => (image ? dataUrl(image) : null), [image])

  // Option+F (Alt+F) starts pointing from anywhere, and stops it again. A plain
  // keydown listener instead of a menu accelerator (src/shared/core/shortcuts.ts):
  // this is a dev tool, not a product shortcut. `code`, because Option changes
  // the character the key types. Left alone in the terminal, where ⌥F moves a word.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.metaKey || event.ctrlKey || event.code !== 'KeyF') return
      if (event.target instanceof Element && event.target.closest('.xterm')) return
      event.preventDefault()
      event.stopPropagation()
      setPicking((value) => !value)
      setOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  // Radix dialogs and menus trap the focus, block pointer events outside them
  // and close on a press or Escape outside: the widget would be unusable while
  // one is open (and could not comment on it). Its own events are kept from them.
  useEffect(() => {
    const isolate = (event: Event) => {
      if (insideWidget(event.target)) event.stopPropagation()
    }
    const isolateFocusOut = (event: FocusEvent) => {
      if (insideWidget(event.relatedTarget)) event.stopPropagation()
    }
    // Radix only closes on an Escape nobody prevented; the widget's own handlers still run.
    const keepEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && insideWidget(event.target)) event.preventDefault()
    }
    const isolated = ['pointerdown', 'focusin', 'wheel'] as const
    for (const type of isolated) window.addEventListener(type, isolate, true)
    window.addEventListener('focusout', isolateFocusOut, true)
    window.addEventListener('keydown', keepEscape, true)
    return () => {
      for (const type of isolated) window.removeEventListener(type, isolate, true)
      window.removeEventListener('focusout', isolateFocusOut, true)
      window.removeEventListener('keydown', keepEscape, true)
    }
  }, [])

  // A new draft puts the cursor in the feedback field. The field's own
  // autofocus is not enough: the click that picked the element can still move
  // the focus after the field is on the screen.
  useEffect(() => {
    if (!draft || !open) return
    const timer = window.setTimeout(() => textRef.current?.focus())
    return () => window.clearTimeout(timer)
  }, [draft, open])

  useEffect(() => {
    if (!picking) return
    const box = boxRef.current
    let busy = false
    const onMove = (event: PointerEvent) => {
      if (!busy) outline(box, insideWidget(event.target) ? null : pickable(event.target))
    }
    const swallow = (event: Event) => {
      if (insideWidget(event.target)) return
      event.preventDefault()
      event.stopPropagation()
    }
    const onClick = async (event: MouseEvent) => {
      if (insideWidget(event.target)) return
      // The click selects the element; it must not follow a link or press a button.
      event.preventDefault()
      event.stopPropagation()
      const element = pickable(event.target)
      if (!element || busy) return
      busy = true
      const target = describeElement(element)
      const info = getReportedScreen()
      outline(box, null)
      const image = await screenshot([rootRef.current, panelRef.current], element)
      setDraft({ target, screen: screenOf(info), context: contextLine(info), image })
      setText('')
      setPicking(false)
      setOpen(true)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setPicking(false)
    }
    window.addEventListener('pointermove', onMove, true)
    for (const type of SWALLOWED) window.addEventListener(type, swallow, true)
    window.addEventListener('click', onClick, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointermove', onMove, true)
      for (const type of SWALLOWED) window.removeEventListener(type, swallow, true)
      window.removeEventListener('click', onClick, true)
      window.removeEventListener('keydown', onKey, true)
      outline(box, null)
    }
  }, [picking])

  const showTarget = (target?: FeedbackTarget) => outline(boxRef.current, findTarget(target))

  const noteOnScreen = async () => {
    const info = getReportedScreen()
    const image = await screenshot([rootRef.current, panelRef.current], null)
    setDraft({ screen: screenOf(info), context: contextLine(info), image })
    setText('')
  }

  const closeDraft = () => {
    setDraft(null)
    setText('')
  }

  const saveDraft = async () => {
    if (!draft || !text.trim() || saving) return
    setSaving(true)
    const id = crypto.randomUUID()
    const batchId = crypto.randomUUID()
    let shot: string | undefined
    if (draft.image && window.devFeedback) {
      const batch = nextBatch(getState(), batchId)
      try {
        shot = await window.devFeedback.saveImage(`batch-${batch.number}-note-${id.slice(0, 8)}`, draft.image)
      } catch (err) {
        console.warn('[dev feedback] could not save the screenshot', err)
      }
    }
    saveState(
      addNote(
        getState(),
        {
          id,
          screen: draft.screen,
          context: draft.context,
          ...(draft.target ? { target: draft.target } : {}),
          feedback: text.trim(),
          ...(shot ? { screenshot: shot } : {})
        },
        batchId
      )
    )
    setSaving(false)
    closeDraft()
  }

  const components = draft?.target?.components?.map((c) => c.name).slice(-4)

  return (
    <div ref={rootRef} {...{ [WIDGET_ATTRIBUTE]: '' }} className="pointer-events-auto">
      {picking && (
        // A crosshair over everything, links and buttons included (they set their own cursor).
        // eslint-disable-next-line shadcn/no-inline-styles -- Only while picking, over the whole page: no element to put a class on.
        <style>{`*:not([${WIDGET_ATTRIBUTE}] *) { cursor: crosshair !important; }`}</style>
      )}
      <div ref={boxRef} hidden className="pointer-events-none fixed z-60 rounded-sm border-2 border-info bg-info/10" />
      {state.showMarkers && !picking && (
        <PageMarkers items={pinned} statuses={statuses} registerMarker={registerMarker} registerOutline={registerOutline} onDone={markDone} />
      )}
      {/* The open panel goes to <body> like a Radix overlay, so `useOverlayOpen` swaps the
          embedded browser (a native view above the renderer) for its snapshot instead of
          drawing over the panel. The trigger sits in the terminal bar's corner, which
          TerminalDrawer keeps free in development. */}
      {open &&
        createPortal(
          <div
            ref={panelRef}
            {...{ [WIDGET_ATTRIBUTE]: '' }}
            className="fixed right-2 bottom-11 z-60 flex max-h-120 w-80 flex-col gap-3 overflow-y-auto rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">UI feedback</span>
              <Button variant="ghost" size="icon-sm" aria-label="Close feedback panel" onClick={() => setOpen(false)}>
                <XIcon />
              </Button>
            </div>

            {draft ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                  {draft.target ? (
                    <>
                      {components?.length ? <span className="truncate font-mono">{components.join(' › ')}</span> : null}
                      <span className="truncate">
                        {`<${draft.target.tag}${draft.target.slot ? ` data-slot="${draft.target.slot}"` : ''}>`}
                        {draft.target.text && ` “${draft.target.text}”`}
                      </span>
                    </>
                  ) : (
                    <span className="truncate">Whole screen: {draft.screen.label}</span>
                  )}
                </div>
                {imageUrl && (
                  <div className="relative">
                    <img src={imageUrl} alt="Screenshot of the element" className="max-h-32 w-full rounded-md border bg-muted object-contain" />
                    <Button
                      variant="secondary"
                      size="icon-xs"
                      className="absolute top-1 right-1"
                      aria-label="Leave the screenshot out"
                      title="Leave the screenshot out"
                      onClick={() => setDraft({ ...draft, image: undefined })}
                    >
                      <XIcon />
                    </Button>
                  </div>
                )}
                <Textarea
                  ref={textRef}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void saveDraft()
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      closeDraft()
                    }
                  }}
                  placeholder="What should change here?"
                  aria-label="Feedback"
                />
                <div className="flex items-center justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={closeDraft}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={() => void saveDraft()} disabled={!text.trim() || saving}>
                    {saving && <Spinner data-icon="inline-start" />}
                    Save note
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  <Kbd>⌘↵</Kbd> save · <Kbd>Esc</Kbd> cancel
                </p>
              </div>
            ) : pushing ? null : (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      setPicking(true)
                      setOpen(false)
                    }}
                  >
                    <MousePointerClickIcon data-icon="inline-start" />
                    Point at an element
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void noteOnScreen()}>
                    Note on this screen
                  </Button>
                </div>
                <p className="truncate text-xs text-muted-foreground" title={screen.label}>
                  <Kbd>⌥F</Kbd> point from anywhere · {screen.label}
                </p>
              </div>
            )}

            {state.batches.length > 0 && (
              <BatchList state={state} screenKey={screen.key} statuses={statuses} onChange={saveState} onPreview={showTarget} pushing={pushing} onPushing={setPushing} />
            )}
          </div>,
          document.body
        )}

      <div className="fixed right-2 bottom-1 z-60 flex max-w-80 flex-col items-end gap-2">
        {state.showMarkers && !open && !picking && unpinned.length > 0 && <UnpinnedNotes items={unpinned} onDone={markDone} />}

        {picking ? (
          <Button variant="secondary" onClick={() => setPicking(false)}>
            <XIcon data-icon="inline-start" />
            Click an element · Esc or ⌥F to stop
          </Button>
        ) : (
          <div className="flex items-center gap-1">
            <Button
              variant="secondary"
              size="sm"
              aria-label="UI feedback"
              title="UI feedback (⌥F to point at an element)"
              onClick={() => setOpen((value) => !value)}
            >
              <MessageSquarePlusIcon />
              {openCount > 0 && openCount}
            </Button>
            <Button
              size="icon-sm"
              variant="secondary"
              aria-pressed={state.showMarkers}
              aria-label={state.showMarkers ? 'Hide the notes on the screen' : 'Show the notes on the screen'}
              title={state.showMarkers ? 'Hide the notes on the screen' : 'Show the notes on the screen'}
              onClick={() => saveState({ ...state, showMarkers: !state.showMarkers })}
            >
              {state.showMarkers ? <EyeIcon /> : <EyeOffIcon />}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
