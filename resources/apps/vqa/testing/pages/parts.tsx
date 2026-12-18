import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { attachToChat, useChatOnScreen } from '@renshi/app'
import type { AppItemData } from '@renshi/app-sdk'
import {
  AppToolbar,
  Button,
  cn,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Tabs,
  TabsList,
  TabsTrigger,
  toast
} from '@renshi/ui'
import { ArrowLeftIcon, CheckIcon, CircleAlertIcon, CircleCheckIcon, CircleDashedIcon, CircleMinusIcon, CircleXIcon, EllipsisIcon, LoaderCircleIcon, MinusIcon } from 'lucide-react'
import type { BatchRow, Counts, Mark, Verdict } from '../types'
import { doneOf } from '../words'

// ---- signs ----

/** The sign of a test's result: the same in Test cases, a batch and a test. */
export function Sign({ verdict, before, className }: { verdict?: Verdict | Mark['verdict']; before?: boolean; className?: string }) {
  const size = cn('size-4 shrink-0', className)
  switch (verdict) {
    case 'passed':
      return <CircleCheckIcon aria-label={before ? 'Passed before a change' : 'Passed'} className={cn(size, before ? 'text-muted-foreground/70' : 'text-success')} />
    case 'flaky':
      return <CircleAlertIcon aria-label="Passed on a second try" className={cn(size, before ? 'text-muted-foreground/70' : 'text-warning')} />
    case 'failed':
      return <CircleXIcon aria-label="Failed" className={cn(size, 'text-destructive')} />
    case 'skipped':
      return <CircleMinusIcon aria-label="Skipped" className={cn(size, 'text-muted-foreground/70')} />
    case 'running':
      return <LoaderCircleIcon aria-label="Running" className={cn(size, 'animate-spin text-muted-foreground')} />
    case 'waiting':
      return <CircleDashedIcon aria-label="Waits its turn" className={cn(size, 'text-muted-foreground')} />
    default:
      return <CircleDashedIcon aria-label="Not run" className={cn(size, 'text-muted-foreground/50')} />
  }
}

/** A dot beside a level: something under it failed. */
export const FailedDot = () => <span aria-label="Something under it failed" className="size-1.5 shrink-0 rounded-full bg-destructive" />

/**
 * A batch's bar: red for what failed, green for what passed, amber for a second try, grey for skipped or not run, in the
 * order of the list. It stays after the end.
 */
export function BatchBar({ counts, status, className }: { counts: Counts; status: BatchRow['status']; className?: string }) {
  const total = Math.max(counts.total, 1)
  const notRun = status === 'running' || status === 'starting' || status === 'waiting' ? 0 : counts.notRun
  const parts: [number, string][] = [
    [counts.failed, 'bg-destructive'],
    [counts.flaky, 'bg-warning'],
    [counts.passed, 'bg-success'],
    [counts.skipped + notRun, 'bg-muted-foreground/30']
  ]
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={doneOf(counts)} className={cn('flex h-1 w-full overflow-hidden rounded-full bg-muted', className)}>
      {parts.map(([n, tone], i) => (n ? <div key={i} className={cn('h-full transition-all', tone)} style={{ width: `${(n / total) * 100}%` }} /> : null))}
    </div>
  )
}

/** A box to tick, with a dash when part of a level is ticked: light at rest. Drawn here, as 1,000 rows need it cheap. */
export function Tick({ checked, onToggle, label, className, focused }: { checked: boolean | 'indeterminate'; onToggle: (shift: boolean) => void; label: string; className?: string; focused?: boolean }) {
  const on = checked !== false
  return (
    <button
      type="button"
      role="checkbox"
      tabIndex={-1}
      aria-checked={checked === 'indeterminate' ? 'mixed' : checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation()
        onToggle(e.shiftKey)
      }}
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
        on ? 'border-primary bg-primary text-primary-foreground' : 'border-input group-hover/row:border-muted-foreground/60',
        focused && 'ring-3 ring-ring/50',
        className
      )}
    >
      {checked === true && <CheckIcon className="size-3" />}
      {checked === 'indeterminate' && <MinusIcon className="size-3" />}
    </button>
  )
}

// ---- menus ----

/** One action of a right-click menu and of the ⋯ that opens the same list. */
export interface Action {
  label: string
  run: () => void
  destructive?: boolean
  /** A line before it. */
  separated?: boolean
  disabled?: boolean
}

/** A right-click menu on what it wraps (⇧F10 opens it from the keyboard: the browser sends it as a right-click). */
export function WithMenu({ actions, title, children }: { actions: Action[]; title?: string; children: ReactNode }) {
  if (!actions.length) return <>{children}</>
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="min-w-48">
        {title && <ContextMenuLabel className="text-muted-foreground">{title}</ContextMenuLabel>}
        {actions.map((a) => (
          <MenuLine key={a.label} separated={a.separated}>
            <ContextMenuItem variant={a.destructive ? 'destructive' : 'default'} disabled={a.disabled} onSelect={a.run}>
              {a.label}
            </ContextMenuItem>
          </MenuLine>
        ))}
      </ContextMenuContent>
    </ContextMenu>
  )
}

function MenuLine({ separated, children, dropdown }: { separated?: boolean; children: ReactNode; dropdown?: boolean }) {
  return (
    <>
      {separated && (dropdown ? <DropdownMenuSeparator /> : <ContextMenuSeparator />)}
      {children}
    </>
  )
}

/** The ⋯ of a batch or a test: the same list as its right-click menu. */
export function MoreButton({ actions, title, className }: { actions: Action[]; title?: string; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="More" className={className}>
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        {title && <DropdownMenuLabel className="text-muted-foreground">{title}</DropdownMenuLabel>}
        {actions.map((a) => (
          <MenuLine key={a.label} separated={a.separated} dropdown>
            <DropdownMenuItem variant={a.destructive ? 'destructive' : 'default'} disabled={a.disabled} onSelect={a.run}>
              {a.label}
            </DropdownMenuItem>
          </MenuLine>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ---- the top of the pages ----

/** The two sides of the tab. The gear and Back / Forward are Renshi's, in its row above. */
export function SidesBar({ children }: { children?: ReactNode }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const side = pathname.startsWith('/results') ? 'results' : 'cases'
  return (
    <AppToolbar className="gap-2">
      <Tabs value={side} onValueChange={(value) => navigate(value === 'results' ? '/results' : '/cases')}>
        <TabsList className="h-7">
          <TabsTrigger value="cases" className="px-2 text-xs">
            Test cases
          </TabsTrigger>
          <TabsTrigger value="results" className="px-2 text-xs">
            Results
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {children}
    </AppToolbar>
  )
}

/** The way up from a deep page: "← Results", "← Batch 4  Local". */
export function UpBar({ to, label, quiet, children }: { to: string; label: string; quiet?: string; children?: ReactNode }) {
  const navigate = useNavigate()
  return (
    <AppToolbar className="gap-2">
      <Button variant="ghost" size="sm" className="-ml-1.5 gap-1.5 font-medium" onClick={() => navigate(to)}>
        <ArrowLeftIcon />
        {label}
        {quiet && <span className="font-normal text-muted-foreground">{quiet}</span>}
      </Button>
      {children}
    </AppToolbar>
  )
}

/** A whole tab that says one thing, with what to do about it. */
export function Said({ icon, title, text, children }: { icon?: ReactNode; title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <Empty className="h-full border-0">
      <EmptyHeader>
        {icon && <EmptyMedia variant="icon">{icon}</EmptyMedia>}
        <EmptyTitle className="text-sm">{title}</EmptyTitle>
        {text && <EmptyDescription>{text}</EmptyDescription>}
      </EmptyHeader>
      {children && <EmptyContent className="flex-row justify-center">{children}</EmptyContent>}
    </Empty>
  )
}

// ---- doing ----

/** Runs what a press asked; a refusal shows as a toast with Playwright's or Renshi's words. */
export function act(work: () => Promise<unknown> | unknown, failed = 'That did not work'): void {
  Promise.resolve()
    .then(work)
    .catch((error: unknown) => toast.error(failed, { description: error instanceof Error ? error.message : String(error) }))
}

/**
 * Puts an item in the message box of the chat on screen. Without one, says where to go. The words of an ask go inside the
 * item for now: a page cannot write in the message box beside it (a seam for the framework, see the report).
 */
export function useAttach() {
  const chat = useChatOnScreen()
  return (item: AppItemData | Promise<AppItemData>, said = 'Attached to the message') =>
    act(async () => {
      if (!chat) {
        toast('Open a chat to attach it', { description: 'It goes into the message box of the chat on screen.' })
        return
      }
      attachToChat(await item)
      toast.success(said)
    }, 'It could not be attached')
}

/** The width of an element, followed: the pages change their layout under 500 px and beside a wide pane. */
export function useWidth(): [(node: HTMLElement | null) => void, number] {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!node) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])
  return [setNode, width]
}

/** Under this width the lists drop their tags and the buttons their words. */
export const NARROW = 500
