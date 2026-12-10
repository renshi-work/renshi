import type { TestBatch } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Spinner } from '@renshi/design/components/spinner'
import { BATCH_STATUS_LABELS, batchVariant, finishedRuns } from './lib'

/** A batch's verdict as a badge, or how far it is while it runs. */
export function TestBatchBadge({ batch }: { batch: TestBatch }) {
  if (batch.status !== 'running') return <Badge variant={batchVariant(batch.status)}>{BATCH_STATUS_LABELS[batch.status]}</Badge>
  return (
    <Badge variant="secondary">
      <Spinner data-icon="inline-start" />
      {finishedRuns(batch)}/{batch.runs.length}
    </Badge>
  )
}
