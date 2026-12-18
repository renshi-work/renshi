import { useState, type ComponentProps } from 'react'
import { useNavigate, useParams } from 'react-router'
import { mcp, showInFiles, useData, useSession, useViewState } from '@renshi/app'
import { Button, cn, CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton, CodeBlockHeader, CodeBlockTitle, Skeleton } from '@renshi/ui'
import { ChevronRightIcon, PlayIcon, SparklesIcon, SquareIcon } from 'lucide-react'
import { batchPath } from '../paths'
import type { BatchView, ResultRow, Verdict } from '../types'
import { batchSummary, doneOf, resultLine } from '../words'
import { resultItem } from './ask'
import { server } from './api'
import { useBatchActions, useRun } from './batch-actions'
import { useFailureActions } from './cases'
import { act, BatchBar, MoreButton, NARROW, Said, Sign, UpBar, useAttach, useWidth, WithMenu, type Action } from './parts'
import { Rows } from './rows'
import { rowsOf, treeOf, type Row } from './tree'
import { batchMeta } from './when'

const ACTIVE: BatchView['status'][] = ['waiting', 'starting', 'running']
const ROW = 28

/** The batch of the path, read again while it runs. A batch that is not there shows Renshi's cover. */
function useBatch(number: number) {
  const changed = useSession()?.changed
  const batch = useData(() => server.batch(number), [number, changed])
  if (batch.error && /no batch/i.test(batch.error)) throw new Response(null, { status: 404 })
  return batch
}

/** The words over a batch's bar: how it went, or how far it is. */
export function batchHeadline(view: BatchView): string {
  if (view.status === 'running') return `${doneOf(view.counts)} of ${view.counts.total} done`
  if (view.status === 'not-started' && view.problem) return view.problem.headline
  return batchSummary(view)
}

/** One batch: how it went, what to do, the tests (the failed ones first, with their sentence). */
export function BatchPage() {
  const number = Number(useParams().batch)
  const navigate = useNavigate()
  const batch = useBatch(number)
  const actions = useBatchActions({ follow: true })
  const [measure, width] = useWidth()
  const narrow = width > 0 && width < NARROW
  const view = batch.data

  if (batch.error && !view) return <Said title="Testing could not read this batch" text={batch.error} />
  if (!view) return <Loading />
  const active = ACTIVE.includes(view.status)
  const bad = !active && (view.counts.failed > 0 || view.status === 'not-started')
  const others = view.counts.notRun
  const runAgain = view.status === 'stopped' && others ? { label: `Run the ${others} ${others === 1 ? 'other' : 'others'}`, run: () => actions.others(view) } : { label: view.status === 'not-started' ? 'Try again' : 'Run again', run: () => actions.again(view) }

  return (
    <div ref={measure} className="flex h-full flex-col">
      <UpBar to="/results" label="Results" />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex flex-col gap-2 px-4 pt-4 pb-3">
          <p className="flex items-baseline gap-1.5 text-sm">
            <span className="font-medium">Batch {view.number}</span>
            <span className="truncate text-muted-foreground">{view.name}</span>
          </p>
          <h1 className="text-xl font-semibold">{batchHeadline(view)}</h1>
          <BatchBar counts={view.counts} status={view.status} className="h-1.5" />
          <p className="text-xs text-muted-foreground">
            {view.status === 'waiting'
              ? [view.environment?.name, 'The tests start the app themselves, so batches take turns.'].filter(Boolean).join(' · ')
              : [batchMeta(view, true), view.changedSince && `${view.changedSince} ${view.changedSince === 1 ? 'file' : 'files'} changed since`].filter(Boolean).join(' · ')}
          </p>
          <div className="mt-1 flex items-center gap-2">
            {active ? (
              <Button variant="outline" size="sm" onClick={() => actions.stop(view)}>
                {view.status !== 'waiting' && <SquareIcon className="fill-current" />}
                {view.status === 'waiting' ? 'Cancel' : 'Stop'}
              </Button>
            ) : (
              <>
                {bad && (
                  <>
                    <Button size="sm" onClick={() => actions.ask(view, 'fix')}>
                      <SparklesIcon />
                      Ask the agent to fix
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => actions.ask(view, 'why')}>
                      Ask why
                    </Button>
                    <span className="flex-1" />
                  </>
                )}
                {!view.old && (
                  <Button variant={bad ? 'ghost' : 'outline'} size={narrow && bad ? 'icon-sm' : 'sm'} aria-label={runAgain.label} onClick={runAgain.run}>
                    <PlayIcon />
                    {!(narrow && bad) && runAgain.label}
                  </Button>
                )}
                <MoreButton actions={actions.actionsOf(view)} />
              </>
            )}
          </div>
          {view.status === 'not-started' && view.problem?.line && <p className="mt-2 text-sm">{view.problem.line}</p>}
          {view.status === 'not-started' && view.problem?.command && (
            <CodeBlock size="sm" className="mt-1">
              <CodeBlockContent>{view.problem.command}</CodeBlockContent>
            </CodeBlock>
          )}
        </div>
        <BatchTests view={view} onOpen={(test) => navigate(batchPath(view.number, test))} />
      </div>
      {actions.dialog}
    </div>
  )
}

function Loading() {
  return (
    <div className="flex h-full flex-col">
      <UpBar to="/results" label="Results" />
      <div className="flex flex-col gap-3 p-4">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-1.5 w-full" />
      </div>
    </div>
  )
}

/** The actions of a test of a batch: on its row's right-click menu, on its page's ⋯. */
export function useResultActions(view: Pick<BatchView, 'number' | 'environment'>) {
  const attach = useAttach()
  const failures = useFailureActions()
  const run = useRun()
  return (r: Pick<ResultRow, 'id' | 'verdict' | 'file' | 'line'>): Action[] => {
    const code: Action = { label: 'Show the code', run: () => act(() => showInFiles(r.file, { line: r.line })) }
    const again: Action = { label: 'Run again', run: () => run({ tests: [r.id], environment: view.environment?.id }, true) }
    const attachIt: Action = { label: 'Attach to the message', run: () => attach(mcp.tests.read_test_result({ batch: view.number, test: r.id }).then(resultItem)) }
    if (r.verdict === 'failed' || r.verdict === 'flaky') {
      const one = [{ batch: view.number, test: r.id }]
      return [
        { label: 'Ask the agent to fix', run: () => failures.ask('fix', one) },
        { label: 'Ask why', run: () => failures.ask('why', one) },
        { ...again, separated: true },
        attachIt,
        { label: 'Copy the error', run: () => failures.copyError(view.number, r.id), separated: true },
        code,
        { label: 'Open the trace', run: () => failures.trace(view.number, r.id) }
      ]
    }
    return [again, attachIt, { ...code, separated: true }]
  }
}

/** A part of a batch's list: "2 failed", "1 on its second try", "7 did not run", "6 passed", "1 skipped". */
interface Part {
  key: string
  label: string
  verdict: Verdict
  results: ResultRow[]
  /** Open at first. */
  open: boolean
}

function partsOf(view: BatchView): Part[] {
  const of = (verdicts: Verdict[]) => view.results.filter((r) => verdicts.includes(r.verdict))
  const parts: Part[] = [
    { key: 'failed', label: 'failed', verdict: 'failed', results: of(['failed']), open: true },
    { key: 'flaky', label: 'on its second try', verdict: 'flaky', results: of(['flaky']), open: true },
    { key: 'not-run', label: 'did not run', verdict: 'not-run', results: of(['not-run']), open: false },
    { key: 'passed', label: 'passed', verdict: 'passed', results: of(['passed']), open: false },
    { key: 'skipped', label: 'skipped', verdict: 'skipped', results: of(['skipped']), open: false }
  ]
  return parts.filter((p) => p.results.length).map((p) => (p.key === 'flaky' && p.results.length > 1 ? { ...p, label: 'on a second try' } : p))
}

/** The tests of a batch: nested as in Test cases while it runs or when all passed, else the failed ones first. */
function BatchTests({ view, onOpen }: { view: BatchView; onOpen: (test: string) => void }) {
  const active = ACTIVE.includes(view.status)
  const c = view.counts
  const nested = active || (!c.failed && !c.flaky && !c.notRun && view.status !== 'not-started')
  if (view.status === 'not-started' && !view.results.some((r) => r.verdict !== 'not-run')) return null
  return nested ? <NestedResults view={view} onOpen={onOpen} /> : <PartedResults view={view} onOpen={onOpen} />
}

function PartedResults({ view, onOpen }: { view: BatchView; onOpen: (test: string) => void }) {
  const [opened, setOpened] = useViewState<Record<string, boolean>>(`parts:${view.id}`, {})
  const actionsOf = useResultActions(view)
  return (
    <div className="flex flex-col px-2 pb-4">
      {partsOf(view).map((part) => {
        const open = opened[part.key] ?? part.open
        return (
          <div key={part.key} className="flex flex-col">
            <button type="button" onClick={() => setOpened({ ...opened, [part.key]: !open })} className="flex h-8 items-center gap-1.5 rounded-md px-2 text-left text-sm font-medium hover:bg-muted/60">
              <ChevronRightIcon className={cn('size-3.5 text-muted-foreground transition-transform', open && 'rotate-90')} />
              <span className="flex-1">
                {part.results.length} {part.label}
              </span>
              {!open && <Sign verdict={part.verdict} />}
            </button>
            {open &&
              part.results.map((r) => (
                <WithMenu key={r.id} actions={actionsOf(r)}>
                  <ResultLine r={r} onOpen={() => onOpen(r.id)} />
                </WithMenu>
              ))}
          </div>
        )
      })}
    </div>
  )
}

/** A test of a batch with the sentence of its failure. Its menu's trigger hands it props and a ref: they reach the row. */
function ResultLine({ r, onOpen, children, className, ...props }: { r: ResultRow; onOpen: () => void } & ComponentProps<'div'>) {
  const line = resultLine(r)
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      {...props}
      className={cn('flex cursor-default items-center gap-3 rounded-md py-1.5 pr-2 pl-7 outline-none hover:bg-muted/60 focus-visible:bg-muted data-[state=open]:bg-muted', className)}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">{r.title}</span>
        {line && <span className="truncate text-xs text-muted-foreground">{line}</span>}
      </span>
      {children}
      <Sign verdict={r.verdict} />
    </div>
  )
}

/** The batch's tests as in Test cases: a level starts folded when all under it ended well; a failed one opens at once. */
function NestedResults({ view, onOpen }: { view: BatchView; onOpen: (test: string) => void }) {
  const [fold, setFold] = useState<Record<string, boolean>>({})
  const actionsOf = useResultActions(view)
  const byId = new Map(view.results.map((r) => [r.id, r]))
  const nodes = treeOf(view.results)
  const ended = (id: string) => ['passed', 'flaky', 'skipped'].includes(byId.get(id)?.verdict ?? '')
  const rows = rowsOf(nodes, fold, (n) => n.ids.every(ended))
  const render = (row: Row<ResultRow>, index: number) => {
    const node = row.node
    const r = node.test
    const failed = node.ids.some((id) => byId.get(id)?.verdict === 'failed')
    const line = r && r.verdict === 'failed' ? resultLine(r) : undefined
    const inner = (
      <div
        key={node.key}
        data-row={index}
        role="treeitem"
        aria-level={node.depth + 1}
        onClick={() => (r ? onOpen(r.id) : setFold({ ...fold, [node.key]: !row.folded }))}
        className="flex cursor-default items-center gap-2 pr-4 text-sm hover:bg-muted/60"
        style={{ height: line ? ROW + 16 : ROW, paddingLeft: 16 + node.depth * 16 }}
      >
        {!r && <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', !row.folded && 'rotate-90')} />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate">
            {node.label.slice(0, -1).map((part) => (
              <span key={part} className="text-muted-foreground">
                {part} /{' '}
              </span>
            ))}
            {node.label.at(-1)}
          </span>
          {line && <span className="truncate text-xs text-muted-foreground">{line}</span>}
        </span>
        {r ? (
          <Sign verdict={r.verdict} />
        ) : row.folded ? (
          <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
            {node.ids.length}
            <Sign verdict={failed ? 'failed' : node.ids.every((id) => byId.get(id)?.verdict === 'skipped') ? 'skipped' : 'passed'} />
          </span>
        ) : (
          failed && <span className="size-1.5 shrink-0 rounded-full bg-destructive" />
        )}
      </div>
    )
    return r ? (
      <WithMenu key={node.key} actions={actionsOf(r)}>
        {inner}
      </WithMenu>
    ) : (
      inner
    )
  }
  // Rows of two heights (a failure's sentence) are drawn whole; a long batch that runs has few failures.
  const tall = rows.some((row) => row.node.test?.verdict === 'failed')
  if (tall || rows.length < 200) return <div className="flex flex-col pb-4">{rows.map(render)}</div>
  return <Rows items={rows} rowHeight={ROW} render={render} label={`Tests of batch ${view.number}`} className="pb-4" />
}

/** A batch's command, to type in a terminal, and everything Playwright printed. For a developer, from ⋯. */
export function OutputPage() {
  const number = Number(useParams().batch)
  const batch = useBatch(number)
  const output = useData(() => server.output(number), [number, batch.data?.status, batch.data?.counts])
  const view = batch.data
  return (
    <div className="flex h-full flex-col">
      <UpBar to={batchPath(number)} label={`Batch ${number}`} quiet={view?.environment?.name} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <section className="flex flex-col gap-1.5">
          <CodeBlock size="sm">
            <CodeBlockHeader>
              <CodeBlockTitle>Command</CodeBlockTitle>
              <CodeBlockActions>
                <CodeBlockCopyButton value={view?.command ?? ''} />
              </CodeBlockActions>
            </CodeBlockHeader>
            <CodeBlockContent wrap>{view?.command ?? ''}</CodeBlockContent>
          </CodeBlock>
        </section>
        <section className="flex min-h-0 flex-col gap-1.5">
          <CodeBlock size="sm">
            <CodeBlockHeader>
              <CodeBlockTitle>Output</CodeBlockTitle>
              <CodeBlockActions>
                <CodeBlockCopyButton value={output.data ?? ''} />
              </CodeBlockActions>
            </CodeBlockHeader>
            <CodeBlockContent wrap>{output.data || (output.data === '' ? 'Nothing printed yet.' : '')}</CodeBlockContent>
          </CodeBlock>
        </section>
      </div>
    </div>
  )
}
