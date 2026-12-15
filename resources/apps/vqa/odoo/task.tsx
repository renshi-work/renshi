import { useEffect, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  AppToolbar,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Skeleton,
  toast
} from '@renshi/ui'
import { attachToChat, draggable, openUrl, setTitle, startSession, useChatOnScreen, useEmbedded, useQuery } from '@renshi/app'
import {
  CalendarIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  ClockIcon,
  CircleIcon,
  ExternalLinkIcon,
  ListTodoIcon,
  MailIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  PhoneIcon,
  PlayIcon,
  PlusIcon,
  TriangleAlertIcon,
  UploadIcon,
  UsersIcon
} from 'lucide-react'
import { ActivitySection, intoView, type Marked } from './chatter'
import { odoo } from './data'
import { taskItem, taskPath } from './items'
import { deadlineLabel, shortcutKey } from './listing'
import { TaskContextMenu, TaskMenuItems, useOdooBasics, useStartIn, type TaskMenuActions } from './menu'
import { Assignees, asOdooError, attempt, DeadlineLabel, isRefusal, PriorityMark, Said, StateMark, Trouble, undoable, type Loaded } from './parts'
import { Prose, siteOf } from './prose'
import { useOdooOptional, type TaskLinkState } from './shared'
import { TaskSide } from './task-side'
import { isClosed, OdooError, SETTABLE_STATES, STATES, type Me, type Ref, type State, type Task, type TaskDetail, type Todo } from './types'

/**
 * `/tasks/:id`: one task, for someone who has to do the work. Top to bottom: project, number, title, then state, stage,
 * assignees and deadline (state and stage are buttons); Waiting for…; the description; sub-tasks; To-dos; Activity. On
 * the right (below when the pane is narrow, as in a session's workspace): sessions, Details, Time, Followers, Open in
 * Odoo. In Renshi's Notifications it shows without its top row (`useEmbedded`).
 *
 * Where a notification opens it: `?comment=<id>` outlines a comment, `?todo=<id>` a to-do, `?history=<id>` a line of
 * History (`?activity=history` opens History).
 */

/** What Start session offers: an Odoo task has no type, so the same for all. Its name, and the words after the task. */
const STARTS = [
  ['Work on it', 'Work on this task: do what it asks, then say what you changed.'],
  ['Test it', 'Test this task and report what works and what does not.'],
  ['Write test cases', 'Draft test cases for this task from its description.'],
  ['Review the description', 'Review its description: what is unclear, missing or cannot be tested?']
] as const

/** The tasks opened since the app started: one comes back at once (and stays readable offline), and refreshes quietly. */
const seen = new Map<number, { value: TaskDetail; at: number }>()

const number = (text: string | null) => (text && /^\d+$/.test(text) ? Number(text) : undefined)

export function TaskPage() {
  const { id: param = '' } = useParams()
  const id = Number(param)
  const navigate = useNavigate()
  const embedded = useEmbedded()
  const from = (useLocation().state as TaskLinkState)?.list
  const shared = useOdooOptional()
  const { me, priorities } = useOdooBasics()
  const [search] = useSearchParams()
  const marked: Marked & { todo?: number } = {
    comment: number(search.get('comment')),
    history: number(search.get('history')),
    historyTab: search.get('activity') === 'history',
    todo: number(search.get('todo'))
  }

  // Kept for the installation's other pages (a session's tab shows it at once), asked again each time.
  const load = useQuery(
    async () => {
      // An address that names no task answers as a number Odoo does not have.
      const result: Loaded<TaskDetail> = Number.isSafeInteger(id) && id > 0 ? await attempt(() => odoo.task(id)) : { error: new OdooError('missing', `No #${param}`) }
      if (!result.error) seen.set(id, result)
      return { param, error: result.error, result: result.error ? undefined : result }
    },
    [param],
    { key: 'task' }
  )
  const answer = load.data?.param === param ? load.data : undefined
  // "No #9914": it does not exist, or the user may not see it. Offline, the last one read stays readable.
  const missing = answer?.error?.kind === 'missing'
  const error = missing ? undefined : answer?.error
  const last = missing ? undefined : (answer?.result ?? seen.get(id))

  // Changes made here show at once, until Odoo gives a later version of the task.
  const [local, setLocal] = useState<{ on?: string; value: Partial<Task> }>({ value: {} })
  const loaded = last?.value
  const version = loaded && `${loaded.id} ${loaded.updated}`
  const task = loaded && { ...(shared ? shared.patched(loaded) : loaded), ...(local.on === version ? local.value : {}) }
  const patch = (value: Partial<Task>) => {
    setLocal((l) => ({ on: version, value: { ...(l.on === version ? l.value : {}), ...value } }))
    shared?.patch(id, value)
  }

  const title = task ? `#${task.id} ${task.title}` : `#${param}`
  useEffect(() => void setTitle(title), [title])

  // "This item can't be opened", over the page. A kept answer shows before this page asks again: thrown then, the page
  // would never ask, and Try again would find the same answer.
  const [asked, setAsked] = useState<string>()
  useEffect(() => setAsked(param), [param])
  if (missing && asked === param && !load.loading) throw new Response(null, { status: 404 })

  const own = task?.id
  useEffect(() => {
    if (own) shared?.setFocus(own)
    // Once per task opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [own])

  // Stepping replaces the page (no Back step per task) and keeps the list it came from.
  const index = from ? from.ids.indexOf(id) : -1
  const step = (by: number) => {
    const other = index >= 0 ? from?.ids[index + by] : undefined
    return other ? () => void navigate(taskPath(other), { replace: true, state: { list: from } }) : undefined
  }
  const prev = step(-1)
  const next = step(1)

  // In Notifications the keys are the list's.
  useEffect(() => {
    if (embedded) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !shortcutKey(e)) return
      if (e.key === 'j') next?.()
      else if (e.key === 'k') prev?.()
      else if (e.key === 'Escape') void (from ? navigate(-1) : navigate('/'))
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const [logOpen, setLogOpen] = useState(false)
  const actions: TaskMenuActions = {
    // The menu tells before Odoo answers: the page reads the task (and its History) again a moment later.
    changed: (value) => {
      patch(value)
      setTimeout(load.reload, 1500)
    },
    logTime: () => setLogOpen(true)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* A task that cannot be read leaves nothing to put in it. */}
      {(task || !error || (from && index >= 0)) && (
        <AppToolbar>
          <div className="@container flex min-w-0 flex-1 items-center gap-1.5">
            {from && index >= 0 && (
              <>
                <Button size="icon-sm" variant="ghost" aria-label="Previous task" disabled={!prev} onClick={prev}>
                  <ChevronUpIcon />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label="Next task" disabled={!next} onClick={next}>
                  <ChevronDownIcon />
                </Button>
                <span className="hidden shrink-0 pl-1 text-xs text-muted-foreground tabular-nums @lg:inline">
                  {index + 1} / {from.ids.length} in {from.name}
                </span>
              </>
            )}
          </div>
          {task && <Actions task={task} actions={actions} />}
        </AppToolbar>
      )}
      {task ? (
        <Page
          task={task}
          me={me}
          levels={priorities?.length ?? 2}
          marked={marked}
          reload={load.reload}
          patch={patch}
          actions={actions}
          logOpen={logOpen}
          setLogOpen={setLogOpen}
          trouble={error && last && <Trouble error={error} stale={last.at} shown="this task" onRetry={load.reload} />}
        />
      ) : error ? (
        <div className="flex flex-1 flex-col p-4">
          <Trouble error={error} onRetry={load.reload} />
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}
    </div>
  )
}

/** The toolbar's right side: Start session (Attach to chat next to a chat), then the task's menu. */
function Actions({ task, actions }: { task: TaskDetail; actions: TaskMenuActions }) {
  const chat = useChatOnScreen()
  const item = taskItem(task, task)
  const startIn = useStartIn(task)
  const start = async (prompt?: string) => void (await startSession(item, { ...(prompt && { prompt }), ...(await startIn()) }))
  return (
    <>
      {chat ? (
        <Button size="sm" onClick={() => attachToChat(item)}>
          <PaperclipIcon data-icon="inline-start" />
          Attach to chat
        </Button>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm">
              <PlayIcon data-icon="inline-start" />
              Start session
              <ChevronDownIcon data-icon="inline-end" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>New session on #{task.id}</DropdownMenuLabel>
            {STARTS.map(([name, prompt]) => (
              <DropdownMenuItem key={name} onSelect={() => void start(prompt)}>
                <PlayIcon />
                {name}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void start()}>
              <PlusIcon />
              Just open a session
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="More">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <TaskMenuItems task={task} actions={actions} />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

const Section = ({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) => (
  <section className="flex min-w-0 flex-col gap-2">
    <h3 className="flex items-baseline gap-2 text-xs font-medium text-muted-foreground">
      {title}
      {aside && <span className="truncate font-normal opacity-75">{aside}</span>}
    </h3>
    {children}
  </section>
)

/** Odoo's refusal of a change made on this page: nothing changed, one plain sentence, Odoo's own under it. */
type Refusal = { line: string; error: OdooError }

interface PageProps {
  task: TaskDetail
  me?: Me
  levels: number
  marked: Marked & { todo?: number }
  reload: () => void
  patch: (value: Partial<Task>) => void
  actions: TaskMenuActions
  logOpen: boolean
  setLogOpen: (open: boolean) => void
  trouble?: ReactNode
}

/** One column when the pane is narrow (a session's workspace, Notifications), the side on the right when it is wide. */
function Page({ task, me, levels, marked, reload, patch, actions, logOpen, setLogOpen, trouble }: PageProps) {
  const [refusal, setRefusal] = useState<Refusal>()
  const site = siteOf(task.url)
  const key = `#${task.id}`

  /** Shown at once, put back if Odoo refuses (said on the page), then Undo on the toast. */
  const change = (next: Partial<Task>, back: Partial<Task>, run: () => Promise<unknown>, undo: () => Promise<unknown>, said: string, refused: string) => {
    setRefusal(undefined)
    patch(next)
    run().then(
      () => {
        reload()
        undoable(said, async () => {
          patch(back)
          try {
            await undo()
          } finally {
            reload()
          }
        })
      },
      (error: unknown) => {
        patch(back)
        setRefusal({ line: refused, error: asOdooError(error) })
      }
    )
  }
  const toState = (state: State) =>
    state !== task.state &&
    change({ state }, { state: task.state }, () => odoo.setState(task.id, state), () => odoo.setState(task.id, task.state), `${key} is ${STATES[state].toLowerCase()}`, `Odoo refused to change the state of ${key}.`)
  const toStage = (stage: Ref) =>
    stage.id !== task.stage?.id &&
    change(
      { stage },
      { stage: task.stage },
      () => odoo.setStage(task.id, stage.id),
      () => (task.stage ? odoo.setStage(task.id, task.stage.id) : Promise.resolve()),
      `${key} moved to ${stage.name}`,
      `Odoo refused to move ${key} to ${stage.name}.`
    )

  return (
    <div className="@container min-h-0 flex-1">
      <div className="flex h-full flex-col overflow-y-auto @3xl:flex-row @3xl:overflow-hidden">
        <div className="min-w-0 p-4 @3xl:flex-1 @3xl:overflow-y-auto @3xl:px-7 @3xl:pt-5 @3xl:pb-10">
          <div className="mx-auto flex max-w-3xl flex-col gap-5">
            {trouble}
            <header className="flex flex-col gap-2">
              <Crumb task={task} actions={actions} />
              <TaskContextMenu task={task} actions={actions}>
                <h2 className="flex items-start gap-1.5 self-start text-base font-semibold wrap-break-word">
                  <PriorityMark priority={task.priority} levels={levels} className="mt-1" />
                  <span className="min-w-0">{task.title}</span>
                </h2>
              </TaskContextMenu>
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-muted-foreground">
                <StateButton task={task} onPick={toState} />
                {task.project && <StageButton task={task} onPick={toStage} />}
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <Assignees users={task.assignees} />
                  <span className="truncate">{task.assignees.map((a) => (a.id === me?.id ? 'You' : a.name.split(/\s+/)[0])).join(', ') || 'No one'}</span>
                </span>
                {task.deadline && (
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarIcon className="size-3.5" />
                    <DeadlineLabel deadline={task.deadline} state={task.state} />
                  </span>
                )}
              </div>
            </header>
            {refusal && <RefusalAlert refusal={refusal} url={task.url} onDismiss={() => setRefusal(undefined)} />}
            {task.waitingFor.length > 0 && <WaitingFor task={task} />}
            {task.description && <Prose html={task.description} site={site} />}
            {task.subtaskLines.length > 0 && <Subtasks task={task} />}
            {task.todos.length > 0 && <Todos task={task} marked={marked.todo} reload={reload} />}
            <ActivitySection key={task.id} task={task} marked={marked} reload={reload} />
          </div>
        </div>
        <aside className="flex flex-col gap-6 border-t px-4 pt-5 pb-7 @3xl:w-76 @3xl:shrink-0 @3xl:overflow-y-auto @3xl:border-t-0 @3xl:border-l @3xl:px-5">
          <TaskSide task={task} me={me} reload={reload} logOpen={logOpen} setLogOpen={setLogOpen} />
        </aside>
      </div>
    </div>
  )
}

/** Its project, the task it is a sub-task of, and its number (which drags the task onto a chat). */
function Crumb({ task, actions }: { task: TaskDetail; actions: TaskMenuActions }) {
  const navigate = useNavigate()
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      {task.project && <span className="min-w-0 truncate">{task.project.name}</span>}
      {task.parent && (
        <>
          <ChevronRightIcon className="size-3 shrink-0" />
          <button type="button" className="min-w-0 truncate hover:text-foreground" onClick={() => task.parent && void navigate(taskPath(task.parent.id))}>
            #{task.parent.id} {task.parent.name}
          </button>
        </>
      )}
      <TaskContextMenu task={task} actions={actions}>
        <span className="shrink-0 cursor-grab font-mono" {...draggable(taskItem(task, task))}>
          {task.project || task.parent ? '· ' : ''}#{task.id}
        </span>
      </TaskContextMenu>
    </div>
  )
}

// ---- state and stage ----

function StateButton({ task, onPick }: { task: Task; onPick: (state: State) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="max-w-full min-w-0">
          <StateMark state={task.state} />
          <span className="truncate">{STATES[task.state]}</span>
          <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        {/* Waiting is Odoo's to set: shown ticked when it is the state, never offered (as in the task's menu). */}
        {(task.state === 'waiting' ? (['waiting', ...SETTABLE_STATES] as State[]) : SETTABLE_STATES).map((s) => (
          <DropdownMenuItem key={s} disabled={s === 'waiting'} className={s === 'waiting' ? 'opacity-100!' : undefined} onSelect={() => onPick(s)}>
            <StateMark state={s} />
            {STATES[s]}
            {s === task.state && <CheckIcon className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The project's stages, in Odoo's order, asked when the menu opens. */
function StageButton({ task, onPick }: { task: Task; onPick: (stage: Ref) => void }) {
  const [open, setOpen] = useState(false)
  const projectId = task.project?.id
  const stages = useQuery(
    async () => (open && projectId ? attempt(async () => (await odoo.stages([projectId])).filter((s) => s.projectIds.includes(projectId))) : undefined),
    [open, projectId],
    { key: 'project-stages', fresh: 5 * 60_000 }
  )
  const loaded = stages.data
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" className="max-w-full min-w-0">
          <span className="truncate">{task.stage?.name ?? 'No stage'}</span>
          <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-max max-w-80 min-w-48">
        {!loaded ? (
          <div className="flex flex-col gap-2 p-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-40" />
          </div>
        ) : loaded.error ? (
          <p className="px-2 py-1 text-sm text-destructive">{loaded.error.message}</p>
        ) : (
          loaded.value.map((s) => (
            <DropdownMenuItem key={s.id} onSelect={() => onPick({ id: s.id, name: s.name })}>
              <span className="truncate">{s.name}</span>
              {s.id === task.stage?.id && <CheckIcon className="ml-auto" />}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function RefusalAlert({ refusal, url, onDismiss }: { refusal: Refusal; url: string; onDismiss: () => void }) {
  const { error } = refusal
  // Not a refusal of the change itself (offline, the key): said as it is.
  const line = isRefusal(error) ? refusal.line : error.message
  return (
    <Alert className="border-destructive/45 bg-destructive/10">
      <TriangleAlertIcon className="text-destructive" />
      <AlertTitle>{line}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <Said lines={error.said} />
        <span className="flex gap-1">
          <Button size="sm" variant="outline" onClick={() => openUrl(url)}>
            <ExternalLinkIcon data-icon="inline-start" />
            Open in Odoo
          </Button>
          <Button size="sm" variant="ghost" onClick={onDismiss}>
            Dismiss
          </Button>
        </span>
      </AlertDescription>
    </Alert>
  )
}

// ---- what it waits for, its sub-tasks ----

function WaitingFor({ task }: { task: TaskDetail }) {
  const navigate = useNavigate()
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-dashed px-3 py-2 text-sm">
      {task.waitingFor.map((w) => (
        <button key={w.id} type="button" className="flex min-w-0 items-center gap-2 text-left text-muted-foreground" onClick={() => void navigate(taskPath(w.id))}>
          <StateMark state="waiting" />
          <span className="shrink-0">Waiting for</span>
          <span className="truncate font-medium text-foreground hover:underline">
            #{w.id} {w.title}
          </span>
        </button>
      ))}
    </div>
  )
}

/** Its sub-tasks with their state; read as tasks after the page shows, so each gets the task's menu and drags onto a chat. */
function Subtasks({ task }: { task: TaskDetail }) {
  const navigate = useNavigate()
  const shared = useOdooOptional()
  const ids = task.subtaskLines.map((t) => t.id)
  const found = useQuery(() => odoo.byIds(ids), [ids.join()], { key: 'subtasks' })
  const tasks = new Map((found.data ?? []).map((t) => [t.id, shared ? shared.patched(t) : t]))
  const done = task.subtaskLines.filter((t) => isClosed(tasks.get(t.id)?.state ?? t.state)).length
  return (
    <Section title="Sub-tasks" aside={`${done} of ${task.subtaskLines.length} done`}>
      <div className="flex flex-col divide-y overflow-hidden rounded-lg border">
        {task.subtaskLines.map((line) => {
          const full = tasks.get(line.id)
          const state = full?.state ?? line.state
          const row = (
            <button
              key={line.id}
              type="button"
              className="flex h-8 items-center gap-2.5 px-2.5 text-left text-sm hover:bg-muted/50"
              onClick={() => void navigate(taskPath(line.id))}
              {...(full && draggable(taskItem(full)))}
            >
              <StateMark state={state} />
              <span className="shrink-0 font-mono text-xs text-muted-foreground">#{line.id}</span>
              <span className={cn('truncate', isClosed(state) && 'text-muted-foreground')}>{full?.title ?? line.title}</span>
              <span className="ml-auto flex shrink-0 items-center gap-2.5">
                {full?.deadline && <DeadlineLabel deadline={full.deadline} state={state} />}
                <Assignees users={full?.assignees ?? line.assignees} />
              </span>
            </button>
          )
          return full ? (
            <TaskContextMenu key={line.id} task={full}>
              {row}
            </TaskContextMenu>
          ) : (
            row
          )
        })}
      </div>
    </Section>
  )
}

// ---- to-dos ----

/** Odoo's activity types by their usual names; anything else is a to-do. */
function TodoIcon({ type }: { type: string }) {
  const t = type.toLowerCase()
  const Icon = /call|phone/.test(t) ? PhoneIcon : /meeting/.test(t) ? UsersIcon : /mail/.test(t) ? MailIcon : /upload|document/.test(t) ? UploadIcon : ListTodoIcon
  return <Icon aria-label={type} className="size-3.5 shrink-0 text-muted-foreground" />
}

/** Odoo's planned activities on the task. A circle marks one of the user's own done. */
function Todos({ task, marked, reload }: { task: TaskDetail; marked?: number; reload: () => void }) {
  const [gone, setGone] = useState<number[]>([])
  const shown = task.todos.filter((t) => !gone.includes(t.id))
  const done = async (todo: Todo) => {
    setGone((g) => [...g, todo.id])
    try {
      await odoo.todoDone(todo.id)
      toast.success('To-do done')
      reload()
    } catch (error) {
      setGone((g) => g.filter((id) => id !== todo.id))
      const e = asOdooError(error)
      toast.error(isRefusal(e) ? 'Odoo refused to mark the to-do done.' : e.message, { description: e.said.join(' ') || undefined })
    }
  }
  if (!shown.length) return null
  return (
    <Section title="To-dos">
      <div className="flex flex-col divide-y overflow-hidden rounded-lg border">
        {shown.map((todo) => (
          <div
            key={todo.id}
            ref={todo.id === marked ? intoView : undefined}
            className={cn('flex min-h-9 items-start gap-2.5 px-2.5 py-2 text-sm', todo.id === marked && 'rounded-lg ring-2 ring-ring ring-inset')}
          >
            {todo.mine ? (
              <button
                type="button"
                aria-label="Mark done"
                className="group/tick mt-px flex size-4 shrink-0 items-center justify-center rounded-full border-2 border-muted-foreground/60 hover:border-success hover:bg-success/15"
                onClick={() => void done(todo)}
              >
                <CheckIcon className="size-2.5 text-success opacity-0 group-hover/tick:opacity-100" strokeWidth={4} />
              </button>
            ) : (
              <CircleIcon className="mt-px size-4 shrink-0 text-muted-foreground/30" />
            )}
            <TodoIcon type={todo.type} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="wrap-break-word">{todo.summary ?? todo.type}</span>
              {todo.note && <Prose html={todo.note} className="text-xs text-muted-foreground" />}
            </span>
            <span className={cn('flex shrink-0 items-center gap-1 text-xs tabular-nums', todo.when === 'planned' ? 'text-muted-foreground' : 'text-destructive')}>
              <ClockIcon className="size-3" />
              {deadlineLabel(todo.due)}
            </span>
            {todo.user && <Assignees users={[todo.user]} />}
          </div>
        ))}
      </div>
    </Section>
  )
}
