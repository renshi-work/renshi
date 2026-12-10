import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import {
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  toast,
  ViewLayoutSection
} from '@renshi/ui'
import { openSession, openUrl, server, useProjects, useSessions } from '@renshi/app'
import { ExternalLinkIcon, FlagIcon, PlusIcon, XIcon } from 'lucide-react'
import { odoo } from './data'
import { taskPath } from './items'
import { hoursText, LogTimeDialog } from './menu'
import { asOdooError, PersonMark, SessionDot, useTaskSessions, when } from './parts'
import type { Me, Partner, TaskDetail } from './types'

/**
 * The right side of a task's page (below it when the pane is narrow): the sessions on it, Details (only fields that
 * hold a value), Time (when the project tracks it), Followers, then Open in Odoo.
 */

const run = (change: Promise<unknown>) => change.catch((e: unknown) => toast.error(asOdooError(e).message))

export function TaskSide({ task, me, reload, logOpen, setLogOpen }: { task: TaskDetail; me?: Me; reload: () => void; logOpen: boolean; setLogOpen: (open: boolean) => void }) {
  return (
    <>
      <SessionsSection taskId={task.id} />
      <Details task={task} me={me} />
      {task.time && <TimeSection task={task} reload={reload} open={logOpen} setOpen={setLogOpen} />}
      <Followers task={task} me={me} reload={reload} />
      <div className="flex flex-wrap items-center gap-2 border-t pt-3.5 text-xs text-muted-foreground">
        {task.updated && <span>Updated {when(task.updated)}</span>}
        <Button size="xs" variant="ghost" className="ml-auto text-muted-foreground" onClick={() => openUrl(task.url)}>
          <ExternalLinkIcon data-icon="inline-start" />
          Open in Odoo
        </Button>
      </div>
    </>
  )
}

// ---- sessions ----

/** The sessions on the task, and + to link others; nothing while there is no session at all. */
function SessionsSection({ taskId }: { taskId: number }) {
  const linked = useTaskSessions().get(taskId) ?? []
  const sessions = useSessions()
  const projects = useProjects()
  const ids = linked.map((s) => s.id)
  const others = [...sessions].filter((s) => !ids.includes(s.id)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 15)
  if (!linked.length && !others.length) return null
  return (
    <ViewLayoutSection
      title="Sessions"
      action={
        others.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="Link session">
                <PlusIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {others.map((s) => (
                <DropdownMenuItem key={s.id} onSelect={() => void run(server.linkSession(taskId, s.id))}>
                  <SessionDot session={s} />
                  <span className="truncate">{s.title}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )
      }
    >
      {linked.map((s) => (
        <div key={s.id} className="group flex items-center gap-1">
          <Button size="sm" variant="ghost" className="-ml-2.5 min-w-0 flex-1 justify-start font-normal" onClick={() => openSession(s.id)}>
            <SessionDot session={s} />
            <span className="truncate">{s.title}</span>
            <span className="ml-auto max-w-24 shrink-0 truncate pl-2 text-xs text-muted-foreground">{projects.find((p) => p.path === s.project)?.name}</span>
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={`Unlink ${s.title}`}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            onClick={() => void run(server.unlinkSession(taskId, s.id))}
          >
            <XIcon />
          </Button>
        </div>
      ))}
    </ViewLayoutSection>
  )
}

// ---- details ----

type Row = { name: string; value: ReactNode }

function Details({ task, me }: { task: TaskDetail; me?: Me }) {
  const navigate = useNavigate()
  const mine = !!me && task.assignees.some((a) => a.id === me.id)
  const rows = ([
    task.customer && { name: 'Customer', value: task.customer.name },
    task.parent && {
      name: 'Sub-task of',
      value: (
        <button type="button" className="text-left hover:underline" onClick={() => task.parent && void navigate(taskPath(task.parent.id))}>
          <span className="font-mono text-xs text-muted-foreground">#{task.parent.id}</span> {task.parent.name}
        </button>
      )
    },
    task.milestone && {
      name: 'Milestone',
      value: (
        <span className="inline-flex items-center gap-1.5">
          <FlagIcon className="size-3.5 text-muted-foreground" />
          {task.milestone.name}
        </span>
      )
    },
    task.tags.length > 0 && {
      name: 'Tags',
      value: (
        <span className="flex flex-wrap gap-1">
          {task.tags.map((t) => (
            <Badge key={t.id} variant="secondary" className="font-normal">
              {t.name}
            </Badge>
          ))}
        </span>
      )
    },
    mine && task.personalStage && { name: 'My stage', value: task.personalStage.name },
    task.company && (me?.companies.length ?? 0) > 1 && { name: 'Company', value: task.company.name }
  ] as (Row | false | null | undefined)[]).filter((r): r is Row => !!r)
  if (!rows.length) return null
  return (
    <section className="flex min-w-0 flex-col gap-1.5">
      <h3 className="text-xs font-medium">Details</h3>
      <dl className="flex flex-col text-sm">
        {rows.map((r) => (
          <div key={r.name} className="flex gap-3 py-1.5">
            <dt className="w-24 shrink-0 text-muted-foreground">{r.name}</dt>
            <dd className="min-w-0 flex-1 wrap-anywhere">{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

// ---- time ----

/** Spent against allocated, as a bar; over budget said in red. Log time (the menus' dialog) adds a line under the user's name. */
function TimeSection({ task, reload, open, setOpen }: { task: TaskDetail; reload: () => void; open: boolean; setOpen: (open: boolean) => void }) {
  const time = task.time!
  const over = time.allocated > 0 && time.spent > time.allocated
  const share = time.allocated > 0 ? Math.min(100, Math.round((time.spent / time.allocated) * 100)) : 0
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 className="text-xs font-medium">Time</h3>
        <Button size="xs" variant="ghost" onClick={() => setOpen(true)}>
          <PlusIcon data-icon="inline-start" />
          Log time
        </Button>
        <LogTimeDialog task={task} open={open} onOpenChange={setOpen} onLogged={reload} />
      </div>
      {time.allocated > 0 && (
        <div className="flex h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} aria-label="Time spent">
          <div className={cn('rounded-full', over ? 'bg-destructive' : 'bg-success')} style={{ width: `${share}%` }} />
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          <span className="font-medium text-foreground tabular-nums">{hoursText(time.spent)}</span> spent
        </span>
        {time.allocated > 0 && (
          <span>
            <span className="font-medium text-foreground tabular-nums">{hoursText(time.allocated)}</span> allocated
          </span>
        )}
        {over && <span className="font-medium text-destructive tabular-nums">{hoursText(time.spent - time.allocated)} over</span>}
      </div>
    </section>
  )
}

// ---- followers ----

/** Who receives messages: someone outside the company has a hollow picture and their company named. */
function Followers({ task, me, reload }: { task: TaskDetail; me?: Me; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  const [following, setFollowing] = useState(task.following)
  const [was, setWas] = useState(task.following)
  if (was !== task.following) {
    setWas(task.following)
    setFollowing(task.following)
  }
  const toggle = async () => {
    const next = !following
    setBusy(true)
    setFollowing(next)
    try {
      await (next ? odoo.follow(task.id) : odoo.unfollow(task.id))
      reload()
    } catch (e) {
      setFollowing(!next)
      const error = asOdooError(e)
      toast.error(error.message, { description: error.said.join(' ') || undefined })
    } finally {
      setBusy(false)
    }
  }
  // The user first while the page catches up with a change.
  const people = task.followers.filter((f) => f.id !== me?.partnerId)
  const shown: Partner[] = following && me ? [{ id: me.partnerId, name: me.name, external: false }, ...people] : people
  return (
    <section className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 className="text-xs font-medium">Followers</h3>
        <Button size="xs" variant="ghost" disabled={busy || !me} onClick={() => void toggle()}>
          {following ? 'Unfollow' : 'Follow'}
        </Button>
      </div>
      {shown.length ? (
        <div className="flex flex-col gap-1.5">
          {shown.map((p) => (
            <div key={p.id} className="flex min-w-0 items-center gap-2 text-sm">
              <PersonMark person={p} />
              <span className="truncate">{p.id === me?.partnerId ? 'You' : p.name}</span>
              {p.external && p.company && <span className="ml-auto shrink-0 truncate pl-2 text-xs text-muted-foreground">{p.company}</span>}
            </div>
          ))}
        </div>
      ) : (
        <span className="text-sm text-muted-foreground">No one</span>
      )}
    </section>
  )
}
