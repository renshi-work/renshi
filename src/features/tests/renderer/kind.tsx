import { FlaskConicalIcon, ListChecksIcon } from 'lucide-react'
import type { TestBatch, TestCaseSelection } from '../shared'
import type { RendererKind } from '@/attachables/kind'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'
import { batchSummary, isImage, testTitlePath } from './lib'

function BatchIcon({ className }: { className?: string }) {
  return <FlaskConicalIcon className={className} />
}

function CasesIcon({ className }: { className?: string }) {
  return <ListChecksIcon className={className} />
}

/** A test batch, as the renderer shows it: its pill opens it in Test Results. */
export const testBatchRendererKind: RendererKind<TestBatch> = {
  label: 'Test batch',
  icon: FlaskConicalIcon,
  tabLabel: () => 'Test Results',
  summary: batchSummary,
  // The screenshot of the first failure, when Playwright took one.
  thumbnail: (a) => a.runs.flatMap((r) => (r.status === 'failed' ? r.results : [])).flatMap((r) => r.attachments).find((x) => isImage(x.contentType))?.path,
  reveal: (a) => ({ tab: 'batches', item: { id: a.id } }),
  mention: () => 'Tests',
  paperclip: () => 'Captures',
  pill: { Icon: BatchIcon, Details: CaptureAttachmentDetails }
}

/** Test cases handed to the agent: their pill opens Test Cases. */
export const testCasesRendererKind: RendererKind<TestCaseSelection> = {
  label: 'Test cases',
  icon: ListChecksIcon,
  tabLabel: () => 'Test Cases',
  summary: (a) => a.cases.map(({ test, run }) => `${testTitlePath(test)}${run ? ` (${run.status})` : ''}`).join(', '),
  reveal: () => ({ tab: 'tests' }),
  // Made for one message: offered (to take it off) only while attached.
  paperclip: (_a, { attached }) => (attached ? 'Captures' : null),
  pill: { Icon: CasesIcon, Details: CaptureAttachmentDetails }
}
