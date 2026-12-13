import type { ReactNode } from 'react'
import { EyeIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Checkbox } from '@renshi/design/components/checkbox'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@renshi/design/components/hover-card'
import { cn } from '@/lib/utils'

/**
 * One row of "Include": its checkbox, its name, a one-line value or what it holds (`children`, when on), "Not included"
 * or `off` when off, and the eye whose card shows the full content (none without `content`: the screenshots have one each).
 */
export function ItemRow({
  id,
  label,
  on,
  onChange,
  value,
  children,
  off,
  content
}: {
  id: string
  label: string
  on: boolean
  onChange: (on: boolean) => void
  /** The one line shown while on (without `children`). */
  value?: ReactNode
  /** Shown instead of `value` while on (the screenshots, the chat's turns). */
  children?: ReactNode
  /** Shown instead of "Not included" while off, so the row keeps its height (the screenshots' placeholder). */
  off?: ReactNode
  /** The eye's card: the full content, rendered when it opens. Null: a disabled eye (nothing to show yet); omitted: no eye. */
  content?: (() => ReactNode) | null
}) {
  const body = on ? children : off
  const block = !!body
  return (
    <div className={cn('flex gap-2.5 px-3 py-2', block ? 'items-start' : 'items-center')}>
      <Checkbox id={`feedback-${id}`} checked={on} onCheckedChange={(v) => onChange(v === true)} className={cn(block && 'mt-0.5')} />
      <label htmlFor={`feedback-${id}`} className={cn('w-36 shrink-0 cursor-pointer text-sm font-medium', block && 'pt-px')}>
        {label}
      </label>
      <div className="min-w-0 flex-1">
        {body ?? <div className="truncate text-xs text-muted-foreground">{on ? value : 'Not included'}</div>}
      </div>
      {content !== undefined && <Eye label={label} content={on ? content : null} />}
    </div>
  )
}

/** Hover or focus shows the card; it stays open under the pointer, so a long log scrolls. */
export function Eye({ label, content }: { label: string; content: (() => ReactNode) | null }) {
  const button = (
    <Button variant="ghost" size="icon-xs" className="shrink-0 text-muted-foreground" aria-label={`See what’s sent: ${label}`} disabled={!content}>
      <EyeIcon />
    </Button>
  )
  if (!content) return button
  return (
    <HoverCard openDelay={120} closeDelay={200}>
      <HoverCardTrigger asChild>{button}</HoverCardTrigger>
      <HoverCardContent side="left" align="start" className="flex max-h-96 w-md flex-col gap-2 overflow-auto">
        <div className="text-xs font-medium">{label}</div>
        {content()}
      </HoverCardContent>
    </HoverCard>
  )
}

/** Text as it is sent: monospace, wrapped (its card or section scrolls). */
export function SentText({ text }: { text: string }) {
  return <pre className="font-mono text-xs whitespace-pre-wrap text-muted-foreground">{text}</pre>
}

/** A thumbnail's size in a row (a screenshot, the recording, a log's tile, Take another). */
export const TILE = 'h-16 w-28'

/** A row with pictures, while off: a thumbnail's place, so the row keeps its height. */
export function Absent({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className={cn(TILE, 'flex flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs text-muted-foreground')}>
      {icon}
      {children}
    </div>
  )
}
