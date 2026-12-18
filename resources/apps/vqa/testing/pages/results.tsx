import { useMemo, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { draggable, mcp, useData, useViewState } from '@renshi/app'
import { Button, cn } from '@renshi/ui'
import { PlayIcon, SearchXIcon } from 'lucide-react'
import { batchPath } from '../paths'
import type { BatchRow } from '../types'
import { batchSummary } from '../words'
import { useBatchActions, useRun } from './batch-actions'
import { FilterBar, SearchField, type FilterDef } from './filters'
import { BatchBar, NARROW, Said, SidesBar, Sign, useWidth, WithMenu } from './parts'
import { batchMeta } from './when'

/** From this many batches, search and + Filter come above the list. */
const SEARCH_FROM = 10

type ResultFilter = 'failed' | 'passed' | 'stopped'
const ENDED: Record<ResultFilter, BatchRow['status'][]> = { failed: ['failed', 'not-started', 'timed-out', 'interrupted'], passed: ['passed'], stopped: ['stopped'] }
const resultOf = (b: BatchRow): ResultFilter | undefined => (Object.keys(ENDED) as ResultFilter[]).find((k) => ENDED[k].includes(b.status))

/** Results: the session's batches, the newest first. A click opens one, a right-click does the rest. */
export function ResultsPage() {
  const navigate = useNavigate()
  const run = useRun()
  const batches = useData(() => mcp.tests.list_test_batches({}), [])
  const actions = useBatchActions()
  const [measure, width] = useWidth()
  const narrow = width > 0 && width < NARROW
  const [query, setQuery] = useViewState('batchQuery', '')
  const [chosen, setChosen] = useViewState<Record<string, string[]>>('batchFilters', {})
  const all = batches.data ?? []

  const defs = useMemo<FilterDef[]>(() => {
    const count = (pick: (b: BatchRow) => string | undefined) => {
      const counts = new Map<string, number>()
      for (const b of all) {
        const v = pick(b)
        if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
      }
      return counts
    }
    const results = count(resultOf)
    const by = count((b) => b.startedBy)
    const where = count((b) => b.environment?.name)
    return [
      {
        name: 'result',
        label: 'Result',
        values: [
          { value: 'failed', label: 'Failed', count: results.get('failed') ?? 0, icon: <Sign verdict="failed" /> },
          { value: 'passed', label: 'Passed', count: results.get('passed') ?? 0, icon: <Sign verdict="passed" /> },
          { value: 'stopped', label: 'Stopped', count: results.get('stopped') ?? 0, icon: <Sign verdict="skipped" /> }
        ]
      },
      { name: 'by', label: 'Run by', values: [{ value: 'person', label: 'You', count: by.get('person') ?? 0 }, { value: 'agent', label: 'The agent', count: by.get('agent') ?? 0 }] },
      ...(where.size ? [{ name: 'environment', label: 'Environment', values: [...where].map(([value, n]) => ({ value, label: value, count: n })) }] : [])
    ]
  }, [all])

  const shown = all.filter((b) => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const hay = `batch ${b.number} ${b.name} ${batchSummary(b)} ${b.environment?.name ?? ''}`.toLowerCase()
    if (!words.every((w) => hay.includes(w))) return false
    if (chosen.result?.length && !chosen.result.includes(resultOf(b) ?? '')) return false
    if (chosen.by?.length && !chosen.by.includes(b.startedBy)) return false
    if (chosen.environment?.length && !chosen.environment.includes(b.environment?.name ?? '')) return false
    return true
  })
  const filtered = !!query.trim() || Object.values(chosen).some((v) => v.length)

  if (batches.error && !batches.data) return (
      <Page>
        <Said title="Testing could not read the batches" text={batches.error} />
      </Page>
    )
  if (!batches.data) return <Page />
  if (!all.length) {
    return (
      <Page>
        <Said icon={<PlayIcon />} title="No batches yet" text="Each time tests run, the batch is listed here.">
          <Button size="sm" onClick={() => run({})}>
            <PlayIcon />
            Run all
          </Button>
        </Said>
      </Page>
    )
  }
  return (
    <div ref={measure} className="flex h-full flex-col">
      <SidesBar />
      {(all.length > SEARCH_FROM || filtered) && (
        <div className={cn('flex shrink-0 items-center gap-1.5 border-b px-3 py-2', narrow && 'flex-wrap')}>
          <SearchField value={query} onChange={setQuery} placeholder="Search batches" />
          <FilterBar
            defs={defs}
            chosen={chosen}
            onChange={(name, values) => setChosen({ ...chosen, [name]: values })}
            chip={(name, values) => {
              const label = defs.find((d) => d.name === name)?.values.find((v) => v.value === values[0])?.label ?? values[0]
              return values.length > 1 ? `${label} +${values.length - 1}` : label
            }}
          />
        </div>
      )}
      {shown.length ? (
        <div role="list" aria-label="Batches" className="min-h-0 flex-1 overflow-y-auto">
          {shown.map((b) => (
            <WithMenu key={b.id} actions={actions.actionsOf(b)}>
              <div
                role="listitem"
                tabIndex={0}
                onClick={() => navigate(batchPath(b.number))}
                onKeyDown={(e) => e.key === 'Enter' && navigate(batchPath(b.number))}
                {...(b.old ? {} : batchDrag(b))}
                className="flex cursor-default items-center gap-4 border-b px-3 py-2.5 outline-none hover:bg-muted/60 focus-visible:bg-muted"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-baseline gap-1.5 text-sm">
                    <span className="shrink-0 font-medium">Batch {b.number}</span>
                    <span className="truncate text-muted-foreground">{b.name}</span>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{batchMeta(b)}</span>
                </div>
                <BatchEnd b={b} className={narrow ? 'w-32' : 'w-36'} />
              </div>
            </WithMenu>
          ))}
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <Said icon={<SearchXIcon />} title="No batch matches">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setQuery('')
                setChosen({})
              }}
            >
              Clear search and filters
            </Button>
          </Said>
        </div>
      )}
      {actions.dialog}
    </div>
  )
}

function Page({ children }: { children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <SidesBar />
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  )
}

/** A batch dragged onto the chat: read whole when it is dropped. */
function batchDrag(b: BatchRow) {
  const item = { title: `Batch ${b.number}`, kind: 'Batch', meta: batchSummary(b), text: `Test batch ${b.number} of this session (${b.name}): ${batchSummary(b)}. read_test_batch has it whole.`, path: batchPath(b.number) }
  return draggable(item)
}

/** How a batch went, and its bar: red words when something failed. */
export function BatchEnd({ b, className }: { b: BatchRow; className?: string }) {
  const bad = b.counts.failed > 0 && b.status !== 'running'
  return (
    <div className={cn('flex shrink-0 flex-col gap-1.5', className)}>
      <span className={cn('truncate text-xs', bad ? 'text-destructive' : b.status === 'waiting' || b.status === 'stopped' || b.status === 'not-started' ? 'text-muted-foreground' : '')}>{batchSummary(b)}</span>
      <BatchBar counts={b.counts} status={b.status} />
    </div>
  )
}
