import { useMemo, type ReactNode } from 'react'
import { Button } from '@renshi/design/components/button'
import { HIGHLIGHT_LIMIT } from '@/components/CodeLines'
import { useHighlightedCode } from '@/hooks/use-highlighted-code'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { languageFor } from '@/lib/workspace'
import { compareRows, type ComparedLine, type ComparedRow } from './compare'
import type { Writer } from './open-files'
import { theirsLabel } from './strip'

/**
 * The file as it is on disk and as the user edited it, side by side in their source, matching lines on one row. A line
 * the agent (or another app) changed is tinted in the agent's colour in both columns, one the user changed in blue.
 */
export function CompareView({ name, base, theirs, mine, by, at, onUseTheirs, onKeepMine }: {
  name: string
  base: string
  theirs: string
  mine: string
  by: Writer
  /** When theirs was found. */
  at: number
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
  const language = Math.max(theirs.length, mine.length) > HIGHLIGHT_LIMIT ? 'text' : languageFor(name)
  const theirLines = useHighlightedCode(theirs, language)
  const myLines = useHighlightedCode(mine, language)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid shrink-0 grid-cols-2 border-b text-xs">
        <Head title={by === 'agent' ? 'The agent’s' : 'Theirs'} note={`on disk, ${relativeTime(at)}`} action={theirsLabel(by)} onAction={onUseTheirs} />
        <Head title="Yours" note="not saved" action="Keep mine" onAction={onKeepMine} className="border-l" />
      </div>
      <div tabIndex={0} role="group" aria-label="Both versions" className="min-h-0 flex-1 overflow-y-auto outline-none">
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
    <div className={cn('flex min-w-0', line?.by && TINTS[line.by], className)}>
      <span className="w-13 shrink-0 pr-4 text-right text-muted-foreground/60 select-none">{line?.number}</span>
      <span className="min-w-0 flex-1 pr-4 wrap-break-word whitespace-pre-wrap">{text}</span>
    </div>
  )
}
