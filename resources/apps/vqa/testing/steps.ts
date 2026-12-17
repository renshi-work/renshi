import type { RawStep, RawTry } from './reporter'
import type { TraceFacts } from './trace'
import type { KeptFile, Step, Try } from './types'
import { failureOf, failuresOf, stepTitle } from './words'

/** A try as Playwright reported it, made into what the pages and the agent read: its steps, failures and files. */

const unfinished = (step: RawStep) => step.durationMs < 0
const broke = (step: RawStep) => !!step.failed || unfinished(step)
/** Playwright's own work around a test (hooks, fixtures, attaching files): shown only when it is what failed. */
const own = (step: RawStep) => /^(?:hook|fixture|attach|test\.attach)$/.test(step.category) || /^attach "/i.test(step.title)

const some = (steps: RawStep[] | undefined, test: (step: RawStep) => boolean): boolean => !!steps?.some((s) => test(s) || some(s.steps, test))

/** When the test's pages were opened, the first one first: where their videos begin. */
export function pageStarts(steps: RawStep[]): number[] {
  const out: number[] = []
  const walk = (list: RawStep[]) => {
    for (const step of list) {
      if (/^(?:browserContext\.newPage|browser\.newPage|Create page)$/.test(step.title)) out.push(step.startMs)
      else walk(step.steps ?? [])
    }
  }
  walk(steps)
  return out.sort((a, b) => a - b)
}

/**
 * The steps to show, in words, and the place of the one that failed. `video`: where the first video begins, in ms from the
 * try's start. `pictures`: the page at the end of a step, by its place in `raw.steps`.
 */
export function shownSteps(raw: Pick<RawTry, 'steps' | 'errors' | 'durationMs' | 'status'>, video?: number, pictures: Record<string, string> = {}): { steps: Step[]; failedStep?: number } {
  const failed = raw.status === 'failed' || raw.status === 'timedOut'
  const kept = raw.steps.filter((s) => !own(s) || (failed && broke(s)))
  const error = raw.errors.find((e) => e.file && e.line)
  const here = (s: RawStep) => !!error && s.file === error.file && s.line === error.line
  // Before 1.59 a check does not say of what: the error it ended with does.
  const checked = error && failureOf(error).element
  const shape = (s: RawStep): Step => ({
    title: stepTitle(failed && s.failed && s.category === 'expect' && checked && here(s) ? { ...s, subtitle: checked } : s),
    startMs: s.startMs,
    durationMs: unfinished(s) ? Math.max(0, raw.durationMs - s.startMs) : s.durationMs,
    ...(s.file && { file: s.file, line: s.line }),
    ...(failed && broke(s) && { failed: true }),
    ...(video !== undefined && { videoAt: Math.max(0, s.startMs - video) }),
    ...(s.steps?.length && { steps: s.steps.filter((c) => !own(c) || (failed && broke(c))).map(shape) })
  })
  const steps = kept.map((s) => {
    const picture = pictures[raw.steps.indexOf(s)]
    return { ...shape(s), ...(picture && { picture }) }
  })
  if (!failed) return { steps }
  // An error the test caught leaves a failed step too: the one that counts holds the place of the first error, else it is the last.
  const places = kept.flatMap((s, i) => (broke(s) ? [i] : []))
  const failedStep = places.find((i) => here(kept[i]) || some(kept[i].steps, (s) => broke(s) && here(s))) ?? places.at(-1)
  return { steps, ...(failedStep !== undefined && { failedStep }) }
}

/** The name of the step a test was at, for "at the step “Pay”": the one the code names, else what it did. */
const stepAt = (steps: Step[], place: number | undefined) => (place === undefined ? undefined : steps[place].title)

/** One try, whole. `server`: what the project's server printed meanwhile. */
export function tryOf(raw: RawTry, server?: string, facts?: TraceFacts): Try {
  const of = (test: (file: KeptFile) => boolean) => raw.files.filter(test)
  const videoFiles = of((f) => f.type.startsWith('video/'))
  const trace = raw.files.find((f) => f.name === 'trace')
  const outline = raw.files.find((f) => f.name === 'error-context')
  const pictures = of((f) => f.type.startsWith('image/'))
  const starts = pageStarts(raw.steps)
  const videos = videoFiles.map((file, i) => ({ ...file, fromMs: starts[i] ?? starts[0] ?? 0 }))
  const { steps, failedStep } = shownSteps(raw, videos.length ? videos[0].fromMs : undefined, facts?.pictures)
  return {
    retry: raw.retry,
    verdict: raw.status === 'timedOut' ? 'timed-out' : raw.status === 'interrupted' ? 'not-run' : raw.status,
    startedAt: raw.startedAt,
    durationMs: raw.durationMs,
    steps,
    ...(failedStep !== undefined && { failedStep }),
    failures: failuresOf(raw.errors, stepAt(steps, failedStep)),
    code: raw.code,
    ...(raw.printed.trim() && { printed: raw.printed }),
    ...(server && { server }),
    videos,
    pictures,
    ...(facts && { browser: { console: facts.console, requests: facts.requests } }),
    ...(trace && { trace }),
    ...(outline && { outline }),
    files: raw.files.filter((f) => f !== trace && f !== outline && !videoFiles.includes(f) && !pictures.includes(f))
  }
}

/** A try that runs now, from the steps it has written (`live/<n>.ndjson`). */
export function liveTry(lines: string[], retry: number, startedAt: number, now: number): Try {
  const steps = new Map<number, RawStep>()
  for (const line of lines) {
    try {
      const { s, ...step } = JSON.parse(line) as RawStep & { s: number }
      steps.set(s, { ...steps.get(s)!, ...step })
    } catch {
      /* the last line is being written */
    }
  }
  const shown = [...steps.values()].filter((s) => s.title && !own(s))
  return {
    retry,
    verdict: 'running',
    startedAt,
    durationMs: now - startedAt,
    steps: shown.map((s) => ({
      title: stepTitle(s),
      startMs: s.startMs,
      // -1 until it ends: the pages show it as the one running.
      durationMs: s.durationMs,
      ...(s.file && { file: s.file, line: s.line }),
      ...(s.failed && { failed: true })
    })),
    failures: [],
    code: [],
    videos: [],
    pictures: [],
    files: []
  }
}

const clock = (at: number) => new Date(at).toTimeString().slice(0, 8)

/** What the server printed between two times, each line with its hour. */
export function serverOutput(lines: string[], from: number, to: number): string | undefined {
  const out: string[] = []
  for (const line of lines) {
    try {
      const { at, text } = JSON.parse(line) as { at: number; text: string }
      if (at >= from && at <= to) out.push(...text.trimEnd().split('\n').map((l) => `${clock(at)}  ${l}`))
    } catch {
      /* the last line is being written */
    }
  }
  return out.length ? out.slice(-300).join('\n') : undefined
}
