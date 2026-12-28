import { toActivity, trackingsInBody, type RawMessage, type RawTracking } from './activity'
import type { Client, Known } from './client'
import { all, any, ODOO_STATE, OPEN, queryDomain, toState, type Asker, type Domain } from './domain'
import { bucketOf, byDeadline, DEADLINES, mergeStages } from './listing'
import { isoOf, localDay } from './time'
import {
  OdooError,
  SETTABLE_STATES,
  STATES,
  type ActivityItem,
  type Choice,
  type ColumnsLoad,
  type DeadlineGroup,
  type Facet,
  type Me,
  type Milestone,
  type NewComment,
  type NewTime,
  type OdooData,
  type Page,
  type Partner,
  type PersonalStage,
  type Priority,
  type Project,
  type Query,
  type Ref,
  type Stage,
  type State,
  type Task,
  type TaskChange,
  type TaskDetail,
  type TaskLine,
  type Todo,
  type User,
  type UserPick
} from './types'

/**
 * Reading and changing Odoo's tasks as the app knows them, for the pages (data.ts), server.ts and the tests: every
 * difference between Odoo 17, 18 and 19 stays in here (and in client.ts).
 *
 * Lists read through `web_search_read` with a specification (17+): the names of what a task points to come with it,
 * one request per list.
 */

const MINUTE = 60_000
/** What a page of a list holds, and how many tasks a board shows at most. */
export const PAGE = 50
export const BOARD_LIMIT = 500
/** Chatter messages read per page (`activity(id, offset)` takes offsets in these). */
export const ACTIVITY_PAGE = 30

type Spec = Record<string, { fields?: Spec } | Record<string, never>>
const named: { fields: Spec } = { fields: { display_name: {} } }

/** What a list needs of a task; fields this Odoo lacks are left out (`fieldsOf`). */
const TASK_SPEC: Spec = {
  name: {},
  project_id: named,
  stage_id: named,
  state: {},
  priority: {},
  user_ids: { fields: { display_name: {}, partner_id: {} } },
  date_deadline: {},
  tag_ids: { fields: { display_name: {}, color: {} } },
  milestone_id: named,
  partner_id: named,
  parent_id: named,
  subtask_count: {},
  company_id: named,
  personal_stage_type_id: named,
  write_date: {}
}

/** Keeps an answer for a while; a failed one is asked again. */
export function kept<A extends string | number | void, T>(ms: number, load: (about: A) => Promise<T>) {
  const answers = new Map<A, { at: number; value: Promise<T> }>()
  return (about: A, again = false): Promise<T> => {
    const known = answers.get(about)
    if (known && !again && Date.now() - known.at < ms) return known.value
    const answer = { at: Date.now(), value: load(about) }
    answers.set(about, answer)
    answer.value.catch(() => answers.get(about) === answer && answers.delete(about))
    return answer.value
  }
}

// ---- Odoo's records to the app's ----

const ref = (v: any): Ref | null => (v && typeof v === 'object' && v.id ? { id: v.id, name: String(v.display_name ?? '') } : Array.isArray(v) && v[0] ? { id: v[0], name: String(v[1] ?? '') } : null)
const text = (v: unknown) => (typeof v === 'string' ? v : '')
/** An empty HTML field: Odoo keeps `<p><br></p>` and the like. */
const emptyHtml = (html: string) => !html.replace(/<[^>]*>|&nbsp;|\s/g, '')

/** saas~19.3 and later write a message's tracked changes in its body (`server_version` "saas~19.3", "20.0"). */
export function bodyTracks(version: string, major: number): boolean {
  const minor = Number(/\d+\.(\d+)/.exec(version)?.[1] ?? 0)
  return major > 19 || (major === 19 && minor >= 3)
}

function toUser(u: any): User {
  return { id: u.id, name: String(u.display_name ?? ''), partnerId: typeof u.partner_id === 'object' && u.partner_id ? u.partner_id.id : Number(u.partner_id) || 0 }
}

export function toTask(r: any): Task {
  return {
    id: r.id,
    title: text(r.name),
    project: ref(r.project_id),
    stage: ref(r.stage_id),
    state: toState(r.state),
    priority: Number(r.priority) || 0,
    assignees: (r.user_ids ?? []).map(toUser),
    ...(r.date_deadline && { deadline: isoOf(r.date_deadline) }),
    tags: (r.tag_ids ?? []).map((t: any) => ({ id: t.id, name: String(t.display_name ?? ''), color: Number(t.color) || 0 })),
    milestone: ref(r.milestone_id),
    customer: ref(r.partner_id),
    parent: ref(r.parent_id),
    subtasks: Number(r.subtask_count) || 0,
    company: ref(r.company_id),
    personalStage: ref(r.personal_stage_type_id),
    updated: r.write_date ? isoOf(r.write_date) : ''
  }
}

const toLine = (t: Task): TaskLine => ({ id: t.id, title: t.title, state: t.state, stage: t.stage, assignees: t.assignees })

/** HTML from plain text: what is posted (Odoo keeps chatter as HTML). */
export function textToHtml(plain: string): string {
  const escaped = plain.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  return escaped
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`)
    .join('')
}

export type Tasks = ReturnType<typeof odooTasks>

export function odooTasks(client: Client) {
  const { call, who } = client

  // ---- what this Odoo has ----

  /** project.task's fields and their kinds: what differs between versions is read here, not assumed. */
  const taskFields = kept(60 * MINUTE, async (_: void): Promise<Record<string, { type: string; string: string; selection?: [string, string][] }>> =>
    call('project.task', 'fields_get', { attributes: ['type', 'string', 'selection'] })
  )

  async function asker(): Promise<Asker & { known: Known }> {
    const [known, fields] = await Promise.all([who(), taskFields()])
    return { known, uid: known.uid, deadlineTime: fields.date_deadline?.type === 'datetime' }
  }

  /** The specification without the fields this Odoo lacks. */
  async function spec(extra: Spec = {}): Promise<Spec> {
    const fields = await taskFields()
    return Object.fromEntries(Object.entries({ ...TASK_SPEC, ...extra }).filter(([name]) => name in fields))
  }

  /** The address Odoo gives its own links (`web.base.url`, which any user may ask through `get_base_url`). */
  const site = kept(60 * MINUTE, async (_: void): Promise<string> => text(await call('res.users', 'get_base_url', { ids: [(await who()).uid] })).replace(/\/+$/, ''))

  async function search(domain: Domain, options: { offset?: number; limit?: number; order?: string; extra?: Spec } = {}): Promise<{ tasks: Task[]; total: number }> {
    const answer = await call('project.task', 'web_search_read', {
      domain,
      specification: await spec(options.extra),
      offset: options.offset ?? 0,
      limit: options.limit ?? PAGE,
      order: options.order ?? 'id desc',
      count_limit: 10_001
    })
    return { tasks: (answer?.records ?? []).map(toTask), total: Number(answer?.length) || 0 }
  }

  async function byIds(ids: number[]): Promise<Task[]> {
    if (!ids.length) return []
    const { tasks } = await search([['id', 'in', ids]], { limit: ids.length })
    return ids.flatMap((id) => tasks.find((t) => t.id === id) ?? [])
  }

  // ---- projects and stages ----

  const projects = kept(5 * MINUTE, async (_: void): Promise<Project[]> => {
    const fields = await call('project.project', 'fields_get', { attributes: ['type'] })
    const wanted = ['name', 'partner_id', 'company_id', 'is_favorite', 'type_ids', 'allow_milestones', 'allow_timesheets', 'sequence']
    const rows: any[] = await call('project.project', 'search_read', { domain: [], fields: wanted.filter((f) => f in fields), order: 'sequence, name' })
    return rows
      .map((p) => ({
        id: p.id,
        name: text(p.name),
        customer: ref(p.partner_id),
        company: ref(p.company_id),
        favorite: !!p.is_favorite,
        stageIds: p.type_ids ?? [],
        milestones: !!p.allow_milestones,
        timesheets: !!p.allow_timesheets
      }))
  })

  async function stages(projectIds: number[]): Promise<Stage[]> {
    if (!projectIds.length) return []
    const rows: any[] = await call('project.task.type', 'search_read', {
      domain: [['project_ids', 'in', projectIds]],
      fields: ['name', 'sequence', 'fold', 'project_ids'],
      order: 'sequence, id'
    })
    return rows.map((s) => ({ id: s.id, name: text(s.name), sequence: Number(s.sequence) || 0, folded: !!s.fold, projectIds: s.project_ids ?? [] }))
  }

  async function personalStages(): Promise<PersonalStage[]> {
    const { uid } = await who()
    const rows: any[] = await call('project.task.type', 'search_read', { domain: [['user_id', '=', uid]], fields: ['name', 'sequence', 'fold'], order: 'sequence, id' })
    return rows.map((s) => ({ id: s.id, name: text(s.name), sequence: Number(s.sequence) || 0, folded: !!s.fold }))
  }

  async function priorities(): Promise<Priority[]> {
    const selection = (await taskFields()).priority?.selection ?? [
      ['0', 'Normal'],
      ['1', 'High']
    ]
    // 19 says "Low priority": the menu says Low.
    return selection.map(([value, label]) => ({ value: Number(value), label: label.replace(/ priority$/i, '') })).sort((a, b) => a.value - b.value)
  }

  async function me(again = false): Promise<Me> {
    const known = await who(again)
    const companies: any[] = await call('res.company', 'search_read', { domain: [['id', 'in', known.companyIds]], fields: ['name'] })
    return {
      id: known.uid,
      name: known.name,
      partnerId: known.partnerId,
      site: await site(),
      version: known.version,
      major: known.major,
      generation: known.generation,
      companies: companies.map((c) => ({ id: c.id, name: text(c.name) })),
      inbox: known.inbox
    }
  }

  // ---- lists ----

  async function list(query: Query, scope: number[], offset = 0): Promise<Page> {
    const domain = queryDomain(query, scope, await asker())
    // My tasks and Deadlines: the nearest deadline first; the others the newest first.
    const order = query.base === 'mine' || query.base === 'deadlines' ? 'date_deadline asc, priority desc, id desc' : query.base === 'board' ? 'priority desc, sequence, id desc' : 'id desc'
    const { tasks, total } = await search(domain, { offset, order })
    if (query.base === 'mine' || query.base === 'deadlines') tasks.sort(byDeadline)
    return { tasks, total, ...(offset + tasks.length < total && { next: offset + tasks.length }) }
  }

  async function columns(query: Query, scope: number[]): Promise<ColumnsLoad> {
    const domain = queryDomain(query, scope, await asker())
    const { tasks, total } = await search(domain, { limit: BOARD_LIMIT, order: 'priority desc, sequence, id desc' })
    if (query.base === 'mine') {
      const own = await personalStages()
      return {
        personal: true,
        columns: own.map((s) => ({ name: s.name, stageIds: [s.id], projectIds: [], folded: s.folded })),
        tasks,
        more: total > tasks.length
      }
    }
    const shown = query.filters.project?.length ? query.filters.project.map(Number) : [...new Set(tasks.flatMap((t) => (t.project ? [t.project.id] : [])))]
    // A stage may be shared with projects not on screen: a column names only those that are.
    const own = (await stages(shown)).map((s) => ({ ...s, projectIds: s.projectIds.filter((p) => shown.includes(p)) }))
    return { personal: false, columns: mergeStages(own), tasks, more: total > tasks.length }
  }

  /** Open milestones with a deadline, of these projects (none = all). */
  async function openMilestones(projectIds: number[]): Promise<Milestone[]> {
    const fields = await call('project.milestone', 'fields_get', { attributes: ['type'] })
    const wanted = ['name', 'deadline', 'is_reached', 'project_id', 'task_count', 'done_task_count']
    const rows: any[] = await call('project.milestone', 'search_read', {
      domain: all(['is_reached', '=', false], ['deadline', '!=', false], projectIds.length > 0 && ['project_id', 'in', projectIds]),
      fields: wanted.filter((f) => f in fields),
      order: 'deadline, id',
      limit: BOARD_LIMIT
    })
    return rows.map((m) => ({
      id: m.id,
      name: text(m.name),
      ...(m.deadline && { deadline: m.deadline }),
      reached: !!m.is_reached,
      project: ref(m.project_id) ?? { id: 0, name: '' },
      tasks: Number(m.task_count) || 0,
      doneTasks: Number(m.done_task_count) || 0
    }))
  }

  async function deadlines(query: Query, scope: number[]): Promise<DeadlineGroup[]> {
    const who = await asker()
    const buckets = ['overdue', 'today', 'week', 'next-week', 'later'] as const
    const wanted = query.filters.deadline?.length ? buckets.filter((b) => query.filters.deadline!.includes(b)) : buckets
    const domain = queryDomain({ ...query, base: 'deadlines', filters: { ...query.filters, deadline: [...wanted] } }, scope, who)
    const projectIds = query.filters.project?.length ? query.filters.project.map(Number) : scope
    // Milestones only when nothing narrows the tasks to some that a milestone does not stand for.
    const withMilestones = !query.text.trim() && !['stage', 'state', 'assignee', 'tag', 'customer'].some((f) => query.filters[f as Facet]?.length) && !query.filters.milestone?.includes('none')
    const [{ tasks }, milestones] = await Promise.all([
      search(domain, { limit: BOARD_LIMIT, order: 'date_deadline asc, priority desc, id desc' }),
      withMilestones ? openMilestones(projectIds) : Promise.resolve([] as Milestone[])
    ])
    const picked = query.filters.milestone?.map(Number)
    return wanted
      .map((bucket) => ({
        bucket,
        label: DEADLINES[bucket],
        tasks: tasks.filter((t) => bucketOf(t.deadline) === bucket),
        milestones: milestones.filter((m) => bucketOf(m.deadline) === bucket && (!picked?.length || picked.includes(m.id)))
      }))
      .filter((g) => g.tasks.length || g.milestones.length)
  }

  async function count(query: Query, scope: number[]): Promise<number> {
    return Number(await call('project.task', 'search_count', { domain: queryDomain(query, scope, await asker()) })) || 0
  }

  // ---- the choices of a filter ----

  async function choices(facet: Facet, query: Query, scope: number[]): Promise<Choice[]> {
    const inScope = (await projects()).filter((p) => !scope.length || scope.includes(p.id) || query.filters.project?.includes(String(p.id)))
    const projectIds = query.filters.project?.length ? query.filters.project.map(Number) : inScope.map((p) => p.id)
    switch (facet) {
      case 'project':
        return inScope.map((p) => ({ value: String(p.id), label: p.name, ...(p.customer && { hint: p.customer.name }) }))
      case 'stage': {
        const names = [...new Set((await stages(projectIds)).sort((a, b) => a.sequence - b.sequence).map((s) => s.name))]
        return names.map((name) => ({ value: name, label: name }))
      }
      case 'state':
        return (Object.keys(ODOO_STATE) as State[]).map((s) => ({ value: s, label: STATES[s], state: s }))
      case 'assignee': {
        const { uid } = await who()
        const users: any[] = await call('res.users', 'search_read', { domain: [['share', '=', false]], fields: ['name'], order: 'name', limit: 200 })
        return [{ value: 'me', label: 'Me' }, ...users.filter((u) => u.id !== uid).map((u) => ({ value: String(u.id), label: text(u.name) })), { value: 'none', label: 'No one' }]
      }
      case 'customer': {
        const seen = new Map<number, string>()
        for (const p of inScope) if (p.customer) seen.set(p.customer.id, p.customer.name)
        return [...seen].map(([id, name]) => ({ value: String(id), label: name })).sort((a, b) => a.label.localeCompare(b.label))
      }
      case 'tag': {
        const tags: any[] = await call('project.tags', 'search_read', { domain: [], fields: ['name', 'color'], order: 'name', limit: 500 })
        return tags.map((t) => ({ value: String(t.id), label: text(t.name), color: Number(t.color) || 0 }))
      }
      case 'milestone': {
        const rows: any[] = await call('project.milestone', 'search_read', { domain: projectIds.length ? [['project_id', 'in', projectIds]] : [], fields: ['name', 'project_id', 'deadline'], order: 'deadline, name' })
        return [...rows.map((m) => ({ value: String(m.id), label: text(m.name), hint: ref(m.project_id)?.name })), { value: 'none', label: 'No milestone' }]
      }
      case 'deadline':
        return (Object.keys(DEADLINES) as (keyof typeof DEADLINES)[]).map((b) => ({ value: b, label: DEADLINES[b] }))
      case 'company':
        return (await me()).companies.map((c) => ({ value: String(c.id), label: c.name }))
    }
  }

  async function boardProject(scope: number[]): Promise<number | undefined> {
    const all = (await projects()).filter((p) => !scope.length || scope.includes(p.id))
    return (all.find((p) => p.favorite) ?? all[0])?.id
  }

  // ---- one task ----

  async function partners(ids: number[]): Promise<Map<number, Partner>> {
    const unique = [...new Set(ids.filter(Boolean))]
    if (!unique.length) return new Map()
    const rows: any[] = await call('res.partner', 'read', { ids: unique, fields: ['name', 'partner_share', 'parent_id', 'user_ids', 'commercial_company_name'] })
    return new Map(
      rows.map((p) => {
        const company = text(p.commercial_company_name) || ref(p.parent_id)?.name
        const external = !!p.partner_share
        return [p.id, { id: p.id, name: text(p.name), external, ...(external && company && company !== p.name && { company }), ...(p.user_ids?.length && { userId: p.user_ids[0] }) }]
      })
    )
  }

  async function todosOf(id: number): Promise<Todo[]> {
    const { uid } = await who()
    const rows: any[] = await call('mail.activity', 'search_read', {
      domain: [['res_model', '=', 'project.task'], ['res_id', '=', id]],
      fields: ['activity_type_id', 'summary', 'note', 'date_deadline', 'state', 'user_id'],
      order: 'date_deadline, id'
    })
    const users = new Map((await usersOf(rows.flatMap((r) => (r.user_id ? [r.user_id[0]] : [])))).map((u) => [u.id, u]))
    return rows.map((r) => ({
      id: r.id,
      type: ref(r.activity_type_id)?.name ?? 'To-Do',
      ...(text(r.summary) && { summary: text(r.summary) }),
      ...(text(r.note) && !emptyHtml(text(r.note)) && { note: text(r.note) }),
      due: text(r.date_deadline),
      when: r.state === 'overdue' || r.state === 'today' ? r.state : 'planned',
      user: r.user_id ? (users.get(r.user_id[0]) ?? { id: r.user_id[0], name: text(r.user_id[1]), partnerId: 0 }) : null,
      mine: r.user_id?.[0] === uid
    }))
  }

  async function usersOf(ids: number[]): Promise<User[]> {
    const unique = [...new Set(ids)]
    if (!unique.length) return []
    const rows: any[] = await call('res.users', 'read', { ids: unique, fields: ['name', 'partner_id'] })
    return rows.map((u) => ({ id: u.id, name: text(u.name), partnerId: u.partner_id?.[0] ?? 0 }))
  }

  async function messages(id: number, offset: number, limit: number): Promise<{ items: ActivityItem[]; more: boolean }> {
    const rows: RawMessage[] = await call('mail.message', 'search_read', {
      domain: [['model', '=', 'project.task'], ['res_id', '=', id], ['message_type', '!=', 'user_notification']],
      fields: ['body', 'author_id', 'date', 'message_type', 'subtype_id', 'partner_ids', 'attachment_ids', 'mail_activity_type_id'],
      order: 'id desc',
      offset,
      limit: limit + 1
    })
    const page = rows.slice(0, limit)
    const subtypeIds = [...new Set(page.flatMap((m) => (m.subtype_id ? [m.subtype_id[0]] : [])))]
    const attachmentIds = page.flatMap((m) => m.attachment_ids ?? [])
    const [subtypes, trackings, attachments, authors] = await Promise.all([
      subtypeIds.length ? call('mail.message.subtype', 'read', { ids: subtypeIds, fields: ['internal', 'name'] }) : [],
      trackingsOf(page),
      attachmentIds.length ? call('ir.attachment', 'read', { ids: attachmentIds, fields: ['name', 'mimetype'] }).catch(() => []) : [],
      partners(page.flatMap((m) => (m.author_id ? [m.author_id[0]] : [])))
    ])
    const items = page.flatMap((m) =>
      toActivity(m, {
        internal: new Set((subtypes as any[]).filter((s) => s.internal).map((s) => s.id)),
        trackings,
        attachments: new Map((attachments as any[]).map((a) => [a.id, { id: a.id, name: text(a.name), mime: text(a.mimetype) }])),
        authors
      })
    )
    return { items, more: rows.length > limit }
  }

  /** Whether this key may read tracked values directly (an administrator's), found once. */
  let trackingReadable: boolean | undefined
  /** Whether this Odoo writes tracked changes in the message's body (saas~19.3 and later), found once. */
  let trackingInBody: boolean | undefined

  /**
   * The tracked changes of these messages, by message. Odoo 17: `message_format` gives them to anyone who may read the
   * task. 18 to 19.2: `mail.tracking.value` for an administrator; undefined for anyone else (not readable). From
   * saas~19.3: the body of each `tracking` message, for anyone.
   */
  async function trackingsOf(page: RawMessage[]): Promise<Map<number, RawTracking[]> | undefined> {
    const out = new Map<number, RawTracking[]>()
    const [known, fields] = await Promise.all([who(), taskFields()])
    const byLabel = new Map(Object.entries(fields).map(([name, f]) => [f.string, name]))
    trackingInBody ??= bodyTracks(known.version, known.major)
    if (trackingInBody) {
      for (const m of page)
        if (m.message_type === 'tracking' && typeof m.body === 'string') out.set(m.id, trackingsInBody(m.body).map((t) => ({ ...t, field: byLabel.get(t.label) })))
      return out
    }
    const ids = page.filter((m) => m.message_type === 'notification' && !m.mail_activity_type_id).map((m) => m.id)
    if (!ids.length) return out
    const value = (v: unknown) => (v === false || v === null || v === undefined || v === '' ? undefined : String(v))
    if (known.major < 18) {
      const formatted: any[] = await call('mail.message', 'message_format', { ids })
      for (const m of formatted)
        out.set(
          m.id,
          (m.trackingValues ?? []).map((t: any) => ({
            field: t.fieldName,
            label: t.changedField,
            from: value(t.oldValue?.value),
            to: value(t.newValue?.value)
          }))
        )
      return out
    }
    if (trackingReadable === false) return undefined
    try {
      const messages: any[] = await call('mail.message', 'read', { ids, fields: ['tracking_value_ids'] })
      const valueIds = messages.flatMap((m) => m.tracking_value_ids ?? [])
      const rows: any[] = valueIds.length
        ? await call('mail.tracking.value', 'read', {
            ids: valueIds,
            fields: ['field_id', 'mail_message_id', 'old_value_char', 'new_value_char', 'old_value_datetime', 'new_value_datetime', 'old_value_float', 'new_value_float']
          })
        : []
      trackingReadable = true
      for (const r of rows) {
        // "Stage (Task)": the field's label, then its model's.
        const label = String(r.field_id?.[1] ?? '').replace(/ \([^)]*\)$/, '')
        const field = byLabel.get(label)
        const type = field ? fields[field].type : ''
        const of = (side: 'old' | 'new') =>
          type === 'datetime' || type === 'date' ? value(r[`${side}_value_datetime`] && isoOf(r[`${side}_value_datetime`])) : type === 'float' ? value(r[`${side}_value_float`]) : value(r[`${side}_value_char`])
        const message = r.mail_message_id?.[0]
        out.set(message, [...(out.get(message) ?? []), { field, label, from: of('old'), to: of('new') }])
      }
      return out
    } catch (err) {
      // A version hidden by a proxy: 19.3's `mail.message` has no `tracking_value_ids` ("Invalid field").
      if (err instanceof OdooError && err.said.some((s) => s.includes('tracking_value_ids'))) {
        trackingInBody = true
        return trackingsOf(page)
      }
      if (!(err instanceof OdooError && err.kind === 'missing')) throw err
      trackingReadable = false
      return undefined
    }
  }

  async function task(id: number): Promise<TaskDetail> {
    const fields = await taskFields()
    const hours = 'allocated_hours' in fields ? 'allocated_hours' : 'planned_hours'
    const extra: Spec = {
      description: {},
      child_ids: {},
      depend_on_ids: {},
      message_partner_ids: {},
      message_is_follower: {},
      allow_timesheets: {},
      [hours]: {},
      effective_hours: {},
      subtask_effective_hours: {}
    }
    const answer = await call('project.task', 'web_read', { ids: [id], specification: await spec(extra) }).catch((err) => {
      if (err instanceof OdooError && err.kind === 'missing') throw new OdooError('missing', `No #${id}`, err.said)
      throw err
    })
    const r = answer?.[0]
    if (!r) throw new OdooError('missing', `No #${id}`)
    const base = toTask(r)
    const tracked = 'effective_hours' in fields && !!r.allow_timesheets
    const [subtasks, waiting, todos, followers, activity, lines, url, known] = await Promise.all([
      byIds(r.child_ids ?? []),
      byIds(r.depend_on_ids ?? []),
      todosOf(id),
      partners(r.message_partner_ids ?? []),
      messages(id, 0, ACTIVITY_PAGE),
      tracked ? timeLines(id) : [],
      site(),
      who()
    ])
    return {
      ...base,
      url: `${url || ''}/mail/view?model=project.task&res_id=${id}`,
      commentLinks: known.major >= 18,
      description: text(r.description) && !emptyHtml(text(r.description)) ? text(r.description) : null,
      subtaskLines: subtasks.map(toLine),
      waitingFor: waiting.filter((t) => t.state !== 'done' && t.state !== 'canceled').map(toLine),
      todos,
      time: tracked ? { allocated: Number(r[hours]) || 0, spent: Number(r.effective_hours) || 0, subtasks: Number(r.subtask_effective_hours) || 0, lines } : null,
      followers: [...followers.values()],
      following: !!r.message_is_follower,
      activity: activity.items,
      olderActivity: activity.more
    }
  }

  async function timeLines(id: number) {
    const rows: any[] = await call('account.analytic.line', 'search_read', { domain: [['task_id', '=', id]], fields: ['date', 'unit_amount', 'name', 'employee_id', 'user_id'], order: 'date desc, id desc', limit: 100 })
    return rows.map((l) => ({ id: l.id, date: text(l.date), hours: Number(l.unit_amount) || 0, description: text(l.name) === '/' ? '' : text(l.name), who: ref(l.employee_id) ?? ref(l.user_id) }))
  }

  async function mentionable(id: number, words: string): Promise<Partner[]> {
    const [r] = await call('project.task', 'read', { ids: [id], fields: ['message_partner_ids'] })
    const followers = await partners(r?.message_partner_ids ?? [])
    const like = words.trim().toLowerCase()
    const users: any[] = await call('res.users', 'search_read', { domain: all(['share', '=', false], like && ['name', 'ilike', like]), fields: ['partner_id'], limit: 20, order: 'name' })
    const internal = await partners(users.map((u) => u.partner_id[0]))
    const out = new Map<number, Partner>()
    for (const p of [...followers.values(), ...internal.values()]) if (!like || p.name.toLowerCase().includes(like)) out.set(p.id, p)
    const { partnerId } = await who()
    out.delete(partnerId)
    return [...out.values()]
  }

  // ---- changes ----

  const write = (id: number, vals: Record<string, unknown>) => call('project.task', 'write', { ids: [id], vals }).then(() => undefined)

  const refused = (said: string) => new OdooError('refused', said)

  /** Odoo's value for a deadline: a date on 17, a UTC date and time from 18 (a day alone: its noon, the same day nearly everywhere). */
  async function deadlineOf(value: string): Promise<string> {
    const m = /^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d)(:\d\d)?)?$/.exec(value.trim())
    if (!m || Number.isNaN(Date.parse(m[1]))) throw refused(`"${value}" is no deadline: write YYYY-MM-DD, or YYYY-MM-DD HH:MM:SS in UTC`)
    const { deadlineTime } = await asker()
    return deadlineTime ? `${m[1]} ${m[2] ?? '12:00'}${m[3] ?? ':00'}` : m[1]
  }

  /** Tags by id, or by name (an existing one: an unknown name is refused, never made). */
  async function tagIds(named: (number | string)[]): Promise<number[]> {
    const names = named.filter((t): t is string => typeof t === 'string').map((t) => t.trim())
    const rows: any[] = names.length ? await call('project.tags', 'search_read', { domain: any(...names.map((n): Domain => [['name', '=ilike', n]])), fields: ['name'] }) : []
    return named.map((t) => {
      if (typeof t === 'number') return t
      const found = rows.find((r) => text(r.name).toLowerCase() === t.trim().toLowerCase())
      if (!found) throw refused(`Odoo has no tag "${t}"`)
      return found.id
    })
  }

  /** x2many commands: 6 replaces, 4 adds, 3 removes. */
  async function commands<T>(ids: (list: T[]) => Promise<number[]>, all?: T[], add?: T[], remove?: T[]): Promise<unknown[]> {
    if (all) return [[6, 0, await ids(all)]]
    return [...(await ids(add ?? [])).map((id) => [4, id]), ...(await ids(remove ?? [])).map((id) => [3, id])]
  }

  /** The vals of a change, checked against this Odoo; `projectId`: the task's project (its stages). */
  async function valsOf(c: TaskChange, projectId: number | undefined): Promise<Record<string, unknown>> {
    const vals: Record<string, unknown> = {}
    if (c.title !== undefined) {
      if (!c.title.trim()) throw refused('A task needs a title')
      vals.name = c.title.trim()
    }
    if (c.description !== undefined) vals.description = c.description.trim() ? textToHtml(c.description.trim()) : false
    if (c.stage !== undefined) {
      if (!projectId) throw refused('A task of no project has no stage')
      const own = await stages([projectId])
      const wanted = c.stage
      const stage = own.find((s) => (typeof wanted === 'number' ? s.id === wanted : s.name.toLowerCase() === wanted.trim().toLowerCase()))
      if (!stage) throw refused(`"${wanted}" is not a stage of this project: ${own.map((s) => `${s.name} (${s.id})`).join(', ') || 'it has none'}`)
      vals.stage_id = stage.id
    }
    if (c.state !== undefined) {
      if (!SETTABLE_STATES.includes(c.state)) throw refused(`A state set by hand is one of ${SETTABLE_STATES.join(', ')}`)
      vals.state = ODOO_STATE[c.state]
    }
    if (c.priority !== undefined) {
      const known = await priorities()
      if (!known.some((p) => p.value === c.priority)) throw refused(`This Odoo's priorities: ${known.map((p) => `${p.value} ${p.label}`).join(', ')}`)
      vals.priority = String(c.priority)
    }
    if (c.deadline !== undefined) vals.date_deadline = c.deadline === null ? false : await deadlineOf(c.deadline)
    if (c.assignees || c.assign?.length || c.unassign?.length) {
      const { uid } = await who()
      const users = async (picks: UserPick[]) => picks.map((u) => (u === 'me' ? uid : u))
      vals.user_ids = await commands(users, c.assignees, c.assign, c.unassign)
    }
    if (c.tags || c.addTags?.length || c.removeTags?.length) vals.tag_ids = await commands(tagIds, c.tags, c.addTags, c.removeTags)
    return vals
  }

  /** Changes a task's fields (the agents' update_task); returns the fields written. */
  async function change(id: number, c: TaskChange): Promise<string[]> {
    const [r] = c.stage !== undefined ? await call('project.task', 'read', { ids: [id], fields: ['project_id'] }) : [undefined]
    if (c.stage !== undefined && !r) throw new OdooError('missing', `No #${id}`)
    const vals = await valsOf(c, r?.project_id?.[0])
    if (!Object.keys(vals).length) throw refused('Nothing to change')
    await write(id, vals)
    return Object.keys(vals)
  }

  /** A task in the project with these fields; assigned to the user unless the change names its assignees. Returns its id. */
  async function createWith(projectId: number, c: TaskChange & { title: string }): Promise<number> {
    const vals = await valsOf(c, projectId)
    if (!vals.user_ids) vals.user_ids = [[6, 0, [(await who()).uid]]]
    const [id] = await call('project.task', 'create', { vals_list: [{ ...vals, project_id: projectId }] })
    return Number(id)
  }

  async function setPersonalStage(id: number, stageId: number) {
    // The task's own field reads and writes the user's stage for it (Odoo keeps one per user).
    await write(id, { personal_stage_type_id: stageId })
  }

  async function comment(id: number, c: NewComment): Promise<number> {
    const answer = await call('project.task', 'message_post', {
      ids: [id],
      body: textToHtml(c.text),
      body_is_html: true,
      message_type: 'comment',
      subtype_xmlid: c.as === 'note' ? 'mail.mt_note' : 'mail.mt_comment',
      partner_ids: c.mentions ?? []
    })
    return Number(Array.isArray(answer) ? answer[0] : answer) || 0
  }

  async function todoDone(todoId: number, feedback?: string) {
    await call('mail.activity', 'action_feedback', { ids: [todoId], ...(feedback?.trim() && { feedback: feedback.trim() }) })
  }

  async function logTime(id: number, time: NewTime): Promise<number> {
    const [t] = await call('project.task', 'read', { ids: [id], fields: ['project_id'] })
    const date = time.date ?? localDay()
    const [line] = await call('account.analytic.line', 'create', {
      vals_list: [{ task_id: id, project_id: t?.project_id?.[0], unit_amount: time.hours, date, name: time.description.trim() || '/' }]
    })
    return Number(line) || 0
  }

  async function follow(id: number, on: boolean) {
    const { partnerId } = await who()
    await call('project.task', on ? 'message_subscribe' : 'message_unsubscribe', { ids: [id], partner_ids: [partnerId] })
  }

  async function createTask(title: string, projectId: number): Promise<number> {
    const { uid } = await who()
    const [id] = await call('project.task', 'create', { vals_list: [{ name: title.trim(), project_id: projectId, user_ids: [[6, 0, [uid]]] }] })
    return Number(id)
  }

  const data: OdooData = {
    me,
    projects: () => projects(),
    priorities,
    boardProject,
    choices,
    list,
    columns,
    deadlines,
    count,
    stages,
    personalStages,
    byIds,
    task,
    activity: (id, offset) => messages(id, offset, ACTIVITY_PAGE),
    mentionable,
    setStage: (id, stageId) => write(id, { stage_id: stageId }),
    setState: (id, state) => write(id, { state: ODOO_STATE[state] }),
    setPersonalStage,
    assignToMe: async (id) => write(id, { user_ids: [[4, (await who()).uid]] }),
    unassignMe: async (id) => write(id, { user_ids: [[3, (await who()).uid]] }),
    setPriority: (id, priority) => write(id, { priority: String(priority) }),
    comment,
    todoDone,
    logTime,
    removeTime: (lineId) => call('account.analytic.line', 'unlink', { ids: [lineId] }).then(() => undefined),
    follow: (id) => follow(id, true),
    unfollow: (id) => follow(id, false),
    createTask
  }

  return { ...data, client, search, site, taskFields, asker, partners, messages, change, createWith, OPEN }
}
