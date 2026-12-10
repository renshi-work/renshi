import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { FileIcon, GlobeIcon, LockIcon, LockOpenIcon, SearchIcon, ServerIcon, StarIcon, XIcon, type LucideIcon } from 'lucide-react'
import type { Bookmark, HistoryPage } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { shortUrl } from '@/lib/artifacts'
import { displayUrl, suggest, type Suggestion } from './browser-suggestions'
import { siteIcon } from './browser-history'
import { isMac } from '@/lib/platform'
import { cn } from '@/lib/utils'

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|.*\.(local|localhost|test|internal))$/i
/** Below this width of the browser, the suggestions take the toolbar's width rather than the field's. */
const NARROW = 460
/** The list is at least this wide when the toolbar has room (a narrow field would cut every address). */
const LIST_WIDTH = 560

/** What the page's origin says about it: the leading icon and its tooltip. */
function origin(url: string): { icon: LucideIcon; label: string; tone?: string } {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:') return { icon: LockIcon, label: 'Secure connection' }
    if (u.protocol === 'file:') return { icon: FileIcon, label: 'Local file' }
    if (LOCAL_HOST.test(u.hostname)) return { icon: ServerIcon, label: 'Local server' }
    return { icon: LockOpenIcon, label: 'Not secure (plain HTTP)', tone: 'text-warning' }
  } catch {
    return { icon: GlobeIcon, label: 'Web page' }
  }
}

/** `text` with the typed words in the foreground colour (the rest keeps the row's colour). */
function Highlighted({ text, words }: { text: string; words: string[] }) {
  if (!words.length || !text) return <>{text}</>
  const lower = text.toLowerCase()
  const marks = new Array<boolean>(text.length).fill(false)
  for (const w of words) {
    for (let at = lower.indexOf(w); at !== -1 && w; at = lower.indexOf(w, at + w.length)) marks.fill(true, at, at + w.length)
  }
  const parts: ReactNode[] = []
  let start = 0
  for (let i = 1; i <= text.length; i++) {
    if (i === text.length || marks[i] !== marks[start]) {
      const piece = text.slice(start, i)
      parts.push(marks[start] ? <span key={start} className="text-foreground">{piece}</span> : piece)
      start = i
    }
  }
  return <>{parts}</>
}

/**
 * The browser's address field. At rest it reads as page identity (origin icon, title, host and path); focusing it
 * reveals the full URL for editing. Typing completes the address in place ("atl" → "atlassian.com/", the rest
 * selected) and lists up to six pages under it: what Enter does, the browser's bookmarks, the project's environments and this
 * browser's history. ↑↓ move, Enter goes (⌘ for a new tab), → keeps the completion, ⇧⌫ forgets a history page, Esc gives
 * up. The page shows as a still picture while the list is open (the list counts as an overlay). A page zoomed away from
 * 100 % shows its zoom at the end; a click puts it back.
 */
export function BrowserAddressBar({
  url,
  title,
  loading,
  zoom,
  onResetZoom,
  onNavigate,
  inputRef,
  className,
  bookmarks = [],
  environments = [],
  loadPages,
  onForget,
  onFocusChange,
  listAnchor,
  trailing
}: {
  url: string
  title: string
  loading: boolean
  /** The page's zoom in percent, when it is not 100. */
  zoom?: number
  onResetZoom?: () => void
  /** Go to `target` (an address, or words to search), in a new tab with `newTab`. */
  onNavigate: (target: string, newTab?: boolean) => void
  inputRef?: RefObject<HTMLInputElement | null>
  className?: string
  bookmarks?: Bookmark[]
  /** The project's environments with a URL, the session's own first. */
  environments?: { name: string; url: string }[]
  /** This browser's history as pages, read when the field takes the focus. */
  loadPages?: () => Promise<{ pages: HistoryPage[]; favicons: Record<string, string> }>
  /** ⇧⌫ on a history row: the page goes from the history. */
  onForget?: (url: string) => void
  onFocusChange?: (focused: boolean) => void
  /** The toolbar: in a narrow browser the list takes its width. */
  listAnchor?: RefObject<HTMLElement | null>
  /** At the end of the field, before the zoom: the bookmark star. */
  trailing?: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement | null>(null)
  // `typed` only matters while editing; at rest the field always shows the live URL.
  const [typed, setTyped] = useState(url)
  const [editing, setEditing] = useState(false)
  // Typed into since the focus: until then ↓ lists the bookmarks and most visited pages, not matches of the URL.
  const [touched, setTouched] = useState(false)
  const [open, setOpen] = useState(false)
  // No completion right after a deletion: Backspace takes the completion away first, then letters.
  const [completing, setCompleting] = useState(true)
  const [highlight, setHighlight] = useState(0)
  const [history, setHistory] = useState<{ pages: HistoryPage[]; favicons: Record<string, string> }>({ pages: [], favicons: {} })
  const [placement, setPlacement] = useState<{ left: number; width: number } | null>(null)
  useOverlayHold(open)

  const query = touched ? typed : ''
  const { rows, completion } = useMemo(
    () => (open ? suggest(query, { bookmarks, environments, pages: history.pages }, completing && touched) : { rows: [] as Suggestion[], completion: null }),
    [open, query, bookmarks, environments, history.pages, completing, touched]
  )
  const words = useMemo(() => query.toLowerCase().split(/\s+/).filter(Boolean), [query])
  const shownRow = open && highlight > 0 ? rows[highlight] : undefined
  const suffix = completion && highlight === 0 && completion.text.toLowerCase().startsWith(typed.toLowerCase()) ? completion.text.slice(typed.length) : ''
  const value = !editing ? url : shownRow && 'url' in shownRow ? shownRow.url : typed + suffix

  // The completed part stays selected, so the next letter replaces it.
  useLayoutEffect(() => {
    if (editing && suffix && field.current && document.activeElement === field.current) field.current.setSelectionRange(typed.length, typed.length + suffix.length)
  }, [editing, suffix, typed])

  const info = origin(url)
  const Icon = info.icon
  const showIdentity = !editing && !!url
  const pageTitle = title && title !== url ? title : ''
  const trailingWidth = cn(trailing && zoom ? 'pr-20' : zoom ? 'pr-14' : trailing && 'pr-8')
  const identityRight = trailing && zoom ? 'right-20' : zoom ? 'right-14' : trailing ? 'right-8' : 'right-2'

  const place = () => {
    const anchor = listAnchor?.current
    const own = root.current?.getBoundingClientRect()
    const outer = anchor?.getBoundingClientRect()
    if (!own) return
    if (outer && outer.width < NARROW) setPlacement({ left: outer.left - own.left + 4, width: outer.width - 8 })
    else setPlacement({ left: 0, width: Math.max(own.width, Math.min(LIST_WIDTH, (outer?.right ?? own.right) - own.left - 4)) })
  }
  const show = () => {
    place()
    setOpen(true)
  }

  const go = (row: Suggestion | undefined, newTab: boolean) => {
    const target = !row ? (typed + suffix).trim() : row.kind === 'search' ? row.text : row.url
    if (!target) return
    field.current?.blur()
    onNavigate(target, newTab)
  }

  return (
    <div
      ref={root}
      className={cn(
        '@container relative flex h-7 min-w-0 flex-1 items-center rounded-lg border border-transparent bg-muted/60 transition-colors focus-within:border-ring focus-within:bg-background focus-within:ring-3 focus-within:ring-ring/50 hover:bg-muted',
        className
      )}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={cn('absolute left-2 flex items-center text-muted-foreground', info.tone)} aria-label={loading ? 'Loading' : info.label}>
            {loading ? <Spinner className="size-3.5" /> : <Icon className="size-3.5" />}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top">{loading ? 'Loading…' : info.label}</TooltipContent>
      </Tooltip>
      <input
        ref={(el) => {
          field.current = el
          if (inputRef) inputRef.current = el
        }}
        value={value}
        placeholder="Enter a URL, e.g. localhost:3000"
        spellCheck={false}
        autoComplete="off"
        aria-label="Address"
        role="combobox"
        aria-expanded={open && rows.length > 0}
        aria-controls="browser-suggestions"
        aria-autocomplete="both"
        aria-activedescendant={open && rows.length ? `browser-suggestion-${highlight}` : undefined}
        className={cn(
          'size-full min-w-0 bg-transparent pr-2 pl-7 text-xs outline-none placeholder:text-muted-foreground',
          trailingWidth,
          editing && 'font-mono',
          // While the identity layer shows, the text underneath stays for layout only.
          showIdentity && 'text-transparent'
        )}
        onFocus={(e) => {
          setTyped(url)
          setEditing(true)
          setTouched(false)
          setHighlight(0)
          e.currentTarget.select()
          onFocusChange?.(true)
          void loadPages?.().then(setHistory, () => {})
        }}
        onBlur={() => {
          setEditing(false)
          setOpen(false)
          onFocusChange?.(false)
        }}
        onChange={(e) => {
          const input = e.nativeEvent as InputEvent
          setCompleting(!input.inputType?.startsWith('delete'))
          setTyped(e.target.value)
          setTouched(true)
          setHighlight(0)
          if (e.target.value.trim()) show()
          else setOpen(false)
        }}
        onKeyDown={(e) => {
          const row = rows[highlight]
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            if (!open) return show()
            setHighlight((h) => Math.min(h + 1, rows.length - 1))
          } else if (e.key === 'ArrowUp') {
            if (!open) return
            e.preventDefault()
            setHighlight((h) => Math.max(h - 1, 0))
          } else if ((e.key === 'ArrowRight' || e.key === 'End') && suffix) {
            // The completion is kept: the caret goes after it and typing carries on.
            setTyped(typed + suffix)
            setCompleting(false)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.currentTarget.blur()
          } else if ((e.key === 'Backspace' || e.key === 'Delete') && e.shiftKey && open && row?.kind === 'history') {
            e.preventDefault()
            onForget?.(row.url)
            setHistory((h) => ({ ...h, pages: h.pages.filter((p) => p.url !== row.url) }))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            go(open ? row : undefined, isMac ? e.metaKey : e.ctrlKey)
          }
        }}
      />
      {showIdentity && (
        <div className={cn('pointer-events-none absolute inset-y-0 left-7 flex items-center gap-1.5 text-xs', identityRight)}>
          {/* The origin is the identity: it keeps its width (up to half the field) and the title takes what is left; in a narrow field only the origin shows. */}
          {pageTitle && <span className="hidden min-w-0 truncate text-foreground @2xs:block">{pageTitle}</span>}
          <span className={cn('shrink-0 truncate text-muted-foreground', pageTitle ? 'max-w-full @2xs:max-w-1/2' : 'text-foreground')}>{shortUrl(url)}</span>
        </div>
      )}
      {(trailing || zoom) && (
        <div className="absolute right-0.5 flex items-center gap-0.5">
          {trailing}
          {zoom && (
            <Button variant="secondary" size="xs" className="h-5 tabular-nums" aria-label={`Reset zoom, now ${zoom}%`} onClick={onResetZoom}>
              {zoom}%
            </Button>
          )}
        </div>
      )}
      {open && rows.length > 0 && placement && (
        <div
          id="browser-suggestions"
          role="listbox"
          aria-label="Suggestions"
          className="absolute top-full z-50 mt-1.5 flex flex-col gap-px rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg"
          style={{ left: placement.left, width: placement.width }}
          // The field keeps the focus: a click on a row must not blur it before the click lands.
          onMouseDown={(e) => e.preventDefault()}
        >
          {rows.map((row, i) => (
            <SuggestionRow
              key={i}
              id={`browser-suggestion-${i}`}
              row={row}
              words={words}
              favicons={history.favicons}
              active={i === highlight}
              onHover={() => setHighlight(i)}
              onPick={(newTab) => go(row, newTab)}
              onForget={
                row.kind === 'history' && onForget
                  ? () => {
                      onForget(row.url)
                      setHistory((h) => ({ ...h, pages: h.pages.filter((p) => p.url !== row.url) }))
                    }
                  : undefined
              }
            />
          ))}
        </div>
      )}
    </div>
  )
}

function SuggestionRow({
  id,
  row,
  words,
  favicons,
  active,
  onHover,
  onPick,
  onForget
}: {
  id: string
  row: Suggestion
  words: string[]
  favicons: Record<string, string>
  active: boolean
  onHover: () => void
  onPick: (newTab: boolean) => void
  onForget?: () => void
}) {
  const icon = row.kind === 'search' ? null : siteIcon(favicons, row.url)
  // An environment is its address and its name (the tag); a page without a title is its address alone.
  const titled = row.kind !== 'search' && row.kind !== 'environment' && !!row.title
  const title = row.kind === 'search' ? row.text : titled ? row.title! : displayUrl(row.url)
  const address = row.kind === 'search' ? 'Google' : titled ? displayUrl(row.url) : ''
  return (
    <div
      id={id}
      role="option"
      aria-selected={active}
      className={cn('flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-xs', active && 'bg-accent text-accent-foreground')}
      onMouseMove={() => !active && onHover()}
      onMouseUp={(e) => {
        if (e.button === 0 || e.button === 1) onPick(e.button === 1 || (isMac ? e.metaKey : e.ctrlKey))
      }}
    >
      {row.kind === 'search' ? (
        <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
      ) : icon ? (
        <img src={icon} alt="" className="size-3.5 shrink-0 rounded-sm" />
      ) : (
        <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 shrink truncate">
        <Highlighted text={title} words={row.kind === 'search' ? [] : words} />
      </span>
      {address && (
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          <Highlighted text={address} words={row.kind === 'search' ? [] : words} />
        </span>
      )}
      {!address && <span className="flex-1" />}
      {row.kind === 'history' && row.agent && <span aria-label="Opened by the agent" className="size-1.5 shrink-0 rounded-full bg-agent" />}
      {row.kind === 'environment' && (
        <Badge variant="secondary" className="shrink-0">
          {row.tag}
        </Badge>
      )}
      {row.kind === 'bookmark' && <StarIcon aria-label="Bookmark" className="size-3 shrink-0 fill-current text-muted-foreground" />}
      {onForget && active && (
        <button
          type="button"
          aria-label="Remove from history"
          className="-mr-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          onMouseUp={(e) => {
            e.stopPropagation()
            onForget()
          }}
        >
          <XIcon className="size-3" />
        </button>
      )}
    </div>
  )
}
