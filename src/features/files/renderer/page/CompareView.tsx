import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { HIGHLIGHT_LIMIT } from '@/components/CodeLines'
import { ToolbarButton } from '@/components/ToolbarButton'
import { flash } from '@/lib/flash'
import { useHighlightedCode } from '@/hooks/use-highlighted-code'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { languageFor } from '@/lib/workspace'
import { compareRows, differences, type ComparedLine, type ComparedRow } from './compare'
import type { Writer } from './open-files'
import { theirsLabel } from './strip'

/**
 * The file as it is on disk and as the user edited it, side by side in their source, matching lines on one row. A line
 * the agent (or another app) changed is tinted in the agent's colour in both columns, one the user changed in blue. It
 * opens on the first difference, with the keyboard; "1 of 3" and the way to the others go to `slot`, in the strip.
 */
export function CompareView({ name, base, theirs, mine, by, at, slot, onUseTheirs, onKeepMine }: {
  name: string
  base: string
  theirs: string
  mine: string
  by: Writer
  /** When theirs was found. */
  at: number
  slot: HTMLElement | null
  onUseTheirs: () => void
  onKeepMine: () => void
}) {
  const rows = useMemo(
    (): ComparedRow[] =>
      compareRows(base, theirs, mine) ??
      // Too different to match: each in its own lines.
      Array.from({ length: Math.max(theirs.split('\n').length, mine.split('\n').length) }, (_, i) => ({
        ...(i < theirs.split('\n').length && { theirs: { number: i + 1 } }),
        ...(i < mine.split('\n').length && { mine: { number: i + 1 } })
      })),
    [base, theirs, mine]
  )
  const changes = useMemo(() => differences(rows), [rows])
  const [shown, setShown] = useState(0)
  const index = Math.min(shown, changes.length - 1)
  const pane = useRef<HTMLDivElement>(null)
  const show = (next: number, lit = true) => {
    const lines = pane.current?.querySelectorAll<HTMLElement>('[data-line]')
    const change = changes[next]
    if (!lines || !change) return
    setShown(next)
    // Two cells a row. A long change starts near the top, a short one in the middle.
    lines[change.from * 2].scrollIntoView({ block: change.to - change.from > 10 ? 'start' : 'center' })
    if (lit) for (let i = change.from * 2; i < change.to * 2; i++) flash(lines[i], 'place')
  }
  const start = useRef(show)
  useEffect(() => {
    start.current = show
  })
  useEffect(() => {
    pane.current?.focus({ preventScroll: true })
    start.current(0, false)
  }, [])

  const language = Math.max(theirs.length, mine.length) > HIGHLIGHT_LIMIT ? 'text' : languageFor(name)
  const theirLines = useHighlightedCode(theirs, language)
  const myLines = useHighlightedCode(mine, language)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {slot &&
        changes.length > 0 &&
        createPortal(
          <>
            <span className="mr-1 text-muted-foreground tabular-nums">
              {index + 1} of {changes.length}
            </span>
            <ToolbarButton side="bottom" size="icon-xs" tooltip="Previous difference" aria-label="Previous difference" disabled={index === 0} onClick={() => show(index - 1)}>
              <ChevronUpIcon />
            </ToolbarButton>
            <ToolbarButton side="bottom" size="icon-xs" tooltip="Next difference" aria-label="Next difference" disabled={index === changes.length - 1} onClick={() => show(index + 1)}>
              <ChevronDownIcon />
            </ToolbarButton>
          </>,
          slot
        )}
      <div className="grid shrink-0 grid-cols-2 border-b text-xs">
        <Head title={by === 'agent' ? 'The agent’s' : 'Theirs'} note={`on disk, ${relativeTime(at)}`} action={theirsLabel(by)} onAction={onUseTheirs} />
        <Head title="Yours" note="not saved" action="Keep mine" onAction={onKeepMine} className="border-l" />
      </div>
      <div ref={pane} tabIndex={0} role="group" aria-label="Both versions" className="min-h-0 flex-1 overflow-y-auto outline-none">
        <div className="grid min-h-full grid-cols-2 content-start py-1 font-mono text-xs/5">
          {rows.map((row, i) => (
            <div key={i} className="contents">
              <Line line={row.theirs} text={row.theirs && theirLines[row.theirs.number - 1]} />
              <Line line={row.mine} text={row.mine && myLines[row.mine.number - 1]} className="border-l" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function Head({ title, note, action, onAction, className }: { title: string; note: string; action: string; onAction: () => void; className?: string }) {
  return (
    <div className={cn('flex h-9 min-w-0 items-center gap-2 pr-2 pl-4', className)}>
      <span className="shrink-0 font-medium">{title}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{note}</span>
      <Button variant="outline" size="xs" onClick={onAction}>
        {action}
      </Button>
    </div>
  )
}

const TINTS = { theirs: 'bg-agent/14', mine: 'bg-info/14' }

function Line({ line, text, className }: { line?: ComparedLine; text: ReactNode; className?: string }) {
  return (
    <div data-line="" className={cn('flex min-w-0', line?.by && TINTS[line.by], className)}>
      <span className="w-13 shrink-0 pr-4 text-right text-muted-foreground/60 select-none">{line?.number}</span>
      <span className="min-w-0 flex-1 pr-4 wrap-break-word whitespace-pre-wrap">{text}</span>
    </div>
  )
}
