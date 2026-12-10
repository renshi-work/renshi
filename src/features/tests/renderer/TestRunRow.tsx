import { useState } from 'react'
import { ChevronRightIcon, PaperclipIcon, RotateCcwIcon } from 'lucide-react'
import type { TestBatch, TestRun } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
import { TestProjectRow } from './TestProjectRow'
import { TestResultDetails } from './TestResultDetails'
import { TestStatusIcon } from './TestStatusIcon'
import { displayTitle, errorSummary, formatTestDuration, runCrumbs, runDuration } from './lib'
import { cn } from '@/lib/utils'

/**
 * A test case in the batch tree: its verdict, title and time, and under it one row per Playwright
 * project (Chromium, Firefox…) that opens on the evidence. With a single project the case opens on
 * the evidence directly. Re-run and Send to agent show on hover.
 */
export function TestRunRow({
  sessionId,
  batch,
  run,
  defaultOpen,
  busy,
  onRerun,
  onAttach,
  onOpenFile,
  onError
}: {
  sessionId: string
  batch: TestBatch
  run: TestRun
  defaultOpen: boolean
  /** A batch is running: nothing else can start. */
  busy: boolean
  onRerun: () => void
  onAttach: () => void
  onOpenFile: (file: string) => void
  onError: (message: string) => void
}) {
  const [open, setOpen] = useState(defaultOpen)
  const failed = run.status === 'failed'
  const projects = run.results.filter((r) => r.project)
  const single = projects.length === 0 ? run.results[0] : undefined
  const expandable = projects.length > 0 || !!(single && (single.errors.length || single.attachments.length))
  const summary = failed && projects.length === 0 ? errorSummary(run) : ''
  const duration = runDuration(run)
  const title = displayTitle(run)
  const crumbs = runCrumbs(run)

  return (
    <Collapsible open={open && expandable} onOpenChange={setOpen} className="group/run flex flex-col">
      <div className={cn('flex h-8 items-center gap-1 rounded-md pr-1 pl-1.5 hover:bg-muted/50', open && expandable && 'bg-muted/30')}>
        <CollapsibleTrigger asChild disabled={!expandable}>
          <button
            type="button"
            className="flex h-full min-w-0 flex-1 cursor-default items-center gap-2 rounded-sm text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && expandable && 'rotate-90', !expandable && 'invisible')} />
            <TestStatusIcon status={run.status} />
            <span className="min-w-0 flex-1 truncate" title={[...crumbs, title].join(' › ')}>
              {crumbs.length > 0 && <span className="text-muted-foreground">{crumbs.join(' › ')} › </span>}
              <span className={cn(failed && 'font-medium')}>{title}</span>
            </span>
            {run.results.some((r) => r.retry > 0) && <Badge variant="warning">Retried</Badge>}
            {duration > 0 && <span className="shrink-0 text-muted-foreground tabular-nums">{formatTestDuration(duration)}</span>}
          </button>
        </CollapsibleTrigger>
        <span className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within/run:opacity-100 group-hover/run:opacity-100">
          <Button variant="ghost" size="icon-xs" title={busy ? 'Wait for the running batch to finish' : 'Run this test again'} aria-label="Run again" disabled={busy} onClick={onRerun}>
            <RotateCcwIcon />
          </Button>
          <Button variant="ghost" size="icon-xs" title="Send this test and its result to the agent" aria-label="Send to agent" onClick={onAttach}>
            <PaperclipIcon />
          </Button>
        </span>
      </div>
      {summary && <p className="truncate pr-2 pb-1 pl-12 font-mono text-xs text-destructive">{summary}</p>}
      <CollapsibleContent className="ml-5 border-l pl-2">
        {projects.length > 0 ? (
          <div className="flex flex-col py-0.5">
            {projects.map((result) => (
              <TestProjectRow
                key={result.project}
                sessionId={sessionId}
                batch={batch}
                result={result}
                defaultOpen={result.outcome === 'unexpected'}
                onOpenFile={onOpenFile}
                onError={onError}
              />
            ))}
          </div>
        ) : (
          single && (
            <div className="py-2 pr-1 pl-5">
              <TestResultDetails sessionId={sessionId} batch={batch} result={single} showProject={false} onOpenFile={onOpenFile} onError={onError} />
            </div>
          )
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
