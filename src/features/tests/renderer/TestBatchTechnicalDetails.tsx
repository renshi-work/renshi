import type { TestBatch } from '../shared'
import { CopyField } from '@/components/CopyField'
import { DetailFacts } from '@/workspace/list-tab/DetailFacts'
import { TechnicalDetails } from '@/workspace/list-tab/TechnicalDetails'
import { TestBatchOutput } from './TestBatchOutput'

/**
 * What a developer needs to reproduce or debug the batch, folded away from the results: the command,
 * the config and folder, and Playwright's own output.
 */
export function TestBatchTechnicalDetails({ sessionId, batch, defaultOpen = false }: { sessionId: string; batch: TestBatch; defaultOpen?: boolean }) {
  return (
    <TechnicalDetails defaultOpen={defaultOpen}>
      <CopyField label="Command" value={batch.command} />
      <DetailFacts
        rows={[
          ['Config', <span key="config" className="font-mono break-all">{batch.config}</span>],
          ['Folder', <span key="dir" className="font-mono break-all">{batch.dir}</span>]
        ]}
      />
      <TestBatchOutput sessionId={sessionId} batch={batch} defaultOpen={batch.status === 'errored'} />
    </TechnicalDetails>
  )
}
