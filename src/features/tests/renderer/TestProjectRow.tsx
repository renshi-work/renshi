import { useState } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import type { TestBatch, TestRunResult, TestRunStatus } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
import { TestResultDetails } from './TestResultDetails'
import { TestStatusIcon } from './TestStatusIcon'
import { formatTestDuration, projectLabel } from './lib'
import { cn } from '@/lib/utils'

/** The run status a project's result amounts to, for the icon. */
function resultStatus(result: TestRunResult): TestRunStatus {
  if (result.outcome === 'flaky') return 'flaky'
  if (result.outcome === 'skipped') return 'skipped'
  if (result.outcome === 'unexpected') return 'failed'
  return result.status === 'skipped' ? 'skipped' : 'passed'
}

/**
 * One Playwright project (Chromium, Firefox, WebKit…) under a test case in the batch tree: its
 * verdict and time, and on a click the evidence: error, screenshots, video, trace.
 */
export function TestProjectRow({
  sessionId,
  batch,
  result,
  defaultOpen,
  onOpenFile,
  onError
}: {
  sessionId: string
  batch: TestBatch
  result: TestRunResult
  defaultOpen: boolean
  onOpenFile: (file: string) => void
  onError: (message: string) => void
}) {
  const [open, setOpen] = useState(defaultOpen)
  const status = resultStatus(result)
  const expandable = result.errors.length > 0 || result.attachments.length > 0
  const firstError = result.errors[0]?.message.split('\n').find((l) => l.trim())?.trim()
  return (
    <Collapsible open={open && expandable} onOpenChange={setOpen}>
      <CollapsibleTrigger asChild disabled={!expandable}>
        <button
          type="button"
          className="flex h-7 w-full min-w-0 cursor-default items-center gap-2 rounded-md px-1.5 text-left text-xs outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:hover:bg-transparent"
        >
          <ChevronRightIcon className={cn('size-3 shrink-0 text-muted-foreground transition-transform', open && expandable && 'rotate-90', !expandable && 'invisible')} />
          <TestStatusIcon status={status} />
          <span className="shrink-0">{projectLabel(result.project) || 'Default project'}</span>
          {result.retry > 0 && <Badge variant="warning">Passed on retry {result.retry}</Badge>}
          {status === 'failed' && firstError && <span className="min-w-0 flex-1 truncate font-mono text-destructive">{firstError}</span>}
          <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">{formatTestDuration(result.durationMs)}</span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="py-2 pr-1 pl-7">
        <TestResultDetails sessionId={sessionId} batch={batch} result={result} showProject={false} onOpenFile={onOpenFile} onError={onError} />
      </CollapsibleContent>
    </Collapsible>
  )
}
