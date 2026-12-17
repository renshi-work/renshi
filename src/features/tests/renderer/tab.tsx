import { useMemo } from 'react'
import { selectItem, type TabSession, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import { isTestBatch } from '../shared'
import { TestBatchesPanel } from './TestBatchesPanel'
import { TestCasesPanel } from './TestCasesPanel'

function useBatches(ctx: WorkspaceTabContext) {
  const artifacts = ctx.data.artifacts
  return useMemo(() => artifacts.filter(isTestBatch), [artifacts])
}

function TestCasesTab({ ctx }: WorkspaceTabPanelProps) {
  const batches = useBatches(ctx)
  return (
    <TestCasesPanel
      sessionId={ctx.data.meta.id}
      chatId={ctx.chat.id}
      batches={batches}
      onOpenFile={(file) => ctx.reveal('files', { id: file })}
      onShowBatch={(id) => ctx.reveal('batches', { id })}
    />
  )
}

function TestBatchesTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps) {
  const batches = useBatches(ctx)
  return (
    <TestBatchesPanel
      sessionId={ctx.data.meta.id}
      chatId={ctx.chat.id}
      batches={batches}
      attached={ctx.attached}
      sent={ctx.sent}
      selected={selection.selected}
      onSelect={onSelect}
      onOpenFile={(file) => ctx.reveal('files', { id: file })}
      onShowTests={() => ctx.showTab('tests')}
    />
  )
}

/**
 * The test tabs exist where the session's folder has a Playwright config (the project folder's while it is a draft:
 * its folder may not exist yet), and wherever batches were run before.
 */
const hasTests = ({ data, project }: TabSession) => !!(data.meta.draft ? project?.tests : data.meta.tests) || data.artifacts.some(isTestBatch)

/** The Test Cases tab: the suite Playwright lists in the session's folder, to run or attach. */
export const testCasesTab: WorkspaceTabEntry<WorkspaceTabContext, 'tests'> = { id: 'tests', available: hasTests, Panel: TestCasesTab }

/** The Test Results tab: the session's test batches, the running one live. */
export const testBatchesTab: WorkspaceTabEntry<WorkspaceTabContext, 'batches'> = {
  id: 'batches',
  available: hasTests,
  Panel: TestBatchesTab,
  select: selectItem
}
