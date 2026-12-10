import { useState } from 'react'
import { FlaskConicalIcon, ListChecksIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { TestBatch } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { DeleteArtifactDialog } from '@/workspace/list-tab/DeleteArtifactDialog'
import { ListDetail } from '@/workspace/list-tab/ListDetail'
import { ListRow } from '@/workspace/list-tab/ListRow'
import { TestBatchBadge } from './TestBatchBadge'
import { TestBatchBar } from './TestBatchBar'
import { TestBatchView } from './TestBatchView'
import { ARTIFACT_DRAG_TYPE, attachableTime } from '@/lib/artifacts'
import { errorMessage } from '@/lib/errors'
import { RUN_STATUS_LABELS, runCounts } from './lib'
import { attachablesClient } from '@/lib/clients'


/**
 * The session's test batches, newest first, and the selected one in full, in the shell the other
 * list tabs share (ListDetail).
 */
export function TestBatchesPanel({
  sessionId,
  chatId,
  batches,
  attached,
  sent,
  selected,
  onSelect,
  onOpenFile,
  onShowTests
}: {
  sessionId: string
  /** The chat whose next message attachments go to, and whose browser opens links. */
  chatId: ChatId
  batches: TestBatch[]
  /** Attachable ids going out with the next message. */
  attached: string[]
  /** Attachable ids already sent with a message. */
  sent: Set<string>
  selected: string | null
  onSelect: (id: string | null) => void
  onOpenFile: (file: string) => void
  /** Shows the Test Cases tab, where runs start. */
  onShowTests: () => void
}) {
  const [deleting, setDeleting] = useState<TestBatch | null>(null)
  const [error, setError] = useState('')

  if (!batches.length) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FlaskConicalIcon />
          </EmptyMedia>
          <EmptyTitle>No test results yet</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={onShowTests}>
            <ListChecksIcon data-icon="inline-start" />
            Pick tests to run
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  const busy = batches.some((b) => b.status === 'running')

  return (
    <>
      <ListDetail
        items={[...batches].sort((a, b) => b.number - a.number)}
        selected={selected}
        onSelect={onSelect}
        error={error}
        renderRow={(b, row) => <BatchRow key={b.id} batch={b} state={attached.includes(b.id) ? 'attached' : sent.has(b.id) ? 'sent' : null} {...row} />}
        renderDetail={(b, { onBack }) => (
          <TestBatchView
            key={b.id}
            sessionId={sessionId}
            chatId={chatId}
            batch={b}
            attached={attached.includes(b.id)}
            sent={sent.has(b.id)}
            busy={busy && b.status !== 'running'}
            onOpenFile={onOpenFile}
            onShowBatch={onSelect}
            onBack={onBack}
            onDelete={() => setDeleting(b)}
          />
        )}
      />
      <DeleteArtifactDialog
        artifact={deleting}
        noun="test batch"
        onClose={() => setDeleting(null)}
        onDelete={(b) => {
          setDeleting(null)
          setError('')
          if (b.id === selected) onSelect(null)
          void attachablesClient.delete(sessionId, b.id).catch((err) => setError(errorMessage(err)))
        }}
      />
    </>
  )
}

/**
 * One batch in the list: its number and verdict, a bar of the results, then the counts that matter
 * in color, the environment, "Agent" when the agent started it (run_tests) and the time.
 */
function BatchRow({
  batch,
  active,
  stacked,
  state,
  onSelect
}: {
  batch: TestBatch
  active: boolean
  stacked: boolean
  state: 'attached' | 'sent' | null
  onSelect: () => void
}) {
  const counts = runCounts(batch)
  const ran = counts.failed + counts.flaky + counts.passed
  return (
    <ListRow
      dragType={ARTIFACT_DRAG_TYPE}
      dragId={batch.id}
      title={`Batch #${batch.number}`}
      state={state}
      badges={<TestBatchBadge batch={batch} />}
      facts={
        <>
          {counts.failed > 0 && <span className="shrink-0 text-destructive">{counts.failed} failed</span>}
          {counts.flaky > 0 && <span className="shrink-0 text-warning">{counts.flaky} flaky</span>}
          {counts.passed > 0 && <span className="shrink-0">{counts.passed} passed</span>}
          {ran === 0 && (
            <span className="shrink-0">{batch.runs.length ? `${batch.runs.length} ${RUN_STATUS_LABELS[batch.runs[0].status].toLowerCase()}` : 'No tests'}</span>
          )}
          {batch.environment && <span className="truncate">· {batch.environment}</span>}
          {batch.byAgent && <span className="shrink-0">· Agent</span>}
        </>
      }
      time={attachableTime(batch)}
      active={active}
      stacked={stacked}
      onSelect={onSelect}
    >
      <TestBatchBar batch={batch} />
    </ListRow>
  )
}
