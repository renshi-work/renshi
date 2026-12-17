import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useParams } from 'react-router'
import { fileUrl, mcp, showInFiles, useData, useSession, useViewState } from '@renshi/app'
import {
  Button,
  cn,
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
  Dialog,
  DialogContent,
  DialogTitle,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from '@renshi/ui'
import { CheckIcon, ChevronUpIcon, ExpandIcon, LoaderCircleIcon, PauseIcon, PlayIcon, SparklesIcon, SquareIcon, XIcon } from 'lucide-react'
import { batchPath } from '../paths'
import type { Mark, Step, TestCase, TestResult, Try, Verdict } from '../types'
import { duration, mid, ordinal } from '../words'
import { turnOnFilesItem } from './ask'
import { server } from './api'
import { useRun } from './batch-actions'
import { useResultActions } from './batch'
import { useFailureActions } from './cases'
import { act, MoreButton, NARROW, Said, Sign, UpBar, useAttach, useWidth } from './parts'
import { clock } from './when'

/** From this width the steps go beside the picture. */
const WIDE = 760

/** `/batches/<n>/<test>`: one test of a batch. A test the batch does not hold shows Renshi's cover. */
export function ResultPage() {
  const params = useParams()
  const number = Number(params.batch)
  const test = params.test ?? ''
  const result = useResult(number, test)
  const env = result.data?.batch.environment?.name
  const up = <UpBar to={batchPath(number)} label={`Batch ${number}`} quiet={env} />
  if (result.error && !result.data) {
    if (/not in batch|no batch/i.test(result.error)) throw new Response(null, { status: 404 })
    return <Said title="Testing could not read this result" text={result.error} />
  }
  if (!result.data) return <Loading up={up} />
  return <TestView result={result.data} up={up} />
}

/**
 * `/cases/<test>`: one test from Test cases, on its latest result on the environment picked; "Not run yet" or "Skipped in
 * the code" when it has none.
 */
export function CasePage() {
  const test = useParams().test ?? ''
  const session = useSession()
  const changed = session?.changed
  const marks = useData(() => server.marks(), [changed])
  const cases = useData(() => server.cases(), [changed])
  const mark: Mark | undefined = marks.data?.marks[test]
  const result = useResult(mark?.batch, test)
  const picked = cases.data?.environment.list.find((e) => e.id === cases.data?.environment.picked)?.name
  const up = <UpBar to="/cases" label="Test cases" quiet={picked} />

  if (!marks.data || !cases.data) return marks.error || cases.error ? <Said title="Testing could not read this test" text={marks.error ?? cases.error} /> : <Loading up={up} />
  const one = cases.data.tests.find((t) => t.id === test)
  if (mark) return result.data ? <TestView result={result.data} up={up} before={mark.before} /> : <Loading up={up} />
  if (!one) throw new Response(null, { status: 404 })
  return <NeverRun test={one} up={up} />
}

/** A result, read whole, again as the batch moves. */
function useResult(number: number | undefined, test: string) {
  const changed = useSession()?.changed
  const [read, setRead] = useState(0)
  const result = useData(() => (number === undefined ? Promise.resolve(undefined) : mcp.tests.read_test_result({ batch: number, test })), [number, test, changed, read])
  // The pictures of the steps and what the browser said come from the trace, read once, when the result is opened.
  const traceToRead = result.data?.traceToRead
  useEffect(() => {
    if (number === undefined || !traceToRead) return
    let gone = false
    server.readTrace(number, test).then(
      () => !gone && setRead((n) => n + 1),
      () => {}
    )
    return () => {
      gone = true
    }
  }, [number, test, traceToRead])
  return result
}

function Loading({ up }: { up: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      {up}
      <div className="flex flex-col gap-3 p-4">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-6 w-64" />
        <Skeleton className="aspect-video w-full" />
      </div>
    </div>
  )
}

/** A test that has no result here: what the code says of it, and Run. */
function NeverRun({ test, up }: { test: TestCase; up: ReactNode }) {
  const run = useRun()
  return (
    <div className="flex h-full flex-col">
      {up}
      <div className="flex flex-col gap-2 px-4 pt-4">
        <TitleLine title={test.title} verdict={test.skipped ? 'skipped' : 'not-run'} />
        <h1 className="text-xl font-semibold">{test.skipped ? 'Skipped in the code' : 'Not run yet'}</h1>
        {!test.skipped && (
          <div className="mt-1 flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => run({ tests: [test.id] })}>
              <PlayIcon />
              Run
            </Button>
            <MoreButton actions={[{ label: 'Show the code', run: () => act(() => showInFiles(test.file, { line: test.line })) }]} />
          </div>
        )}
      </div>
    </div>
  )
}

function TitleLine({ title, verdict, before }: { title: string; verdict: Verdict; before?: boolean }) {
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <Sign verdict={verdict} before={before} className="size-3.5" />
      <span className="truncate">{title}</span>
    </p>
  )
}

/** The big line: the failure, or how it went. */
function headlineOf(result: TestResult, verdict: Verdict, shown: Try | undefined, before?: boolean): string {
  switch (verdict) {
    case 'failed':
      return result.headline ?? 'Failed'
    case 'flaky': {
      const passed = shown?.verdict === 'passed' ? shown : undefined
      return `Passed on the ${ordinal(passed?.retry ?? 1)} try`
    }
    case 'passed':
      if (before && result.change) return `Passed at ${clock(result.change.passedAt)}`
      return shown?.durationMs ? `Passed in ${duration(shown.durationMs)}` : 'Passed'
    case 'running':
      return 'Running'
    case 'waiting':
      return 'Waits its turn'
    case 'skipped':
      return 'Skipped in the code'
    default:
      return 'Did not run'
  }
}

/** The quiet line under it: since when it fails, where, or what the first try did. */
function sublineOf(result: TestResult, verdict: Verdict, tries: Try[], before?: boolean): string | undefined {
  const changedSince = (n: number) => `${n} ${n === 1 ? 'file' : 'files'} changed since.`
  if (verdict === 'failed') {
    if (result.test.only?.length) return `In ${result.test.only.join(' and ')} only.`
    if (!result.change) return 'It has not passed yet in this session.'
    const n = result.change.files.length
    return `It passed at ${clock(result.change.passedAt)}.${n ? ` ${changedSince(n)}` : ''}`
  }
  if (verdict === 'flaky') {
    const first = tries.find((t) => t.failures.length)?.failures[0]
    return first ? `The first time, ${mid(first.headline)}.` : undefined
  }
  if (verdict === 'passed' && before && result.change?.files.length) return changedSince(result.change.files.length)
  return undefined
}

/** One test's result: what went wrong, what to do, the page at each step (the chapters of the video), the details. */
function TestView({ result, up, before }: { result: TestResult; up: ReactNode; before?: boolean }) {
  const [measure, width] = useWidth()
  const narrow = width > 0 && width < NARROW
  const wide = width >= WIDE
  const failures = useFailureActions()
  const actionsOf = useResultActions(result.batch)
  const run = useRun()
  const [projectName, setProject] = useViewState<string>(`project:${result.test.id}`, '')
  const project = result.projects.find((p) => p.name === projectName) ?? result.projects[0]
  const [tryChoice, setTry] = useViewState<number>(`try:${result.batch.number}:${result.test.id}:${project?.name ?? ''}`, -1)
  const tries = project?.tries ?? []
  // A test that passed on a later try opens on the try that failed, as one that failed does on its last.
  const failedTry = tries.findLast((t) => t.verdict === 'failed' || t.verdict === 'timed-out')
  const shown = tries.find((t) => t.retry === tryChoice) ?? (project?.verdict === 'flaky' ? failedTry : undefined) ?? tries.at(-1)
  const verdict: Verdict = project?.verdict ?? result.test.verdict
  const bad = verdict === 'failed' || verdict === 'flaky'
  const active = verdict === 'running' || verdict === 'waiting'
  const one = [{ batch: result.batch.number, test: result.test.id }]
  const again = () => run({ tests: [result.test.id], environment: result.batch.environment?.id }, result.test.id)
  const onScreen = ['Ask the agent to fix', 'Ask why', 'Run again']
  const more = actionsOf({ ...result.test }).filter((a) => !onScreen.includes(a.label))
  // Browsers show only when they disagree; tries only when there were several.
  const disagree = new Set(result.projects.map((p) => p.verdict)).size > 1
  const subline = sublineOf(result, verdict, tries, before)

  return (
    <div ref={measure} className="flex h-full flex-col">
      {up}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex flex-col gap-1.5 px-4 pt-4 pb-3">
          <TitleLine title={result.test.title} verdict={verdict} before={before} />
          <h1 className="text-xl font-semibold text-balance">{headlineOf(result, verdict, shown, before)}</h1>
          {subline && <p className="text-xs text-muted-foreground">{subline}</p>}
          <div className="mt-2 flex items-center gap-2">
            {active ? (
              <Button variant="outline" size="sm" onClick={() => act(() => mcp.tests.stop_test_batch({ batch: result.batch.number }))}>
                <SquareIcon className="fill-current" />
                Stop
              </Button>
            ) : (
              <>
                {bad && (
                  <>
                    <Button size="sm" onClick={() => failures.ask('fix', one)}>
                      <SparklesIcon />
                      Ask the agent to fix
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => failures.ask('why', one)}>
                      Ask why
                    </Button>
                    <span className="flex-1" />
                  </>
                )}
                {!result.batch.old && (
                  <Button variant={bad ? 'ghost' : 'outline'} size={narrow && bad ? 'icon-sm' : 'sm'} aria-label="Run again" onClick={again}>
                    <PlayIcon />
                    {!(narrow && bad) && 'Run again'}
                  </Button>
                )}
                <MoreButton actions={more} />
              </>
            )}
          </div>
          {(disagree || tries.length > 1) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {disagree &&
                result.projects.map((p) => (
                  <Chip key={p.name} on={p.name === project?.name} onClick={() => setProject(p.name)}>
                    {p.name}
                    <Sign verdict={p.verdict} className="size-3.5" />
                  </Chip>
                ))}
              {tries.length > 1 &&
                tries.map((t) => (
                  <Chip key={t.retry} on={t === shown} onClick={() => setTry(t.retry)}>
                    Try {t.retry + 1}
                    <Sign verdict={t.verdict === 'timed-out' ? 'failed' : t.verdict} className="size-3.5" />
                  </Chip>
                ))}
            </div>
          )}
        </div>
        {shown ? <Viewer key={`${project?.name}:${shown.retry}:${shown.verdict}:${shown.videos.length}`} result={result} shown={shown} bad={bad} wide={wide} /> : <p className="px-4 text-sm text-muted-foreground">The steps show once it starts.</p>}
      </div>
      {shown && <Details result={result} shown={shown} />}
    </div>
  )
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button variant={on ? 'secondary' : 'ghost'} size="xs" aria-pressed={on} onClick={onClick}>
      {children}
    </Button>
  )
}

/** Where the video opens: paused on the failing step, at the end when it passed. */
function startOf(shown: Try, video: boolean): number {
  const failing = shown.failedStep !== undefined ? shown.steps[shown.failedStep] : undefined
  if (failing) return shown.steps.indexOf(failing)
  return video ? -1 : shown.steps.length - 1
}

/**
 * The page at each step. What shows depends on what the project keeps: a video (each step leads to its moment), else a
 * picture per step from the trace, else the picture of the failure (the steps are then only read), else the steps alone.
 */
function Viewer({ result, shown, bad, wide }: { result: TestResult; shown: Try; bad: boolean; wide: boolean }) {
  const attach = useAttach()
  const video = shown.videos[0]
  const stepPictures = !video && shown.steps.some((s) => s.picture)
  const failurePicture = !video && !stepPictures ? shown.pictures[0] : undefined
  const clickable = Boolean(video || stepPictures)
  // It opens on the failing step: a try that ends comes back with a new key (see TestView).
  const [selected, setSelected] = useState(() => startOf(shown, Boolean(video)))
  const [enlarged, setEnlarged] = useState(false)
  const player = useVideo(video ? fileUrl(video.path) : undefined, shown, selected, setSelected)

  const pick = (index: number) => {
    if (!clickable) return
    setSelected(index)
    player.seekTo(index)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).closest('input, textarea, [role=tab]')) return
    if (event.key === ' ' && video) {
      event.preventDefault()
      player.toggle()
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && clickable) {
      event.preventDefault()
      const from = selected < 0 ? shown.steps.length : selected
      pick(Math.max(0, Math.min(shown.steps.length - 1, from + (event.key === 'ArrowDown' ? 1 : -1))))
    }
  }

  const picture = stepPictures ? (shown.steps[selected]?.picture ?? shown.steps.findLast((s) => s.picture)?.picture) : failurePicture?.path
  const media = video ? (
    <VideoFrame player={player} onEnlarge={() => setEnlarged(true)} />
  ) : picture ? (
    <PictureFrame src={fileUrl(picture)} onEnlarge={() => setEnlarged(true)} />
  ) : null
  const steps = <Steps steps={shown.steps} selected={clickable ? selected : shown.failedStep ?? -1} onPick={clickable ? pick : undefined} running={shown.verdict === 'running'} />
  // The project keeps files of failures, or none: a try that passed has none either way.
  const keepsNone = result.projects.every((p) => p.tries.every((t) => !t.videos.length && !t.pictures.length && !t.trace))
  const nothing = !media && bad && keepsNone && (
    <p className="px-4 text-sm text-muted-foreground">
      This project keeps no picture or video.{' '}
      <button type="button" className="font-medium text-foreground underline-offset-4 hover:underline" onClick={() => attach(turnOnFilesItem(), 'Attached, with what to ask the agent')}>
        Ask the agent to turn them on
      </button>
    </p>
  )

  return (
    // Space and the arrows drive the video and the steps.
    <div tabIndex={-1} onKeyDown={onKeyDown} className="flex flex-col gap-3 pb-4 outline-none">
      {media && wide ? (
        <div className="flex items-start gap-3 px-4">
          <div className="w-64 shrink-0">{steps}</div>
          <div className="min-w-0 flex-1">{media}</div>
        </div>
      ) : (
        <>
          {media && <div className="px-4">{media}</div>}
          <div className="px-2">{steps}</div>
          {nothing}
        </>
      )}
      <Dialog open={enlarged} onOpenChange={setEnlarged}>
        <DialogContent className="flex max-h-screen flex-row gap-0 overflow-hidden p-0 sm:max-w-6xl">
          <DialogTitle className="sr-only">{result.test.title}</DialogTitle>
          <div className="flex w-72 shrink-0 flex-col gap-3 border-r p-4">
            <TitleLine title={result.test.title} verdict={result.test.verdict} />
            <p className="font-semibold">{result.headline ?? result.test.title}</p>
            {steps}
          </div>
          <div className="min-w-0 flex-1 p-6">{video ? <VideoFrame player={player} /> : picture && <PictureFrame src={fileUrl(picture)} />}</div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

type Player = ReturnType<typeof useVideo>

/** A video whose chapters are the steps: the step it shows lights up, a step pressed leads to its moment. */
function useVideo(src: string | undefined, shown: Try, selected: number, setSelected: (index: number) => void) {
  const ref = useRef<HTMLVideoElement | null>(null)
  const [time, setTime] = useState(0)
  const [length, setLength] = useState(0)
  const [playing, setPlaying] = useState(false)
  const start = shown.videos[0]?.fromMs ?? 0
  const momentOf = (index: number) => {
    const at = shown.steps[index]?.videoAt
    return at === undefined ? undefined : Math.max(0, (at - start) / 1000)
  }
  // The step at a moment: the last that began before it.
  const stepAt = (seconds: number) => shown.steps.findLastIndex((s) => s.videoAt !== undefined && (s.videoAt - start) / 1000 <= seconds + 0.05)
  return {
    src,
    ref,
    time,
    length,
    playing,
    shown,
    selected,
    onLoaded: (video: HTMLVideoElement) => {
      setLength(video.duration)
      const at = selected < 0 ? video.duration : momentOf(selected)
      if (at !== undefined && Number.isFinite(at)) video.currentTime = at
    },
    onTime: (video: HTMLVideoElement) => {
      setTime(video.currentTime)
      if (!video.paused) setSelected(stepAt(video.currentTime))
    },
    setPlaying,
    toggle: () => {
      const video = ref.current
      if (!video) return
      if (video.paused) void video.play()
      else video.pause()
    },
    seekTo: (index: number) => {
      const at = momentOf(index)
      if (ref.current && at !== undefined) ref.current.currentTime = at
    },
    seek: (seconds: number) => {
      if (ref.current) ref.current.currentTime = seconds
      setSelected(stepAt(seconds))
    }
  }
}

const clockOf = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

function VideoFrame({ player, onEnlarge }: { player: Player; onEnlarge?: () => void }) {
  const failing = player.shown.failedStep !== undefined ? player.shown.steps[player.shown.failedStep] : undefined
  const start = player.shown.videos[0]?.fromMs ?? 0
  const at = (step: Step | undefined) => (step?.videoAt === undefined || !player.length ? undefined : Math.min(1, (step.videoAt - start) / 1000 / player.length))
  const failedFrom = at(failing)
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border bg-muted/30">
      <video
        ref={player.ref}
        src={player.src}
        preload="auto"
        onLoadedMetadata={(e) => player.onLoaded(e.currentTarget)}
        onTimeUpdate={(e) => player.onTime(e.currentTarget)}
        onPlay={() => player.setPlaying(true)}
        onPause={() => player.setPlaying(false)}
        onClick={player.toggle}
        className="aspect-video w-full bg-muted object-contain"
      />
      <div className="flex items-center gap-2 px-2 py-1.5">
        <Button variant="ghost" size="icon-xs" aria-label={player.playing ? 'Pause' : 'Play'} onClick={player.toggle}>
          {player.playing ? <PauseIcon className="fill-current" /> : <PlayIcon className="fill-current" />}
        </Button>
        <div
          role="slider"
          tabIndex={0}
          aria-label="Moment of the video"
          aria-valuemin={0}
          aria-valuemax={Math.round(player.length)}
          aria-valuenow={Math.round(player.time)}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            player.seek(((e.clientX - box.left) / box.width) * player.length)
          }}
          className="relative h-1 flex-1 cursor-pointer rounded-full bg-muted-foreground/20"
        >
          {failedFrom !== undefined && <span className="absolute inset-y-0 right-0 rounded-full bg-destructive/30" style={{ left: `${failedFrom * 100}%` }} />}
          <span className="absolute inset-y-0 left-0 rounded-full bg-foreground/70" style={{ width: `${player.length ? (player.time / player.length) * 100 : 0}%` }} />
          {player.shown.steps.map((step, index) => {
            const x = at(step)
            return x === undefined || index === 0 ? null : <span key={index} className="absolute -top-0.5 h-2 w-px bg-background" style={{ left: `${x * 100}%` }} />
          })}
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {clockOf(player.time)} / {clockOf(player.length)}
        </span>
        {onEnlarge && (
          <Button variant="ghost" size="icon-xs" aria-label="Enlarge" onClick={onEnlarge}>
            <ExpandIcon />
          </Button>
        )}
      </div>
    </div>
  )
}

function PictureFrame({ src, onEnlarge }: { src: string; onEnlarge?: () => void }) {
  return (
    <div className="relative overflow-hidden rounded-lg border bg-muted/30">
      <img src={src} alt="The page" className="w-full object-contain" />
      {onEnlarge && (
        <Button variant="ghost" size="icon-xs" aria-label="Enlarge" onClick={onEnlarge} className="absolute right-1.5 bottom-1.5 bg-background/80">
          <ExpandIcon />
        </Button>
      )}
    </div>
  )
}

/** The try's steps, numbered, with how each ended; the one shown lights up. */
function Steps({ steps, selected, onPick, running }: { steps: Step[]; selected: number; onPick?: (index: number) => void; running: boolean }) {
  if (!steps.length) return <p className="px-2 text-sm text-muted-foreground">{running ? 'The steps show as they come.' : 'No step was recorded.'}</p>
  return (
    <ol className="flex flex-col">
      {steps.map((step, index) => {
        const sign = step.failed ? (
          <XIcon aria-label="Failed" className="size-3.5 text-destructive" />
        ) : step.durationMs < 0 ? (
          <LoaderCircleIcon aria-label="Running" className="size-3.5 animate-spin text-muted-foreground" />
        ) : (
          <CheckIcon aria-label="Passed" className="size-3.5 text-success" />
        )
        const inner = (
          <>
            <span className="w-4 shrink-0 text-xs text-muted-foreground tabular-nums">{index + 1}</span>
            <span className="min-w-0 flex-1 truncate">{step.title}</span>
            {sign}
          </>
        )
        const look = cn('flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm', index === selected && 'bg-muted')
        return (
          <li key={index}>
            {onPick ? (
              <button type="button" aria-current={index === selected || undefined} onClick={() => onPick(index)} className={cn(look, 'hover:bg-muted/60')}>
                {inner}
              </button>
            ) : (
              <div className={look}>{inner}</div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

type Tab = 'error' | 'browser' | 'changes' | 'code' | 'output'

/** All that is technical, closed until someone wants it: the error, the browser, the changes, the code, the output. */
function Details({ result, shown }: { result: TestResult; shown: Try }) {
  const [open, setOpen] = useViewState('details', false)
  const [tab, setTab] = useViewState<Tab>('detailsTab', 'error')
  const failure = shown.failures[0]
  const tabs: [Tab, string][] = [
    ['error', 'Error'],
    ['browser', 'Browser'],
    ['changes', 'Changes'],
    ['code', 'Code'],
    ['output', 'Output']
  ]
  const shownTab = tab === 'error' && !failure ? 'browser' : tab
  return (
    <div className={cn('flex shrink-0 flex-col border-t', open && 'max-h-[60%]')}>
      {open ? (
        <Tabs value={shownTab} onValueChange={(v) => setTab(v as Tab)} className="flex min-h-0 flex-col gap-0">
          <div className="flex items-center gap-2 px-2 py-1.5">
            <TabsList variant="line" className="flex-1 justify-start">
              {tabs.map(([key, label]) => (
                <TabsTrigger key={key} value={key} disabled={key === 'error' && !failure} className="flex-none">
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
            <Button variant="ghost" size="icon-xs" aria-label="Close the details" onClick={() => setOpen(false)}>
              <ChevronUpIcon className="rotate-180" />
            </Button>
          </div>
          <div className="min-h-0 overflow-y-auto px-4 pt-2 pb-4">
            <TabsContent value="error">{failure && <ErrorTab failure={failure} />}</TabsContent>
            <TabsContent value="browser">
              <BrowserTab shown={shown} reading={result.traceToRead} />
            </TabsContent>
            <TabsContent value="changes">
              <ChangesTab result={result} />
            </TabsContent>
            <TabsContent value="code">
              <CodeTab shown={shown} />
            </TabsContent>
            <TabsContent value="output">
              <OutputTab shown={shown} />
            </TabsContent>
          </div>
        </Tabs>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="flex h-9 items-center justify-between px-4 text-xs text-muted-foreground hover:text-foreground">
          Details
          <ChevronUpIcon className="size-3.5" />
        </button>
      )}
    </div>
  )
}

function Facts({ rows }: { rows: [string, ReactNode, string?][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
      {rows.map(([label, value, className]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className={cn('min-w-0 font-mono text-xs leading-5 break-words', className)}>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const Heading = ({ children }: { children: ReactNode }) => <h2 className="mt-3 mb-1.5 text-xs text-muted-foreground first:mt-0">{children}</h2>
const Quiet = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>

function ErrorTab({ failure }: { failure: TestResult['projects'][number]['tries'][number]['failures'][number] }) {
  const rows: [string, ReactNode, string?][] = []
  if (failure.expected !== undefined) rows.push(['Expected', failure.expected])
  if (failure.found !== undefined) rows.push(['Found', failure.found, 'text-destructive'])
  if (failure.element) rows.push(['Element', failure.element])
  if (failure.waitedMs !== undefined) rows.push(['Waited', duration(failure.waitedMs)])
  return (
    <div className="flex flex-col gap-3">
      {rows.length > 0 && <Facts rows={rows} />}
      <CodeBlock size="sm">
        <CodeBlockHeader>
          <CodeBlockTitle>Playwright’s message</CodeBlockTitle>
          <CodeBlockActions>
            <CodeBlockCopyButton value={failure.message} />
          </CodeBlockActions>
        </CodeBlockHeader>
        <CodeBlockContent wrap>{failure.message}</CodeBlockContent>
      </CodeBlock>
    </div>
  )
}

function BrowserTab({ shown, reading }: { shown: Try; reading?: boolean }) {
  const facts = shown.browser
  if (!facts) return <Quiet>{reading ? 'Reading the trace…' : 'This try kept no trace, so what the browser said is not known.'}</Quiet>
  const failed = facts.requests.filter((r) => r.failure || (r.status ?? 0) >= 400)
  if (!failed.length && !facts.console.length) return <Quiet>No request failed and nothing was written to the console.</Quiet>
  return (
    <div className="flex flex-col">
      {failed.length > 0 && (
        <>
          <Heading>Failed requests</Heading>
          {failed.map((r, index) => (
            <p key={index} className="flex gap-3 font-mono text-xs leading-5">
              <span className="min-w-0 flex-1 truncate">
                {r.method} {r.path}
              </span>
              <span className="text-destructive">{r.status ?? r.failure}</span>
            </p>
          ))}
        </>
      )}
      {facts.console.length > 0 && (
        <>
          <Heading>Console</Heading>
          {facts.console.map((c, index) => (
            <p key={index} className="flex gap-3 font-mono text-xs leading-5">
              <span className="min-w-0 flex-1 break-words">{c.text}</span>
              {c.at && <span className="shrink-0 text-muted-foreground">{c.at}</span>}
            </p>
          ))}
        </>
      )}
    </div>
  )
}

function ChangesTab({ result }: { result: TestResult }) {
  const change = result.change
  if (!change) return <Quiet>It has not passed yet in this session, so there is nothing to compare with.</Quiet>
  if (!change.files.length) return <Quiet>No file changed since it passed at {clock(change.passedAt)}.</Quiet>
  return (
    <div className="flex flex-col">
      <Heading>Changed since it passed at {clock(change.passedAt)}</Heading>
      {change.files.map((f) => {
        const slash = f.path.lastIndexOf('/')
        return (
          <button key={f.path} type="button" disabled={f.status === 'deleted'} onClick={() => act(() => showInFiles(f.path))} className="flex h-7 items-center gap-2 rounded-md px-1 text-left text-sm hover:bg-muted/60 disabled:hover:bg-transparent">
            <span className={cn('truncate', f.status === 'deleted' && 'line-through')}>{f.path.slice(slash + 1)}</span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{f.path.slice(0, Math.max(0, slash))}</span>
            {f.added !== undefined && <span className="text-xs text-success tabular-nums">+{f.added}</span>}
            {f.removed !== undefined && <span className="text-xs text-destructive tabular-nums">−{f.removed}</span>}
            {f.at && <span className="w-20 text-right text-xs text-muted-foreground">{clock(f.at)}</span>}
          </button>
        )
      })}
    </div>
  )
}

function CodeTab({ shown }: { shown: Try }) {
  if (!shown.code.length) return <Quiet>The code around it could not be read.</Quiet>
  return (
    <div className="flex flex-col gap-3">
      {shown.code.map((excerpt) => (
        <CodeBlock key={`${excerpt.file}:${excerpt.from}`} size="sm">
          <CodeBlockHeader>
            <CodeBlockTitle>{excerpt.file}</CodeBlockTitle>
            <CodeBlockActions>
              <Button variant="ghost" size="xs" onClick={() => act(() => showInFiles(excerpt.file, { line: excerpt.failing ?? excerpt.from }))}>
                Show in Files
              </Button>
            </CodeBlockActions>
          </CodeBlockHeader>
          <CodeBlockContent lineNumbers startLine={excerpt.from}>
            {excerpt.lines.map((line, index) => (
              <CodeBlockLine key={index} variant={excerpt.from + index === excerpt.failing ? 'removed' : 'default'}>
                {line}
              </CodeBlockLine>
            ))}
          </CodeBlockContent>
        </CodeBlock>
      ))}
    </div>
  )
}

function OutputTab({ shown }: { shown: Try }) {
  if (!shown.printed && !shown.server) return <Quiet>Neither the test nor the project’s server printed anything.</Quiet>
  return (
    <div className="flex flex-col gap-3">
      {shown.printed && (
        <section>
          <Heading>Printed by the test</Heading>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>{shown.printed}</CodeBlockContent>
          </CodeBlock>
        </section>
      )}
      {shown.server && (
        <section>
          <Heading>The server</Heading>
          <CodeBlock size="sm">
            <CodeBlockContent wrap>{shown.server}</CodeBlockContent>
          </CodeBlock>
        </section>
      )}
    </div>
  )
}
