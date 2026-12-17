import { FlaskConicalIcon, ListChecksIcon } from 'lucide-react'
import type { TestBatch, TestCaseSelection } from '../shared'
import type { OpenAction, OpenContext, RendererKind } from '@/attachables/kind'
import { readProjects } from '@/hooks/use-projects'
import { readSettings } from '@/hooks/use-settings'
import { openTakenOverPage } from '../../apps/renderer'
import { TESTING_APP, testingCannotStart, testingDown } from '../../apps/shared'
import { CaptureAttachmentDetails } from '@/chat/composer/CaptureAttachmentDetails'
import { batchSummary, isImage, testTitlePath } from './lib'

function BatchIcon({ className }: { className?: string }) {
  return <FlaskConicalIcon className={className} />
}

function CasesIcon({ className }: { className?: string }) {
  return <ListChecksIcon className={className} />
}

/**
 * Where a pill of before the Testing app opens: in its tab while the built-in tabs stand in for Testing (installed there,
 * and it cannot start); else in Testing, at the page Testing has for it (it lists these too), or the tab saying it is not
 * installed. Testing's paths are its `paths.ts`'.
 */
function openOld(path: string, kept: string, { sessionId, project }: OpenContext): OpenAction {
  if (testingDown(readSettings().apps, project, readProjects().find((p) => p.path === project))) return 'reveal'
  return () => openTakenOverPage(sessionId, { app: TESTING_APP, appName: 'Testing', path, kept })
}

/** The tab a pill says it opens in: Testing's, or the old one while it stands in (its pills are of the session on screen). */
const openedIn = (old: string) => (testingCannotStart(readSettings().apps) ? old : 'Testing')

/** A test batch, as the renderer shows it: its pill opens it in Testing (or Test Results, while it stands in). */
export const testBatchRendererKind: RendererKind<TestBatch> = {
  label: 'Test batch',
  icon: FlaskConicalIcon,
  tabLabel: () => openedIn('Test Results'),
  summary: batchSummary,
  // The screenshot of the first failure, when Playwright took one.
  thumbnail: (a) => a.runs.flatMap((r) => (r.status === 'failed' ? r.results : [])).flatMap((r) => r.attachments).find((x) => isImage(x.contentType))?.path,
  reveal: (a) => ({ tab: 'batches', item: { id: a.id } }),
  open: (a, ctx) => openOld(`/batches/${a.number}`, `Batch ${a.number}`, ctx),
  mention: () => 'Tests',
  paperclip: () => 'Captures',
  pill: { Icon: BatchIcon, Details: CaptureAttachmentDetails }
}

/** Test cases handed to the agent: their pill opens Testing's test cases (or Test Cases, while it stands in). */
export const testCasesRendererKind: RendererKind<TestCaseSelection> = {
  label: 'Test cases',
  icon: ListChecksIcon,
  tabLabel: () => openedIn('Test Cases'),
  summary: (a) => a.cases.map(({ test, run }) => `${testTitlePath(test)}${run ? ` (${run.status})` : ''}`).join(', '),
  reveal: () => ({ tab: 'tests' }),
  open: (a, ctx) => openOld('/cases', a.cases.length === 1 ? a.cases[0].test.title : `${a.cases.length} test cases`, ctx),
  // Made for one message: offered (to take it off) only while attached.
  paperclip: (_a, { attached }) => (attached ? 'Captures' : null),
  pill: { Icon: CasesIcon, Details: CaptureAttachmentDetails }
}
