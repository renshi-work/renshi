import { agentPermission, AGENT_NAMES, permissionLabel } from '../../agents/shared'
import { defaultEnvironment, findEnvironment } from '../../../shared/core/environments'
import { isNoProject, NO_PROJECT_NAME } from '../../../shared/core/no-project'
import type { Project, ProjectSettings } from '../../../shared/core/projects'
import { hasUntrusted, untrusted, UNTRUSTED_RULE } from '../../../shared/core/untrusted'
import {
  clock,
  dayWords,
  localMoment,
  momentLabel,
  momentWords,
  nextTime,
  routineLink,
  runActive,
  runLength,
  scheduleWords,
  type Routine,
  type RoutineAllowance,
  type RoutineAsk,
  type RoutineRun,
  type RoutineSchedule,
  type RoutineSetup,
  type RoutineState,
  type RoutineMissed,
  type RoutineTell
} from '../shared'

/** What naming a routine's place and model takes of the app. */
export interface RoutineNames {
  projects(): Pick<Project, 'path' | 'name' | 'git'>[]
  projectSettings(path: string): ProjectSettings | undefined
  /** The model a setup runs, as the pickers name it. */
  modelName(setup: Pick<RoutineSetup, 'provider' | 'model'>): string
}

const TELL: Record<RoutineTell, string> = { always: 'After every run', finds: 'When it finds something', stuck: 'Only when it is stuck' }
const MISSED: Record<RoutineMissed, string> = { run: 'Run once when Renshi opens', skip: 'Skip it' }

/** A routine's name as a link, its brackets escaped. */
export const linked = ({ id, name }: Pick<Routine, 'id' | 'name'>) => `[${name.replace(/[[\]\\]/g, '\\$&')}](${routineLink(id)})`

/** "renshi", the folder's name for a project no longer in Renshi. */
export function projectName(names: RoutineNames, path: string): string {
  if (isNoProject(path)) return NO_PROJECT_NAME
  return names.projects().find((p) => p.path === path)?.name ?? path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
}

/** "renshi, on a new branch, in Staging, with Opus 5.5 and Auto": the environment only when it is not the project's default one. */
export function runsIn(names: RoutineNames, setup: RoutineSetup): string {
  const settings = names.projectSettings(setup.project)
  const environment = isNoProject(setup.project) ? undefined : findEnvironment(settings, setup.environment)
  return [
    projectName(names, setup.project),
    ...(isNoProject(setup.project) ? [] : [setup.worktree ? 'on a new branch' : 'in its folder']),
    ...(environment && environment.id !== defaultEnvironment(settings).id ? [`in ${environment.name}`] : []),
    `with ${names.modelName(setup)} and ${permissionLabel(setup.provider, agentPermission(setup.provider, setup.permissionMode))}`
  ].join(', ')
}

/** "Weekdays at 09:00", "Once, on Fri 18 Dec at 17:00". */
export function whenWords(schedule: RoutineSchedule, now: number): string {
  const at = schedule.kind === 'once' ? localMoment(schedule.at) : undefined
  return at === undefined ? scheduleWords(schedule) : `Once, ${momentWords(at, now)}`
}

/** With its first run, whose time the schedule already says: "Weekdays at 09:00, first tomorrow, Thu 17 Dec". */
function whenFirst(schedule: RoutineSchedule, now: number): string {
  const words = whenWords(schedule, now)
  const first = schedule.kind === 'once' ? undefined : nextTime(schedule, now)
  if (first === undefined) return words
  const moment = momentWords(first, now)
  if (schedule.kind === 'hourly') return `${words}, first ${moment}`
  const day = moment.slice(0, -` at ${clock(first)}`.length)
  return `${words}, first ${day === 'tomorrow' ? `${day}, ${dayWords(first, now)}` : day}`
}

// ---- the approval cards -----------------------------------------------------------------------------------

type Row = RoutineAsk['rows'][number]

export function createAsk(names: RoutineNames, draft: RoutineSetup & Pick<Routine, 'name' | 'message' | 'schedule' | 'tell' | 'missed'>, now: number): RoutineAsk {
  const rows: Row[] = [
    { label: 'When', value: whenFirst(draft.schedule, now) },
    { label: 'Message', value: draft.message },
    { label: 'Runs in', value: runsIn(names, draft) }
  ]
  if (draft.tell !== 'always') rows.push({ label: 'Tell me', value: TELL[draft.tell] })
  if (draft.missed !== 'run') rows.push({ label: 'If missed', value: MISSED[draft.missed] })
  return { routineAsk: true, title: 'Create this routine?', confirm: 'Create', rows }
}

/**
 * Only what changes, before and after; no rows when nothing does. `widens`: the chat that asks may do less than the
 * routine, so the card also says what its runs may do.
 */
export function changeAsk(names: RoutineNames, before: Routine, after: Routine, now: number, widens = false): RoutineAsk {
  const rows = (
    [
      ['Name', before.name, after.name],
      ['When', whenWords(before.schedule, now), whenWords(after.schedule, now)],
      ['Message', before.message, after.message],
      ['Runs in', runsIn(names, before), runsIn(names, after)],
      ['Tell me', TELL[before.tell], TELL[after.tell]],
      ['If missed', MISSED[before.missed], MISSED[after.missed]]
    ] as const
  ).flatMap(([label, was, value]): Row[] => (was === value ? [] : [{ label, value, before: was }]))
  if (widens && rows.length && !rows.some((row) => row.label === 'Runs in')) rows.push({ label: 'Runs in', value: runsIn(names, after) })
  return { routineAsk: true, title: `Change “${before.name}”?`, confirm: 'Change', rows }
}

export function deleteAsk(routine: Routine, runs: RoutineRun[], now: number): RoutineAsk {
  const sessions = new Set(runs.flatMap((run) => run.sessionId ?? [])).size
  const rows: Row[] = [{ label: 'When', value: `${whenWords(routine.schedule, now)}${routine.paused ? ', paused' : ''}` }]
  if (sessions) rows.push({ label: 'Runs', value: sessions === 1 ? 'Its past session stays where it is' : `Its ${sessions} past sessions stay where they are` })
  return { routineAsk: true, title: `Delete “${routine.name}”?`, confirm: 'Delete', destructive: true, rows }
}

// ---- what the agent reads --------------------------------------------------------------------------------

/** "Wednesday 2026-12-16, 10:21". */
export function nowWords(now: number): string {
  const d = new Date(now)
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  return `${days[d.getDay()]} ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}, ${clock(now)}`
}

/** "Next run tomorrow at 09:00", "Paused until Mon 4 Jan 2027", "Over: it ran its only time". */
export function nextWords(routine: Pick<RoutineState, 'paused' | 'pausedUntil' | 'nextAt'>, now: number): string {
  if (routine.paused) return routine.pausedUntil === undefined ? 'Paused until the user resumes it' : `Paused until ${momentWords(routine.pausedUntil, now).replace(/^on /, '')}`
  return routine.nextAt === undefined ? 'Over: no run to come' : `Next run ${momentWords(routine.nextAt, now)}`
}

const ABSENT = { closed: 'Renshi was closed', asleep: 'the computer was asleep', busy: 'the run before it was still going' }

/** How a run went. What it found or waits for comes from an agent that read pages and tickets: fenced. */
export function runWords(run: RoutineRun, now: number): string {
  const said = (text: string | undefined) => (text ? `: ${untrusted('a past run', text)}` : '')
  const length = run.startedAt !== undefined && (run.endedAt !== undefined || runActive(run)) ? runLength((run.endedAt ?? now) - run.startedAt) : undefined
  const took = length ? ` after ${length}` : ''
  const late = run.late ? ` (late: ${ABSENT[run.late]})` : ''
  switch (run.state) {
    case 'running':
      return `running${length ? ` for ${length}` : ''}${late}`
    case 'waiting':
      return `waits for the user's ${run.waits?.for === 'question' ? 'answer' : 'approval'}${late}${said(run.waits?.text)}`
    case 'done':
      return `done${took}${late}${run.quiet ? ', nothing to report' : said(run.result)}`
    case 'stopped':
      return `stopped by the user${took}${late}`
    case 'failed':
      return `failed${took}${late}${said(run.error)}`
    case 'missed':
      return `did not run${run.missed ? `: ${ABSENT[run.missed]}` : ''}`
  }
}

const allowanceWords = ({ tool, what }: RoutineAllowance) =>
  what ? `${tool}: ${what}` : tool === 'Edit' ? "every file edit in the session's folder" : tool

/** The rule about fenced text first, when there is some. */
const withRule = (text: string) => (hasUntrusted(text) ? `${UNTRUSTED_RULE}\n\n${text}` : text)

export function listWords(names: RoutineNames, routines: RoutineState[], runs: RoutineRun[], now: number): string {
  const head = `It is now ${nowWords(now)} on this computer; schedules are in its local time.`
  if (!routines.length) return `${head}\nNo routine.`
  const lines = routines.map((routine) => {
    const last = runs.find((run) => run.routineId === routine.id)
    return [
      `- ${linked(routine)} (id ${routine.id}), in ${projectName(names, routine.project)}: ${whenWords(routine.schedule, now)}.`,
      `${nextWords(routine, now)}.`,
      last ? `Last run ${momentWords(last.due, now)}: ${runWords(last, now)}.` : 'It has not run yet.'
    ].join(' ')
  })
  return withRule(`${head}\n${lines.join('\n')}`)
}

/** How many runs `read_routine` gives. */
const RUNS = 20

export function routineWords(names: RoutineNames, routine: RoutineState, runs: RoutineRun[], now: number): string {
  const lines = [
    `${linked(routine)} (id ${routine.id}). It is now ${nowWords(now)}.`,
    `When: ${whenWords(routine.schedule, now)}. ${nextWords(routine, now)}.`,
    `Runs in: ${runsIn(names, routine)} (${AGENT_NAMES[routine.provider]}${routine.effort ? `, effort ${routine.effort}` : ''}).`,
    `Tell the user: ${TELL[routine.tell]}. If missed: ${MISSED[routine.missed]}.`,
    `Allowed without asking: ${routine.allowed.length ? `${routine.allowed.map(allowanceWords).join('; ')} (the user takes these back on the routine's page)` : 'nothing added'}.`,
    `Message:\n${routine.message}`,
    runs.length
      ? `${runs.length > RUNS ? `Last ${RUNS} of ${runs.length} runs` : 'Runs'}, newest first:\n${runs
          .slice(0, RUNS)
          .map((run) => `- ${momentLabel(run.due, now)}${run.by === 'schedule' ? '' : ' (started by hand)'}: ${runWords(run, now)}`)
          .join('\n')}`
      : 'It has not run yet.'
  ]
  return withRule(lines.join('\n\n'))
}
