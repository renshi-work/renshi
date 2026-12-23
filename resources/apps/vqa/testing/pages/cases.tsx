import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router'
import { composeSkill, draggable, mcp, openAppSettings, showInFiles, useData, useSession, useViewState } from '@renshi/app'
import type { AppItemData } from '@renshi/app-sdk'
import { Badge, Button, cn, CodeBlock, CodeBlockContent, Skeleton, toast } from '@renshi/ui'
import { ChevronRightIcon, FlaskConicalIcon, PaperclipIcon, PlayIcon, RotateCwIcon, SearchXIcon, SparklesIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import { problemText } from '../agent-text'
import { casePath } from '../paths'
import type { BatchRow, Cases, Mark, Problem, TestCase } from '../types'
import { askItem, testsItem, type Ask } from './ask'
import { server } from './api'
import { EnvironmentPicker, RunningLines, VariablesNotice } from './bar'
import { FilterBar, SearchField } from './filters'
import { act, FailedDot, NARROW, Said, SidesBar, Sign, Tick, useAttach, useWidth, WithMenu, type Action } from './parts'
import { Rows, type RowsHandle } from './rows'
import { chipValue, FILTER_LABELS, filterName, filterValues, foldAll, foldedAtFirst, kept, NO_FILTERS, rowsOf, tickState, treeOf, type FilterName, type Filters, type Row } from './tree'

/** The item `draggable()` is given for its props alone: the row's own is built at the drag. */
const STAND_IN: AppItemData = { title: '', text: '' }

const ROW = 28
const FILTERS: FilterName[] = ['result', 'folder', 'tag']

/** Test cases: every test of the project, nested as in the code, with its latest result; ticks, search and filters, Run. */
export function CasesPage() {
  const session = useSession()
  const cases = useData(() => server.cases(), [session?.changed])
  const batches = useData(() => mcp.tests.list_test_batches({}), [])
  const listed = cases.data
  useListing(listed, cases.reload)

  if (!session) return <Said title="Testing works in a session" text="Open it in a session’s tab." />
  if (cases.error && !listed) return <Said title="Testing could not read the tests" text={cases.error} />
  if (!listed) return <Finding />
  const past = (batches.data ?? []).length > 0
  if (listed.state === 'none') return <NoTests past={past} />
  if (listed.state === 'failed' && !listed.tests.length) return <ListingFailed cases={listed} onRetry={() => act(() => server.listTests().then(cases.reload))} />
  if (listed.state === 'unlisted' || (listed.listing && !listed.tests.length && !listed.listedAt)) return <Finding cases={listed} />
  if (!listed.tests.length && !listed.broken.length) return <NoTestsYet config={listed.config} past={past} />
  return <TheList cases={listed} batches={batches.data ?? []} />
}

/** Lists the tests the first time, and again when a test file or the config changed: Playwright loads the project's code. */
function useListing(cases: Cases | undefined, reload: () => void) {
  const asked = useRef<string | undefined>(undefined)
  const due = cases && !cases.listing && (cases.state === 'unlisted' || cases.stale) ? `${cases.config} ${cases.listedAt ?? 0} ${cases.environment.picked ?? ''}` : undefined
  useEffect(() => {
    if (!due || asked.current === due) return
    asked.current = due
    server
      .listTests()
      .then(reload)
      .catch(() => undefined)
  }, [due, reload])
}

// ---- the states before a list ----

function Finding({ cases }: { cases?: Cases }) {
  return (
    <div className="flex h-full flex-col">
      <SidesBar />
      <div className="flex flex-col gap-3 p-4">
        {[40, 56, 72, 64, 72, 56, 40, 56, 56].map((w, i) => (
          <div key={i} className="flex items-center gap-2" style={{ paddingLeft: (i % 4) * 16 }}>
            <Skeleton className="size-4 rounded-[4px]" />
            <Skeleton className="h-3" style={{ width: `${w * 2}px` }} />
          </div>
        ))}
      </div>
      <div className="mt-auto flex h-11 shrink-0 items-center gap-2 border-t px-3 text-xs text-muted-foreground">
        <span className="flex-1">Finding the tests…</span>
        {cases && <EnvironmentPicker choice={cases.environment} />}
        <Button size="sm" disabled>
          <PlayIcon />
          Run all
        </Button>
      </div>
    </div>
  )
}

/** No Playwright config: the agent can add Playwright. Set up tests writes the skill's call; the person sends it. */
function NoTests({ past }: { past: boolean }) {
  const framework = useData(() => server.framework(), [])
  const [off, setOff] = useState(false)
  const setUp = () =>
    act(async () => {
      const said = await composeSkill('set-up')
      if (said === 'off') setOff(true)
      else if (!said) toast('Open a chat first', { description: 'Set up tests writes in the message box of the chat on screen.' })
    })
  const other = framework.data
  const body = off ? (
    <Said icon={<FlaskConicalIcon />} title="No tests yet" text="This project has no Playwright tests. The skill testing:set-up, which adds them, is off.">
      <Button variant="outline" size="sm" onClick={() => openAppSettings()}>
        Open Skills
      </Button>
    </Said>
  ) : (
    <Said
      icon={<FlaskConicalIcon />}
      title={other ? 'No Playwright tests' : 'No tests yet'}
      text={
        other
          ? `This project uses ${other}. Testing runs Playwright tests${other === 'Vitest' ? ', in a browser' : ''}. Your ${other} tests stay as they are.`
          : 'This project has no Playwright tests. The agent can add Playwright and write the first tests.'
      }
    >
      <Button variant="outline" size="sm" onClick={setUp}>
        <SparklesIcon />
        Set up tests
      </Button>
    </Said>
  )
  return (
    <div className="flex h-full flex-col">
      {past && <SidesBar />}
      <div className="min-h-0 flex-1">{body}</div>
    </div>
  )
}

function NoTestsYet({ config, past }: { config?: string; past: boolean }) {
  return (
    <div className="flex h-full flex-col">
      {past && <SidesBar />}
      <div className="min-h-0 flex-1">
        <Said icon={<FlaskConicalIcon />} title="No tests yet" text={`${config ?? 'The Playwright config'} is there. A test shows here as soon as it is written.`} />
      </div>
    </div>
  )
}

/** The ask that goes with a problem Playwright had, for "Ask the agent to fix". */
const problemItem = (problem: Problem, what: string): AppItemData => ({
  title: problem.headline,
  kind: 'Ask the agent to fix',
  meta: what,
  text: `${what} Find why and fix it.\n\n${problemText(problem)}`,
  path: '/cases'
})

/** Playwright could not list the tests: past batches stay under Results. */
function ListingFailed({ cases, onRetry }: { cases: Cases; onRetry: () => void }) {
  const attach = useAttach()
  const problem = cases.problem
  return (
    <div className="flex h-full flex-col">
      <SidesBar />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <ProblemBlock problem={problem} onRetry={onRetry} onAsk={() => problem && attach(problemItem(problem, 'Playwright cannot list the tests.'))} />
      </div>
    </div>
  )
}

export function ProblemBlock({ problem, onRetry, onAsk, retryLabel = 'Try again' }: { problem?: Problem; onRetry?: () => void; onAsk?: () => void; retryLabel?: string }) {
  if (!problem) return null
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="text-base font-semibold">{problem.headline}</h2>
          {problem.line && <p className="text-sm text-muted-foreground">{problem.line}</p>}
        </div>
        <TriangleAlertIcon className="size-4 shrink-0 text-warning" />
      </div>
      <div className="flex flex-wrap gap-2">
        {onAsk && (
          <Button size="sm" onClick={onAsk}>
            <SparklesIcon />
            Ask the agent to fix
          </Button>
        )}
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RotateCwIcon />
            {retryLabel}
          </Button>
        )}
      </div>
      {problem.command && (
        <CodeBlock size="sm">
          <CodeBlockContent>{problem.command}</CodeBlockContent>
        </CodeBlock>
      )}
      {problem.message && (
        <CodeBlock size="sm">
          <CodeBlockContent wrap>{problem.message}</CodeBlockContent>
        </CodeBlock>
      )}
    </div>
  )
}

// ---- the list ----

/** The test-level actions a page offers for a failure, in a menu or with buttons. */
export function useFailureActions() {
  const attach = useAttach()
  const session = useSession()
  const here = session?.environments.find((e) => e.session)?.name
  const read = (batch: number, test: string) => mcp.tests.read_test_result({ batch, test })
  return {
    ask: (ask: Ask, tests: { batch: number; test: string }[]) =>
      attach(
        Promise.all(tests.map((t) => read(t.batch, t.test))).then((results) => askItem(ask, results, undefined, here)),
        ask === 'fix' ? 'Attached, with what to ask the agent' : 'Attached, with the question'
      ),
    copyError: (batch: number, test: string) =>
      act(async () => {
        const result = await read(batch, test)
        const failure = result.projects.flatMap((p) => p.tries).flatMap((t) => t.failures)[0]
        await navigator.clipboard.writeText(failure?.message ?? result.headline ?? '')
        toast.success('Copied')
      }),
    trace: (batch: number, test: string) => act(() => server.openTrace(batch, test), 'The trace could not be opened')
  }
}

function TheList({ cases, batches }: { cases: Cases; batches: BatchRow[] }) {
  const navigate = useNavigate()
  const attach = useAttach()
  const failures = useFailureActions()
  const [measure, width] = useWidth()
  const narrow = width > 0 && width < NARROW
  const changed = useSession()?.changed
  const marksQ = useData(() => server.marks(), [changed])
  const marks: Record<string, Mark | undefined> = marksQ.data?.marks ?? {}
  const missing = useData(() => server.missingVariables(), [cases.environment.picked, cases.listedAt])

  const [query, setQuery] = useViewState('query', '')
  const [filters, setFilters] = useViewState<Filters>('filters', NO_FILTERS)
  const [tickedList, setTicked] = useViewState<string[]>('ticked', [])
  const [fold, setFold] = useViewState<Record<string, boolean>>('fold', {})
  const [at, setAt] = useState(0)
  const [keyboard, setKeyboard] = useState(false)
  const anchor = useRef<number | undefined>(undefined)
  const rowsRef = useRef<RowsHandle>(null)
  const search = useRef<HTMLInputElement | null>(null)

  const tests = cases.tests
  const byId = useMemo(() => new Map(tests.map((t) => [t.id, t])), [tests])
  const ticked = useMemo(() => new Set(tickedList.filter((id) => byId.has(id))), [tickedList, byId])
  const filtered = !!query.trim() || FILTERS.some((f) => filters[f].length)
  const resultKey = filters.result.length ? marks : undefined
  const shown = useMemo(() => kept(tests, query, filters, marks), [tests, query, filters, resultKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const nodes = useMemo(() => treeOf(shown, tests), [shown, tests])
  const rows = rowsOf(nodes, fold, (n) => foldedAtFirst(n, tests.length, marks))
  const shownIds = useMemo(() => new Set(shown.map((t) => t.id)), [shown])
  const hiddenTicks = [...ticked].filter((id) => !shownIds.has(id)).length
  const focused = Math.min(at, rows.length - 1)

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (e.key !== '/' || e.metaKey || e.ctrlKey || target.closest('input, textarea, [contenteditable]')) return
      e.preventDefault()
      search.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const setTicks = (ids: Iterable<string>) => setTicked([...new Set(ids)])
  const toggle = (index: number, shift: boolean) => {
    const row = rows[index]
    if (!row) return
    if (shift && anchor.current !== undefined) {
      const [from, to] = [Math.min(anchor.current, index), Math.max(anchor.current, index)]
      setTicks([...ticked, ...rows.slice(from, to + 1).flatMap((r) => r.node.ids)])
    } else {
      const all = tickState(row.node.ids, ticked) === true
      setTicks(all ? [...ticked].filter((id) => !row.node.ids.includes(id)) : [...ticked, ...row.node.ids])
    }
    anchor.current = index
  }
  const setFolded = (row: Row<TestCase>, folded: boolean) => setFold({ ...fold, [row.node.key]: folded })
  const clear = () => {
    setQuery('')
    setFilters(NO_FILTERS)
  }

  /** What Run takes: the ticks, else what is listed. */
  const runIds = ticked.size ? tests.filter((t) => ticked.has(t.id)).map((t) => t.id) : filtered ? shown.map((t) => t.id) : undefined
  const runCount = runIds?.length ?? tests.length
  const runLabel = ticked.size || filtered ? `Run ${runCount}` : 'Run all'
  const run = (ids?: string[], name?: string) => act(() => server.run({ tests: ids, name }), 'The tests could not start')
  const runBar = () => runCount && run(runIds, ticked.size ? undefined : filterName(query, filters))
  const tickedTests = () => tests.filter((t) => ticked.has(t.id))
  const failedOf = (list: TestCase[]) => list.filter((t) => marks[t.id]?.verdict === 'failed').map((t) => ({ batch: marks[t.id]!.batch, test: t.id }))

  const actionsFor = (row: Row<TestCase>): { title?: string; actions: Action[] } => {
    const node = row.node
    if (ticked.size > 1 && node.ids.every((id) => ticked.has(id))) {
      const list = tickedTests()
      const failed = failedOf(list)
      return {
        title: `${ticked.size} selected`,
        actions: [
          ...(failed.length ? [{ label: 'Ask the agent to fix', run: () => failures.ask('fix', failed) }, { label: 'Ask why', run: () => failures.ask('why', failed) }] : []),
          { label: `Run ${ticked.size} tests`, run: () => run(list.map((t) => t.id)), separated: !!failed.length },
          { label: 'Attach to the message', run: () => attach(testsItem(list, marks)) },
          { label: 'Clear the ticks', run: () => setTicks([]), separated: true }
        ]
      }
    }
    if (node.test) {
      const t = node.test
      const mark = marks[t.id]
      const code: Action = { label: 'Show the code', run: () => act(() => showInFiles(t.file, { line: t.line })) }
      if (mark?.verdict === 'failed') {
        return {
          actions: [
            { label: 'Ask the agent to fix', run: () => failures.ask('fix', [{ batch: mark.batch, test: t.id }]) },
            { label: 'Ask why', run: () => failures.ask('why', [{ batch: mark.batch, test: t.id }]) },
            { label: 'Run again', run: () => run([t.id]), separated: true },
            { label: 'Attach to the message', run: () => attach(testsItem([t], marks)) },
            { label: 'Copy the error', run: () => failures.copyError(mark.batch, t.id), separated: true },
            code,
            { label: 'Open the trace', run: () => failures.trace(mark.batch, t.id) }
          ]
        }
      }
      return { actions: [{ label: mark ? 'Run again' : 'Run', run: () => run([t.id]) }, { label: 'Attach to the message', run: () => attach(testsItem([t], marks)) }, { ...code, separated: true }] }
    }
    const list = node.ids.map((id) => byId.get(id)!).filter(Boolean)
    const path = node.path ?? node.key.slice(2).split('\u0001')[0]
    return {
      actions: [
        { label: `Run ${list.length} ${list.length === 1 ? 'test' : 'tests'}`, run: () => run(node.ids) },
        { label: 'Attach to the message', run: () => attach(testsItem(list, marks)) },
        { label: 'Show in Files', run: () => act(() => showInFiles(path)), separated: true },
        { label: 'Fold everything', run: () => setFold(foldAll(nodes)) }
      ]
    }
  }

  const open = (index: number) => {
    const row = rows[index]
    if (!row) return
    if (row.node.test) navigate(casePath(row.node.test.id))
    else setFolded(row, !row.folded)
  }
  const move = (index: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, index))
    setAt(next)
    rowsRef.current?.show(next)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = rows[focused]
    setKeyboard(true)
    const mod = e.metaKey || e.ctrlKey
    if (e.key === 'ArrowDown') move(focused + 1)
    else if (e.key === 'ArrowUp') move(focused - 1)
    else if (e.key === 'ArrowLeft' && row) {
      if (!row.node.test && !row.folded) setFolded(row, true)
      else {
        const parent = rows.slice(0, focused).findLastIndex((r) => r.node.depth < row.node.depth)
        if (parent >= 0) move(parent)
      }
    } else if (e.key === 'ArrowRight' && row && !row.node.test) {
      if (row.folded) setFolded(row, false)
      else move(focused + 1)
    } else if (e.key === ' ') toggle(focused, e.shiftKey)
    else if (e.key === 'Enter' && mod) runBar()
    else if (e.key === 'Enter') open(focused)
    else if (e.key === 'Escape') {
      if (ticked.size) setTicks([])
      else if (filtered) clear()
      else return
    } else if (e.key === 'F10' && e.shiftKey) {
      const node = document.querySelector<HTMLElement>(`[data-row="${focused}"]`)
      const box = node?.getBoundingClientRect()
      if (node && box) node.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: box.left + 24, clientY: box.bottom }))
    } else return
    e.preventDefault()
  }

  const itemOf = (row: Row<TestCase>): AppItemData => (ticked.size && row.node.ids.every((id) => ticked.has(id)) ? testsItem(tickedTests(), marks) : testsItem(row.node.ids.map((id) => byId.get(id)!), marks))
  // draggable()'s props (the item highlight's marker too) from a stand-in, then handlers that build the row's item at
  // the drag only: it reads the ticks then, and costs a line per test under a folder.
  const drag = (row: Row<TestCase>) => ({
    ...draggable(STAND_IN),
    onDragStart: (e: DragEvent) => draggable(itemOf(row)).onDragStart(e),
    onDragEnd: () => draggable(itemOf(row)).onDragEnd()
  })

  const render = (row: Row<TestCase>, index: number) => {
    const node = row.node
    const t = node.test
    const mark = t && marks[t.id]
    const failed = node.ids.filter((id) => marks[id]?.verdict === 'failed').length
    const { title, actions } = actionsFor(row)
    const isFocused = keyboard && index === focused
    return (
      <WithMenu key={node.key} actions={actions} title={title}>
        <div
          data-row={index}
          role="treeitem"
          aria-level={node.depth + 1}
          aria-expanded={t ? undefined : !row.folded}
          aria-selected={tickState(node.ids, ticked) === true}
          onClick={(e) => {
            setAt(index)
            setKeyboard(false)
            if (e.shiftKey) toggle(index, true)
            else open(index)
          }}
          {...drag(row)}
          className={cn('group/row flex cursor-default items-center gap-2 pr-3 text-sm hover:bg-muted/60', isFocused && 'bg-muted')}
          style={{ height: ROW, paddingLeft: 12 + node.depth * 16 }}
        >
          <Tick checked={tickState(node.ids, ticked)} label={t ? `Tick ${t.title}` : `Tick ${node.label.join(' / ')}`} focused={isFocused} onToggle={(shift) => toggle(index, shift)} />
          {!t && <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', !row.folded && 'rotate-90')} />}
          <span className={cn('min-w-0 flex-1 truncate', t?.skipped && 'text-muted-foreground')}>
            {node.label.slice(0, -1).map((part) => (
              <span key={part} className="text-muted-foreground">
                {part} /{' '}
              </span>
            ))}
            {node.label.at(-1)}
          </span>
          {t && cases.notes[t.id] && (
            <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
              {cases.notes[t.id] === 'new' ? 'New' : 'Changed'}
            </Badge>
          )}
          {t && !narrow && t.tags.length > 0 && <span className="shrink-0 text-xs text-muted-foreground">{t.tags.map((tag) => `@${tag}`).join(' ')}</span>}
          {t ? (
            <Sign verdict={mark?.verdict ?? (t.skipped ? 'skipped' : undefined)} before={mark?.before} />
          ) : row.folded ? (
            <span className="flex shrink-0 items-center gap-2 text-xs tabular-nums">
              {failed > 0 && <span className="text-destructive">{failed} failed</span>}
              <span className="text-muted-foreground">{node.ids.length}</span>
            </span>
          ) : (
            failed > 0 && <FailedDot />
          )}
        </div>
      </WithMenu>
    )
  }

  const defs = FILTERS.map((name) => ({ name, label: FILTER_LABELS[name], values: filterValues(name, tests, marks).map((v) => ({ ...v, icon: name === 'result' ? <Sign verdict={RESULT_SIGN[v.value]} before={v.value === 'before'} /> : undefined })) }))

  return (
    <div ref={measure} className="flex h-full flex-col">
      <SidesBar />
      <div className={cn('flex shrink-0 items-center gap-1.5 border-b px-3 py-2', narrow && 'flex-wrap')}>
        <SearchField value={query} onChange={setQuery} placeholder={narrow ? 'Search' : 'Search tests'} inputRef={(node) => (search.current = node)} />
        <FilterBar defs={defs} chosen={filters as unknown as Record<string, string[]>} chip={(name, values) => chipValue(name as FilterName, values)} onChange={(name, values) => setFilters({ ...filters, [name]: values })} />
      </div>
      {cases.broken.map((b) => (
        <BrokenFile key={b.file} file={b.file} line={b.line} message={b.message} />
      ))}
      {cases.problem && (
        <div className="shrink-0 border-b p-3">
          <ProblemBlock problem={cases.problem} onRetry={() => act(() => server.listTests())} onAsk={() => attach(problemItem(cases.problem!, 'Playwright could not list the tests again.'))} />
        </div>
      )}
      {rows.length ? (
        <Rows items={rows} rowHeight={ROW} render={render} onKeyDown={onKeyDown} label="Test cases" handle={rowsRef} className="py-1" />
      ) : (
        <div className="min-h-0 flex-1">
          <Said icon={<SearchXIcon />} title="No test matches">
            <Button variant="outline" size="sm" onClick={clear}>
              Clear search and filters
            </Button>
          </Said>
        </div>
      )}
      <RunningLines batches={batches} />
      <VariablesNotice missing={missing.data} />
      <div className="flex h-11 shrink-0 items-center gap-2 border-t px-3 text-xs">
        {ticked.size ? (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <Button variant="ghost" size="xs" className="-ml-1.5 font-normal" onClick={() => setTicks([])} title="Clear the ticks">
              <XIcon />
              {ticked.size} selected
            </Button>
            {hiddenTicks > 0 && <span className="truncate text-muted-foreground">{hiddenTicks} not shown</span>}
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{cases.listing && !tests.length ? 'Finding the tests…' : filtered ? `${shown.length} of ${tests.length} tests` : `${tests.length} ${tests.length === 1 ? 'test' : 'tests'}`}</span>
        )}
        {/* A button that also drags: not highlighted, its name says what it does. */}
        {ticked.size > 0 && (
          <Button variant="outline" size="sm" {...draggable(testsItem(tickedTests(), marks))} data-renshi-item={undefined} onClick={() => attach(testsItem(tickedTests(), marks))}>
            <PaperclipIcon />
            Attach
          </Button>
        )}
        <EnvironmentPicker choice={cases.environment} narrow={narrow} />
        <Button size="sm" disabled={!runCount} onClick={runBar}>
          <PlayIcon />
          {runLabel}
        </Button>
      </div>
    </div>
  )
}

const RESULT_SIGN: Record<string, Mark['verdict'] | undefined> = { failed: 'failed', flaky: 'flaky', passed: 'passed', before: 'passed', skipped: 'skipped', 'not-run': undefined }

/** A test file Playwright could not read: its tests are not listed, the others list and run. */
function BrokenFile({ file, line, message }: { file: string; line?: number; message: string }) {
  const attach = useAttach()
  const name = file.split('/').at(-1)
  return (
    <div className="flex shrink-0 flex-col gap-2 border-b px-3 py-2.5 text-sm">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <span className="font-medium">{name}</span> could not be read. Its tests are not listed.
        </span>
        <TriangleAlertIcon className="size-4 shrink-0 text-warning" />
      </div>
      <div className="flex gap-2">
        <Button variant="outline" size="xs" onClick={() => attach(problemItem({ kind: 'config', headline: `${file} could not be read`, message, file, at: line }, `Playwright cannot read ${file}, so its tests are not listed.`))}>
          <SparklesIcon />
          Ask the agent to fix
        </Button>
        <Button variant="ghost" size="xs" onClick={() => act(() => showInFiles(file, { line }))}>
          Show in Files
        </Button>
      </div>
    </div>
  )
}
