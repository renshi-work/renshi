import { useMemo } from 'react'
import { TriangleAlertIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { selectItem, type TabSession, type WorkspaceTabContext, type WorkspaceTabEntry, type WorkspaceTabPanelProps } from '@/workspace/tab-entry'
import { useProjects } from '@/hooks/use-projects'
import { useSettings } from '@/hooks/use-settings'
import { testingDownIn } from '@/lib/testing-app'
import { isTestBatch } from '../shared'
import { TestBatchesPanel } from './TestBatchesPanel'
import { TestCasesPanel } from './TestCasesPanel'

function useBatches(ctx: WorkspaceTabContext) {
  const artifacts = ctx.data.artifacts
  return useMemo(() => artifacts.filter(isTestBatch), [artifacts])
}

/** Says why these tabs are back: the Testing app, which took their place, cannot start in this project. */
function StandIn({ ctx }: { ctx: WorkspaceTabContext }) {
  const { apps } = useSettings()
  const project = ctx.data.meta.project
  const why = testingDownIn(apps, project, useProjects().find((p) => p.path === project))
  if (!why) return null
  return (
    <Alert className="m-3 w-auto">
      <TriangleAlertIcon />
      <AlertTitle>Testing could not start</AlertTitle>
      <AlertDescription>
        <span>These are the test tabs of before, back until it starts again. Its Tools tab says what went wrong: {why}</span>
      </AlertDescription>
    </Alert>
  )
}

function TestCasesTab({ ctx }: WorkspaceTabPanelProps) {
  const batches = useBatches(ctx)
  return (
    <>
      <StandIn ctx={ctx} />
      <div className="flex min-h-0 flex-1">
        <TestCasesPanel
          sessionId={ctx.data.meta.id}
          chatId={ctx.chat.id}
          batches={batches}
          onOpenFile={(file) => ctx.reveal('files', { id: file })}
          onShowBatch={(id) => ctx.reveal('batches', { id })}
        />
      </div>
    </>
  )
}

function TestBatchesTab({ ctx, selection, onSelect }: WorkspaceTabPanelProps) {
  const batches = useBatches(ctx)
  return (
    <>
      <StandIn ctx={ctx} />
      <div className="flex min-h-0 flex-1">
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
      </div>
    </>
  )
}

/**
 * The test tabs exist where the session's folder has a Playwright config (the project folder's while it is a draft:
 * its folder may not exist yet), and wherever batches were run before, only while they stand in for the Testing app,
 * which took their place: where it is installed and cannot start (`testingDownIn`), until they go.
 */
const hasTests = ({ data, project, apps }: TabSession) =>
  !!testingDownIn(apps, data.meta.project, project) && (!!(data.meta.draft ? project?.tests : data.meta.tests) || data.artifacts.some(isTestBatch))

/** The Test Cases tab: the suite Playwright lists in the session's folder, to run or attach. */
export const testCasesTab: WorkspaceTabEntry<WorkspaceTabContext, 'tests'> = { id: 'tests', available: hasTests, column: true, Panel: TestCasesTab }

/** The Test Results tab: the session's test batches, the running one live. */
export const testBatchesTab: WorkspaceTabEntry<WorkspaceTabContext, 'batches'> = {
  id: 'batches',
  available: hasTests,
  column: true,
  Panel: TestBatchesTab,
  select: selectItem
}
