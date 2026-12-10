import { useState } from 'react'
import { CopyIcon, PlayIcon, RotateCcwIcon, SquareIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { TestBatch, TestBatchStatus, TestRunStatus } from '../shared'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { DetailBody } from '@/workspace/list-tab/DetailBody'
import { DetailHeader } from '@/workspace/list-tab/DetailHeader'
import { DetailSection } from '@/workspace/list-tab/DetailSection'
import { TestBatchBadge } from './TestBatchBadge'
import { TestBatchBar } from './TestBatchBar'
import { TestBatchTechnicalDetails } from './TestBatchTechnicalDetails'
import { TestRunRow } from './TestRunRow'
import { TestStatusIcon } from './TestStatusIcon'
import { attachableTime } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { batchDuration, batchHeadline, failedRuns, formatTestDuration } from './lib'
import { cn } from '@/lib/utils'
import { testsClient } from './client'
import { attachablesClient } from '@/lib/clients'


/** The icon next to the headline, by batch verdict. */
const HEADLINE_ICON: Record<TestBatchStatus, TestRunStatus> = {
  running: 'running',
  passed: 'passed',
  failed: 'failed',
  errored: 'flaky',
  stopped: 'skipped'
}

/**
 * One test batch: the verdict in a sentence and the actions on top, then the test cases as a tree
 * (case → Playwright project → evidence). With failures only those show at first; the rest is one
 * click away. The command, config and Playwright's output wait under "Technical details".
 */
export function TestBatchView({
  sessionId,
  chatId,
  batch,
  attached,
  sent,
  busy,
  onOpenFile,
  onShowBatch,
  onBack,
  onDelete
}: {
  sessionId: string
  /** The chat whose next message attachments go to, and whose browser opens links. */
  chatId: ChatId
  batch: TestBatch
  attached: boolean
  sent: boolean
  /** Another batch is running: nothing else can start. */
  busy: boolean
  onOpenFile: (file: string) => void
  onShowBatch: (batchId: string) => void
  /** Set when the list is hidden behind this view (narrow workspace): the header then names the batch. */
  onBack?: () => void
  onDelete: () => void
}) {
  const [error, setError] = useState('')
  const running = batch.status === 'running'
  const failed = failedRuns(batch)
  const wrong = batch.runs.filter((r) => r.status === 'failed' || r.status === 'flaky')
  const hidden = batch.runs.length - wrong.length
  // A finished batch with failures opens on them alone.
  const [onlyFailures, setOnlyFailures] = useState(() => !running && failed.length > 0 && hidden > 0)
  const shown = onlyFailures && hidden > 0 ? wrong : batch.runs

  const act = (action: Promise<unknown>) => {
    setError('')
    void action.catch((err) => setError(errorMessage(err)))
  }
  const rerun = (caseIds: string[]) => act(testsClient.run(sessionId, caseIds).then((next) => onShowBatch(next.id)))
  const duration = batch.finishedAt || running ? formatTestDuration(batchDuration(batch)) : ''

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      {/* The list row already says which batch this is: next to it the header gives the verdict.
          Without the list (narrow workspace) it names the batch and the verdict moves below. */}
      <DetailHeader
        onBack={onBack}
        icon={<TestStatusIcon status={HEADLINE_ICON[batch.status]} className="size-4" />}
        title={onBack ? `Batch #${batch.number}` : batchHeadline(batch)}
        badges={onBack && <TestBatchBadge batch={batch} />}
        sent={sent}
        facts={[!onBack && duration, attachableTime(batch), batch.environment, batch.byAgent && 'Run by the agent'].filter(Boolean).join(' · ')}
        actions={
          running ? (
            <Button variant="outline" size="sm" onClick={() => act(testsClient.stop(sessionId))}>
              <SquareIcon data-icon="inline-start" />
              Stop
            </Button>
          ) : (
            <>
              {failed.length > 0 && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => rerun(failed.map((r) => r.caseId))}>
                  <RotateCcwIcon data-icon="inline-start" />
                  Re-run failed
                </Button>
              )}
              <Button variant="outline" size="sm" disabled={busy} onClick={() => rerun(batch.selected ? batch.runs.map((r) => r.caseId) : [])}>
                <PlayIcon data-icon="inline-start" />
                Re-run
              </Button>
            </>
          )
        }
        attached={attached}
        onAttach={() => act(attachablesClient.attach(chatId, batch.id, !attached))}
        menu={[{ icon: CopyIcon, label: 'Copy command', onSelect: () => act(navigator.clipboard.writeText(batch.command)) }]}
        onReveal={() => act(attachablesClient.reveal(sessionId, batch.id))}
        onDelete={onDelete}
        deleteDisabled={running}
      />
      <DetailBody error={error}>
          {onBack && (
            <div className="flex flex-col gap-2 px-1.5">
              <div className="flex min-w-0 items-center gap-2">
                <TestStatusIcon status={HEADLINE_ICON[batch.status]} className="size-4" />
                <span className="truncate text-sm font-medium">{batchHeadline(batch)}</span>
                {duration && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{duration}</span>}
              </div>
              <TestBatchBar batch={batch} />
            </div>
          )}
          {batch.error && (
            <Alert variant={batch.status === 'stopped' ? 'default' : 'destructive'}>
              <AlertTitle>{batch.status === 'stopped' ? 'Stopped before the end' : 'The batch did not complete'}</AlertTitle>
              <AlertDescription>
                <pre className="max-h-48 overflow-auto font-mono text-xs whitespace-pre-wrap">{batch.error}</pre>
              </AlertDescription>
            </Alert>
          )}
          {batch.runs.length === 0 ? (
            <p className="px-1.5 text-xs text-muted-foreground">{running ? 'Waiting for Playwright to list the tests…' : 'No test ran in this batch.'}</p>
          ) : (
            <DetailSection title={shown.length === batch.runs.length ? 'Test cases' : 'Failing test cases'} count={shown.length}>
              {shown.map((run, i) => (
                <TestRunRow
                  key={run.caseId}
                  sessionId={sessionId}
                  batch={batch}
                  run={run}
                  // The first failures open right away.
                  defaultOpen={run.status === 'failed' && failed.indexOf(run) < 3 && i < 50}
                  busy={busy || running}
                  onRerun={() => rerun([run.caseId])}
                  onAttach={() => act(testsClient.attach(chatId, [run.caseId], batch.id))}
                  onOpenFile={onOpenFile}
                  onError={setError}
                />
              ))}
              {hidden > 0 && failed.length > 0 && (
                <Button variant="ghost" size="sm" className={cn('mt-1 self-start text-muted-foreground')} onClick={() => setOnlyFailures((v) => !v)}>
                  {onlyFailures ? `Show the other ${hidden} test${hidden === 1 ? '' : 's'}` : 'Show only the failures'}
                </Button>
              )}
            </DetailSection>
          )}
          <TestBatchTechnicalDetails sessionId={sessionId} batch={batch} defaultOpen={batch.status === 'errored'} />
      </DetailBody>
    </div>
  )
}
