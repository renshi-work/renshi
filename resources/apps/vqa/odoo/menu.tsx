import { useCallback, useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode, type Ref } from 'react'
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  Skeleton,
  Spinner,
  toast
} from '@renshi/ui'
import { attachToChat, openUrl, startSession, useChatOnScreen, useProjects, useQuery } from '@renshi/app'
import { CheckIcon, CircleDotIcon, ClockIcon, Columns3Icon, ExternalLinkIcon, LinkIcon, PaperclipIcon, PlayIcon, StarIcon, StarOffIcon, UserIcon } from 'lucide-react'
import { odoo, projectFolder } from './data'
import { taskItem } from './items'
import { asOdooError, attempt, isRefusal, Said, sayRefused, StateMark, undoable, type Loaded } from './parts'
import { useOdooOptional } from './shared'
import { localDay } from './time'
import { SETTABLE_STATES, STATES, type OdooError, type Ref as OdooRef, type State, type Task, type TaskDetail } from './types'

/**
 * A task's menu: on a right-click (or the menu key) over a row, a card, a sub-task, the task page's title, and as the
 * task page's ⋯. No item is named after the current value: it is ticked inside its sub-menu. What cannot apply is
 * absent. Every change shows at once, with Undo on its toast; nothing asks "are you sure".
 */

/** The Renshi project a session on this task starts in: the one remembered for its Odoo project, if Renshi still has it. */
export function useStartIn(task: Task) {
  const projects = useProjects()
  return async () => {
    const folder = await projectFolder(task.project?.id).catch(() => undefined)
    return folder && projects.some((p) => p.path === folder) ? { project: folder } : {}
  }
}

/** What the page around a menu wants to know of it (the task page: its own copy of the task). */
export interface TaskMenuActions {
  /** After any change the menu made, and after its Undo (with the values put back). */
  changed?: (patch: Partial<Task>) => void
  /** Log time… opens this instead of the menu's own dialog (the task page's Time section). */
  logTime?: () => void
}

/** The task's menu on a right-click, the menu key or Shift+F10 over `children`. */
export function TaskContextMenu({ task, actions, children }: { task: Task; actions?: TaskMenuActions; children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <Items kit={CONTEXT} task={task} actions={actions} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** The same items in a DropdownMenuContent, for a ⋯ (the task's page). */
export function TaskMenuItems({ task, actions }: { task: Task; actions?: TaskMenuActions }) {
  return <Items kit={DROPDOWN} task={task} actions={actions} />
}

// ---- the items, for a context menu or a dropdown ----

interface Kit {
  Item: ComponentType<{ onSelect?: (e: Event) => void; disabled?: boolean; className?: string; children?: ReactNode }>
  Separator: ComponentType
  Sub: ComponentType<{ children?: ReactNode }>
  SubTrigger: ComponentType<{ children?: ReactNode }>
  SubContent: ComponentType<{ className?: string; children?: ReactNode; ref?: Ref<HTMLDivElement>; sideOffset?: number }>
}
const CONTEXT: Kit = { Item: ContextMenuItem, Separator: ContextMenuSeparator, Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent }
const DROPDOWN: Kit = { Item: DropdownMenuItem, Separator: DropdownMenuSeparator, Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent }

const HOUR = 60 * 60_000

/** What the menus need of this Odoo, kept for every page of the installation. */
export function useOdooBasics() {
  const me = useQuery(() => odoo.me(), [], { key: 'me', fresh: HOUR })
  const priorities = useQuery(() => odoo.priorities(), [], { key: 'priorities', fresh: HOUR })
  const projects = useQuery(() => odoo.projects(), [], { key: 'projects', fresh: 5 * 60_000 })
  return { me: me.data, priorities: priorities.data, projects: projects.data }
}

/** Asked when the menu opens: what it may offer. */
function useLoaded<T>(load: () => Promise<T>, key: string, wanted = true): Loaded<T> | undefined {
  const [loaded, setLoaded] = useState<Loaded<T>>()
  useEffect(() => {
    if (!wanted) return
    let live = true
    void attempt(load).then((l) => live && setLoaded(l))
    return () => {
      live = false
    }
    // The key says what it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, wanted])
  return loaded
}

/** A task's page in Odoo: one link for every version. */
export const taskUrl = (site: string, id: number) => `${site}/mail/view?model=project.task&res_id=${id}`

function Items({ kit: K, task, actions }: { kit: Kit; task: Task; actions?: TaskMenuActions }) {
  const shared = useOdooOptional()
  const { me, priorities, projects } = useOdooBasics()
  const chat = useChatOnScreen()
  const projectId = task.project?.id
  const mine = !!me && task.assignees.some((a) => a.id === me.id)
  const stages = useLoaded(async () => (await odoo.stages([projectId!])).filter((s) => s.projectIds.includes(projectId!)), `${projectId}`, !!projectId)
  const personal = useLoaded(() => odoo.personalStages(), 'personal', mine)
  const detail = 'description' in task ? (task as TaskDetail) : undefined
  // From the task's page it carries all the page has.
  const item = taskItem(task, detail)
  const startIn = useStartIn(task)
  const url = detail?.url ?? (me ? taskUrl(me.site, task.id) : undefined)
  const tracksTime = detail ? !!detail.time : !!projects?.find((p) => p.id === projectId)?.timesheets
  const levels = priorities?.length ?? 2
  const key = `#${task.id}`

  const apply = (patch: Partial<Task>) => {
    shared?.patch(task.id, patch)
    actions?.changed?.(patch)
  }
  /** Shown at once, put back if Odoo refuses; then Undo on the toast. */
  const change = (next: Partial<Task>, back: Partial<Task>, run: () => Promise<unknown>, undo: () => Promise<unknown>, said: string, refused: string) => {
    apply(next)
    run().then(
      () =>
        undoable(said, async () => {
          apply(back)
          try {
            await undo()
          } catch (error) {
            apply(next)
            throw error
          }
        }),
      (error: unknown) => {
        apply(back)
        sayRefused(error, refused)
      }
    )
  }

  const toStage = (stage: OdooRef) =>
    stage.id !== task.stage?.id &&
    change({ stage }, { stage: task.stage }, () => odoo.setStage(task.id, stage.id), () => (task.stage ? odoo.setStage(task.id, task.stage.id) : Promise.resolve()), `${key} moved to ${stage.name}`, `Odoo refused to move ${key} to ${stage.name}.`)
  const toState = (state: State) =>
    state !== task.state &&
    change({ state }, { state: task.state }, () => odoo.setState(task.id, state), () => odoo.setState(task.id, task.state), `${key} is ${STATES[state].toLowerCase()}`, `Odoo refused to change the state of ${key}.`)
  const toPersonal = (stage: OdooRef) =>
    stage.id !== task.personalStage?.id &&
    change(
      { personalStage: stage },
      { personalStage: task.personalStage },
      () => odoo.setPersonalStage(task.id, stage.id),
      () => (task.personalStage ? odoo.setPersonalStage(task.id, task.personalStage.id) : Promise.resolve()),
      `${key} moved to ${stage.name}`,
      `Odoo refused to move ${key} to ${stage.name}.`
    )
  const toPriority = (priority: number, said: string) =>
    priority !== task.priority &&
    change({ priority }, { priority: task.priority }, () => odoo.setPriority(task.id, priority), () => odoo.setPriority(task.id, task.priority), said, `Odoo refused to change the priority of ${key}.`)
  const assign = () =>
    me &&
    change(
      { assignees: [...task.assignees, { id: me.id, name: me.name, partnerId: me.partnerId }] },
      { assignees: task.assignees },
      () => odoo.assignToMe(task.id),
      () => odoo.unassignMe(task.id),
      `${key} assigned to you`,
      `Odoo refused to assign ${key} to you.`
    )

  const start = async () => void (await startSession(item, await startIn()))
  const copy = (text: string, said: string) =>
    void navigator.clipboard.writeText(text).then(
      () => toast.success(said),
      () => toast.error('Could not copy')
    )
  const tick = (on: boolean) => on && <CheckIcon className="ml-auto" />
  // A Waiting task shows it ticked at the top: Odoo sets it, so it is never offered.
  const states: State[] = task.state === 'waiting' ? ['waiting', ...SETTABLE_STATES] : SETTABLE_STATES

  return (
    <>
      <K.Item onSelect={() => void start()}>
        <PlayIcon />
        Start session
      </K.Item>
      {chat && (
        <K.Item onSelect={() => attachToChat(item)}>
          <PaperclipIcon />
          Attach to chat
        </K.Item>
      )}
      <K.Separator />
      {task.project && (
        <K.Sub>
          <K.SubTrigger>
            <Columns3Icon />
            Change stage
          </K.SubTrigger>
          <Beside kit={K} className="w-max max-w-80 min-w-48">
            <Choices kit={K} loaded={stages} render={(list) => list.map((s) => (
              <K.Item key={s.id} onSelect={() => toStage(s)}>
                <span className="truncate">{s.name}</span>
                {tick(s.id === task.stage?.id)}
              </K.Item>
            ))} />
          </Beside>
        </K.Sub>
      )}
      <K.Sub>
        <K.SubTrigger>
          <CircleDotIcon />
          Change state
        </K.SubTrigger>
        <Beside kit={K} className="w-max min-w-48">
          {states.map((s) => (
            <K.Item key={s} disabled={s === 'waiting'} className={s === 'waiting' ? 'opacity-100!' : undefined} onSelect={() => toState(s)}>
              <StateMark state={s} />
              {STATES[s]}
              {tick(s === task.state)}
            </K.Item>
          ))}
        </Beside>
      </K.Sub>
      {mine ? (
        <K.Sub>
          <K.SubTrigger>
            <UserIcon />
            Change my stage
          </K.SubTrigger>
          <Beside kit={K} className="w-max max-w-80 min-w-48">
            <Choices kit={K} loaded={personal} render={(list) => list.map((s, i) => (
              <K.Item key={s.id} onSelect={() => toPersonal(s)}>
                <span className="truncate">{s.name}</span>
                {/* A task with no stage of the user's yet sits in the first. */}
                {tick(task.personalStage ? s.id === task.personalStage.id : i === 0)}
              </K.Item>
            ))} />
          </Beside>
        </K.Sub>
      ) : (
        me && (
          <K.Item onSelect={assign}>
            <UserIcon />
            Assign to me
          </K.Item>
        )
      )}
      {levels > 2 ? (
        <K.Sub>
          <K.SubTrigger>
            <StarIcon />
            Change priority
          </K.SubTrigger>
          <Beside kit={K} className="w-max min-w-40">
            {[...(priorities ?? [])].reverse().map((p) => (
              <K.Item key={p.value} onSelect={() => toPriority(p.value, `${key} is ${p.label.toLowerCase()} priority`)}>
                {p.label}
                {tick(p.value === task.priority)}
              </K.Item>
            ))}
          </Beside>
        </K.Sub>
      ) : task.priority > 0 ? (
        <K.Item onSelect={() => toPriority(0, `${key} is no longer high priority`)}>
          <StarOffIcon />
          Remove high priority
        </K.Item>
      ) : (
        <K.Item onSelect={() => toPriority(1, `${key} is high priority`)}>
          <StarIcon />
          Mark as high priority
        </K.Item>
      )}
      {tracksTime && (
        <K.Item onSelect={() => (actions?.logTime ? actions.logTime() : askLogTime(task))}>
          <ClockIcon />
          Log time…
        </K.Item>
      )}
      {url && (
        <>
          <K.Separator />
          <K.Item onSelect={() => copy(url, 'Link copied')}>
            <LinkIcon />
            Copy link
          </K.Item>
          <K.Item onSelect={() => openUrl(url)}>
            <ExternalLinkIcon />
            Open in Odoo
          </K.Item>
        </>
      )}
    </>
  )
}

/** A sub-menu's choices once Odoo gave them. */
function Choices<T>({ kit: K, loaded, render }: { kit: Kit; loaded?: Loaded<T[]>; render: (list: T[]) => ReactNode }) {
  if (!loaded)
    return (
      <div className="flex flex-col gap-2 p-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-4 w-40" />
      </div>
    )
  if (loaded.error) return <p className="px-2 py-1 text-sm text-destructive">{loaded.error.message}</p>
  if (!loaded.value.length)
    return (
      <K.Item disabled>
        <span className="text-muted-foreground">None</span>
      </K.Item>
    )
  return render(loaded.value)
}

/** A submenu beside its menu, or over it when neither side has room (a narrow pane). */
function Beside({ kit: K, className, children }: { kit: Kit; className: string; children: ReactNode }) {
  const [offset, setOffset] = useState(0)
  const fit = useCallback((sub: HTMLDivElement | null) => {
    const menu = sub && document.querySelector(`[aria-controls="${sub.id}"]`)?.closest('[role="menu"]')
    if (!sub || !menu) return
    const box = menu.getBoundingClientRect()
    const room = Math.max(window.innerWidth - box.right, box.left) - 8
    setOffset(Math.min(0, room - sub.offsetWidth))
  }, [])
  return (
    <K.SubContent ref={fit} sideOffset={offset} className={className}>
      {children}
    </K.SubContent>
  )
}

// ---- Log time ----

/** The task Log time… was asked for from a menu (a menu closes before its dialog opens: the shell's LogTimeHost shows it). */
let asked: { task: Task } | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
export function askLogTime(task: Task) {
  asked = { task }
  for (const l of listeners) l()
}
const closeLogTime = () => {
  asked = null
  for (const l of listeners) l()
}

/** Where the menus' Log time dialog shows: once, in the shell. */
export function LogTimeHost() {
  const ask = useSyncExternalStore(subscribe, () => asked)
  return ask && <LogTimeDialog task={ask.task} open onOpenChange={(open) => !open && closeLogTime()} />
}

/** "1:30", "1.5", "1,5", "90m": hours; undefined when it is none of them. */
export function parseHours(text: string): number | undefined {
  const t = text.trim().toLowerCase()
  const clock = /^(\d{1,3}):([0-5]\d)$/.exec(t)
  if (clock) return Number(clock[1]) + Number(clock[2]) / 60
  const minutes = /^(\d{1,4})\s*m(in)?$/.exec(t)
  if (minutes) return Number(minutes[1]) / 60
  const hours = /^(\d{1,3}(?:[.,]\d+)?)\s*h?$/.exec(t)
  return hours ? Number(hours[1].replace(',', '.')) : undefined
}

/** "1:20". */
export const hoursText = (hours: number) => {
  const m = Math.round(hours * 60)
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

/** Hours, a day (today) and what was done: a timesheet line in Odoo under the user's name. Undo removes it. */
export function LogTimeDialog({ task, open, onOpenChange, onLogged }: { task: Task; open: boolean; onOpenChange: (open: boolean) => void; onLogged?: (hours: number) => void }) {
  const [hours, setHours] = useState('0:30')
  const [day, setDay] = useState(localDay)
  const [what, setWhat] = useState('')
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<OdooError>()
  const [tried, setTried] = useState(false)
  const value = parseHours(hours)
  const bad = tried && !(value && value > 0)

  const submit = async () => {
    setTried(true)
    if (!value || value <= 0) return
    setBusy(true)
    setRefused(undefined)
    try {
      const line = await odoo.logTime(task.id, { hours: value, date: day || undefined, description: what })
      onOpenChange(false)
      onLogged?.(value)
      undoable(`${hoursText(value)} logged on #${task.id}`, async () => {
        await odoo.removeTime(line)
        onLogged?.(-value)
      })
    } catch (error) {
      setRefused(asOdooError(error))
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Log time</DialogTitle>
          <DialogDescription className="truncate">
            #{task.id} · {task.title}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <FieldGroup className="gap-3">
            <div className="flex gap-3">
              <Field data-invalid={bad} className="w-24 gap-1.5">
                <FieldLabel htmlFor="log-hours">Hours</FieldLabel>
                <Input id="log-hours" autoFocus aria-invalid={bad} value={hours} onChange={(e) => setHours(e.target.value)} onFocus={(e) => e.currentTarget.select()} />
              </Field>
              <Field className="flex-1 gap-1.5">
                <FieldLabel htmlFor="log-day">Date</FieldLabel>
                <Input id="log-day" type="date" value={day} max={localDay()} onChange={(e) => setDay(e.target.value)} />
              </Field>
            </div>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="log-what">What you did</FieldLabel>
              <Input id="log-what" value={what} onChange={(e) => setWhat(e.target.value)} />
            </Field>
          </FieldGroup>
          {refused && (
            <div role="alert" className="flex flex-col gap-1 text-sm">
              <span className="text-destructive">{isRefusal(refused) ? 'Odoo refused the time.' : refused.message}</span>
              <Said lines={refused.said} />
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner data-icon="inline-start" />}
              Log time
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
