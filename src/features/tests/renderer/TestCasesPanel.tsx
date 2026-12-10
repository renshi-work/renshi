import { useEffect, useMemo, useState } from 'react'
import { ChevronRightIcon, FlaskConicalIcon, PaperclipIcon, PlayIcon, RefreshCwIcon, SearchIcon, SquareIcon, XIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import type { TestBatch, TestCatalog } from '../shared'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renshi/design/components/input-group'
import { Skeleton } from '@renshi/design/components/skeleton'
import { Spinner } from '@renshi/design/components/spinner'
import { TestCaseDetail } from './TestCaseDetail'
import { TestCaseFilterBadges } from './TestCaseFilterBadges'
import { TestCaseFilters } from './TestCaseFilters'
import { ListDetail } from '@/workspace/list-tab/ListDetail'
import { TestCaseList } from './TestCaseList'
import { errorMessage } from '@/lib/errors'
import {
  caseHistory,
  EMPTY_TEST_FILTERS,
  filterTests,
  finishedRuns,
  hasTestFilters,
  lastResultOf,
  latestResults,
  TEST_FILTER_KEYS,
  testFilterOptions,
  type TestFilters
} from './lib'
import { cn } from '@/lib/utils'
import { testsClient } from './client'

/**
 * The tests of the session's folder in the shell the list tabs share (ListDetail): the folder tree
 * in the rail with search and filters above it and Run / Attach for the ticked ones below, the open
 * test next to it.
 */
export function TestCasesPanel({
  sessionId,
  chatId,
  batches,
  onOpenFile,
  onShowBatch
}: {
  sessionId: string
  /** The chat whose next message attachments go to, and whose browser opens links. */
  chatId: ChatId
  batches: TestBatch[]
  /** Shows a file of the session's folder in the Files tab. */
  onOpenFile: (file: string) => void
  /** Shows a batch in the Batches tab. */
  onShowBatch: (batchId: string) => void
}) {
  const [catalog, setCatalog] = useState<TestCatalog | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [filters, setFilters] = useState<TestFilters>(EMPTY_TEST_FILTERS)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [openId, setOpenId] = useState<string | null>(null)

  const load = (refresh: boolean) => {
    setLoading(true)
    setLoadError('')
    return testsClient
      .list(sessionId, refresh)
      .then((next) => {
        setCatalog(next)
        // Forget ticks on tests that are gone.
        setSelected((prev) => new Set(next.tests.filter((t) => prev.has(t.id)).map((t) => t.id)))
      })
      .catch((err) => setLoadError(errorMessage(err)))
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    let cancelled = false
    testsClient
      .list(sessionId)
      .then((next) => !cancelled && setCatalog(next))
      .catch((err) => !cancelled && setLoadError(errorMessage(err)))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [sessionId])

  const latest = useMemo(() => latestResults(batches), [batches])
  const running = batches.find((b) => b.status === 'running')
  const tests = useMemo(() => catalog?.tests ?? [], [catalog])
  const shown = useMemo(() => filterTests(tests, filters, latest), [tests, filters, latest])
  const filterOptions = useMemo(() => testFilterOptions(tests, latest), [tests, latest])
  // A folder filter needs a choice between folders; a tag filter, tags.
  const dimensions = TEST_FILTER_KEYS.filter((key) => key === 'results' || filterOptions[key].length > (key === 'folders' ? 1 : 0))

  const toggle = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
  const act = (action: Promise<unknown>) => {
    setError('')
    void action.catch((err) => setError(errorMessage(err)))
  }
  /** Empty runs the whole suite. */
  const run = (ids: string[]) =>
    act(
      testsClient.run(sessionId, ids).then((batch) => {
        setSelected(new Set())
        onShowBatch(batch.id)
      })
    )
  const attach = (ids: string[]) => act(testsClient.attach(chatId, ids).then(() => setSelected(new Set())))

  if (!catalog && loading) return <CatalogSkeleton />
  if (!catalog) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FlaskConicalIcon />
          </EmptyMedia>
          <EmptyTitle>Could not list the tests</EmptyTitle>
          <EmptyDescription className="max-w-md whitespace-pre-wrap">{loadError}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={() => void load(true)}>
            <RefreshCwIcon data-icon="inline-start" />
            Try again
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  const ids = [...selected]
  const shownIds = shown.map((t) => t.id)
  const narrowed = hasTestFilters(filters) || filters.query.trim() !== ''

  return (
    <ListDetail
      wide
      items={tests}
      selected={openId}
      onSelect={setOpenId}
      error={error || loadError}
      placeholder={
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FlaskConicalIcon />
            </EmptyMedia>
            <EmptyTitle>No test selected</EmptyTitle>
          </EmptyHeader>
        </Empty>
      }
      header={
        <>
          <div className="flex items-center gap-1 border-b p-2">
            <InputGroup className="h-7 min-w-0 flex-1">
              <InputGroupAddon>
                <SearchIcon />
              </InputGroupAddon>
              <InputGroupInput value={filters.query} onChange={(e) => setFilters({ ...filters, query: e.target.value })} placeholder="Search tests" />
            </InputGroup>
            <TestCaseFilters filters={filters} options={filterOptions} dimensions={dimensions} onChange={setFilters} />
            <Button variant="ghost" size="icon-sm" aria-label="Look for new tests" disabled={loading} onClick={() => void load(true)}>
              {loading ? <Spinner /> : <RefreshCwIcon />}
            </Button>
          </div>
          <TestCaseFilterBadges filters={filters} options={filterOptions} onChange={setFilters} />
          {catalog.errors.length > 0 && <ListingErrors errors={catalog.errors} />}
        </>
      }
      renderList={({ activeId }) =>
        tests.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FlaskConicalIcon />
              </EmptyMedia>
              <EmptyTitle>No tests yet</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : shown.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchIcon />
              </EmptyMedia>
              <EmptyTitle>No tests match</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" size="sm" onClick={() => setFilters(EMPTY_TEST_FILTERS)}>
                Clear filters
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <TestCaseList tests={shown} latest={latest} selected={selected} active={activeId} expandAll={narrowed} onOpen={setOpenId} onToggle={toggle} />
        )
      }
      // What a click on Run would run: the ticked tests, else the ones shown.
      footer={
        tests.length > 0 && (
          <div className="flex items-center gap-1 border-t p-2 text-xs">
            {selected.size > 0 ? (
              <Button variant="ghost" size="sm" className="min-w-0" onClick={() => setSelected(new Set())} aria-label="Clear the selection">
                <XIcon data-icon="inline-start" />
                <span className="truncate">{selected.size} selected</span>
              </Button>
            ) : (
              <span className="min-w-0 truncate px-1.5 text-muted-foreground tabular-nums">
                {shown.length === tests.length ? `${tests.length} test${tests.length === 1 ? '' : 's'}` : `${shown.length} of ${tests.length}`}
              </span>
            )}
            <div className="flex-1" />
            {selected.size > 0 && (
              <Button variant="outline" size="icon-sm" aria-label="Attach" onClick={() => attach(ids)}>
                <PaperclipIcon />
              </Button>
            )}
            {running ? (
              <Button variant="outline" size="sm" onClick={() => act(testsClient.stop(sessionId))}>
                <SquareIcon data-icon="inline-start" />
                Stop ({finishedRuns(running)}/{running.runs.length})
              </Button>
            ) : selected.size > 0 ? (
              <Button size="sm" onClick={() => run(ids)}>
                <PlayIcon data-icon="inline-start" />
                Run {selected.size}
              </Button>
            ) : (
              <Button size="sm" disabled={!shown.length} onClick={() => run(shownIds.length === tests.length ? [] : shownIds)}>
                <PlayIcon data-icon="inline-start" />
                {narrowed ? `Run ${shown.length}` : 'Run all'}
              </Button>
            )}
          </div>
        )
      }
      renderDetail={(test, { onBack }) => (
        <TestCaseDetail
          key={test.id}
          sessionId={sessionId}
          test={test}
          result={lastResultOf(test, latest)}
          history={caseHistory(batches, test.id)}
          busy={!!running}
          onBack={onBack}
          onRun={() => run([test.id])}
          onAttach={() => attach([test.id])}
          onOpenFile={onOpenFile}
          onShowBatch={onShowBatch}
        />
      )}
    />
  )
}

/** Playwright's errors while listing, folded: the words first, the details on demand. */
function ListingErrors({ errors }: { errors: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <Alert variant="destructive" className="m-2 w-auto">
      <AlertTitle>{errors.length === 1 ? 'One test file could not be read' : `${errors.length} problems while reading the test files`}</AlertTitle>
      <AlertDescription>
        <Collapsible open={open} onOpenChange={setOpen} className="flex flex-col gap-1">
          <CollapsibleTrigger asChild>
            <button type="button" className="flex cursor-default items-center gap-1 self-start text-xs font-medium outline-none hover:underline focus-visible:underline">
              <ChevronRightIcon className={cn('size-3.5 transition-transform', open && 'rotate-90')} />
              {open ? 'Hide details' : 'Show details'}
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="max-h-40 overflow-auto font-mono text-xs whitespace-pre-wrap">{errors.join('\n\n')}</pre>
          </CollapsibleContent>
        </Collapsible>
      </AlertDescription>
    </Alert>
  )
}

function CatalogSkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-2 p-3" aria-label="Listing the tests">
      <Skeleton className="h-7 w-full" />
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className={cn('h-5', i % 4 === 0 ? 'w-40' : 'ml-6 w-3/4')} />
      ))}
    </div>
  )
}
