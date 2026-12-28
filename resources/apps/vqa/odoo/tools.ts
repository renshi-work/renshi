import { tool } from '@renshi/server'
import { z } from 'zod'
import { plainText } from './activity'
import { all, ODOO_STATE, OPEN, queryDomain, type Domain, type Term } from './domain'
import { activityText, taskItem, taskPath } from './items'
import { parseDomain } from './literal'
import { kept, type Tasks } from './tasks'
import { OdooError, SETTABLE_STATES, STATES, type DeadlineBucket, type Filters, type Partner, type Priority, type Task, type TaskChange } from './types'

/**
 * Odoo Project's tools for the agents (`mcp/odoo.ts`, server `odoo`), standing in for Odoo's own MCP server where it is
 * not given (before saas~19.4, or without an MCP key), on the app's API key and its one client (`instance.ts`).
 *
 * - Reads as Odoo's own server has them (arguments, limits, answers), named short: initial_context, get_models,
 *   get_fields, search, read_group. Never a domain evaluated, never one that does not parse read as `[]`.
 * - Project: find_tasks, read_task, and the writes create_task, update_task, post_message, log_time (no delete, no
 *   write of any other record). Reads never ask; writes ask the user each time.
 * - What Odoo's people wrote (names, labels, text) reaches the agent only from an `untrusted` tool, which Renshi fences;
 *   the writes' errors name records by their ids (create_task and log_time are not fenced).
 */

const MINUTE = 60_000
/** Odoo's own limits: search 50 (at most 200), read_group 100 (at most 500). */
const SEARCH_LIMIT = 50
const SEARCH_MAX = 200
const GROUP_LIMIT = 100
const GROUP_MAX = 500
/** A text value longer than this is cut (an html field, a long note). */
const TEXT_MAX = 2000
/** search's answer stays within this many characters of JSON: 200 records of many long fields would be megabytes. */
const ANSWER_MAX = 100_000
/** A selection shows this many of its values. */
const SELECTION_SHOWN = 15

/** A model or method name as Odoo has them; `_` first is private, refused by Odoo, and JSON-2 puts both in the address. */
const NAME = /^[a-z_][a-z0-9_.]*$/
const checked = (kind: 'model' | 'method', name: string) => {
  if (!NAME.test(name) || name.startsWith('_')) throw new Error(`"${name}" is not ${kind === 'model' ? 'a model' : 'a method'} name Odoo answers`)
  return name
}

const MODEL = z.string().min(1).max(128).describe('The model, such as res.partner or sale.order (get_models lists them)')
const DOMAIN = z
  .union([z.string().max(5000), z.array(z.unknown())])
  .describe("Odoo's domain as a Python literal, such as [('state', '=', 'sale'), ('partner_id.name', 'ilike', 'acme')], with '|', '&' and '!' before the terms they join; JSON works too. Without it, every record")
const OFFSET = z.number().int().min(0).optional().describe('Records to skip, for the next page')
const TASK = z.number().int().positive().describe("The task's number (#4812 → 4812)")
const USERS = z.array(z.union([z.number().int().positive(), z.literal('me')]))
const TAGS = z.array(z.union([z.number().int().positive(), z.string().min(1)]))
const DEADLINE = z.string().describe('YYYY-MM-DD, or YYYY-MM-DD HH:MM:SS in UTC')

/** Odoo's own words after the app's sentence: what the agent can act on. */
function told(err: unknown): never {
  if (err instanceof OdooError) throw new Error(err.said.length && err.said.join(' ') !== err.message ? `${err.message}: ${err.said.join(' ')}` : err.message)
  throw err
}
const guarded = <T>(work: () => Promise<T>): Promise<T> => work().catch(told)

const cell = (value: unknown) => String(value ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()
const yes = (value: unknown) => (value ? 'true' : 'false')

/** "Showing records 1-50 of 312. Call again with offset=50 for more." when more remain; `why` after the count. */
function pagination(what: string, offset: number, shown: number, total?: number, why?: string): string | undefined {
  const end = offset + shown
  if (total === undefined ? shown === 0 : end >= total) return undefined
  return `Showing ${what} ${offset + 1}-${end}${total === undefined ? '' : ` of ${total}`}${why ? ` (${why})` : ''}. Call again with offset=${end} for more.`
}

/** The few closest of `names` to a name that is not one of them. */
function closest(name: string, names: string[]): string[] {
  const distance = (a: string, b: string) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i)
    for (let i = 1; i <= a.length; i++) {
      let previous = row[0]
      row[0] = i
      for (let j = 1; j <= b.length; j++) {
        const kept = row[j]
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
        previous = kept
      }
    }
    return row[b.length]
  }
  return names
    .map((n) => ({ n, d: n.includes(name) || name.includes(n) ? 0 : distance(name, n) }))
    .filter((c) => c.d <= Math.max(2, Math.floor(name.length / 3)))
    .sort((a, b) => a.d - b.d)
    .slice(0, 5)
    .map((c) => c.n)
}

interface FieldInfo {
  string?: string
  type: string
  relation?: string
  selection?: [string, string][] | string
  sortable?: boolean
  groupable?: boolean
  readonly?: boolean
  store?: boolean
  help?: string
}

/** A field's type as get_fields writes it: `many2one(res.partner)`, `selection(draft: Quotation, sale: Sales Order)`. */
function typeOf(f: FieldInfo): string {
  if (f.relation && /^(many2one|one2many|many2many|many2one_reference)$/.test(f.type)) return `${f.type}(${f.relation})`
  if (f.type === 'selection' && Array.isArray(f.selection)) {
    const values = f.selection.slice(0, SELECTION_SHOWN).map(([value, label]) => `${value}: ${label}`)
    const more = f.selection.length - SELECTION_SHOWN
    return `selection(${values.join(', ')}${more > 0 ? `, … ${more} more` : ''})`
  }
  return f.type
}

/** A record's values as the agent reads them: binaries as a marker, html as plain text, long text cut. */
function shown(record: Record<string, unknown>, fields: Record<string, FieldInfo>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).map(([name, value]) => {
      const type = fields[name]?.type
      if (type === 'binary') return [name, typeof value === 'string' && value ? `[binary, ${Math.ceil((value.length * 3) / 4 / 1024)} KB]` : value]
      if (typeof value !== 'string') return [name, value]
      const text = type === 'html' ? plainText(value) : value
      return [name, text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX)}… [${text.length - TEXT_MAX} more characters]` : text]
    })
  )
}

const day = (iso?: string) => iso?.slice(0, 10)

function taskLine(t: Task, priorities: Priority[]): string {
  const priority = t.priority > 0 && (priorities.find((p) => p.value === t.priority)?.label ?? String(t.priority))
  const parts = [
    t.project ? `project ${t.project.name} (${t.project.id})` : 'no project',
    t.stage && `stage ${t.stage.name}`,
    STATES[t.state],
    `assigned to ${t.assignees.map((a) => a.name).join(', ') || 'no one'}`,
    t.deadline && `deadline ${day(t.deadline)}`,
    priority && `priority ${priority}`,
    t.tags.length > 0 && `tags ${t.tags.map((g) => g.name).join(', ')}`
  ]
  return `- #${t.id} ${t.title} · ${parts.filter(Boolean).join(' · ')}`
}

export function toolsOf(odoo: () => Tasks) {
  /** One ORM call of the agent's, its model and method checked first. */
  const ask = <T = any>(model: string, method: string, named: Record<string, unknown> = {}) => odoo().client.call<T>(checked('model', model), checked('method', method), named)

  const fieldsOf = kept(10 * MINUTE, (model: string): Promise<Record<string, FieldInfo>> =>
    ask(model, 'fields_get', { attributes: ['string', 'type', 'relation', 'selection', 'sortable', 'groupable', 'readonly', 'store', 'help'] })
  )

  /** The task's link in Odoo, for what the agent tells the user. */
  const linkOf = async (id: number) => `${await odoo().site()}/mail/view?model=project.task&res_id=${id}`

  // ---- reads, as Odoo's own MCP server ----

  const initial_context = tool({
    title: 'Odoo context',
    description:
      'The Odoo user the tools act as (name, user and partner ids), their timezone and language, the active company and all of theirs, and the Odoo version. Call it first: every other tool reads and writes as this user.',
    input: z.object({}),
    readOnly: true,
    run: () =>
      guarded(async () => {
        const tasks = odoo()
        const known = await tasks.client.who()
        const [context, users, me] = await Promise.all([ask('res.users', 'context_get'), ask('res.users', 'read', { ids: [known.uid], fields: ['company_id'] }), tasks.me()])
        const active = users?.[0]?.company_id
        return {
          user: { id: me.id, name: me.name, partner_id: me.partnerId },
          tz: context?.tz || 'UTC',
          lang: context?.lang || '',
          company: Array.isArray(active) ? { id: active[0], name: String(active[1] ?? '') } : null,
          companies: me.companies,
          version: me.version,
          site: me.site
        }
      }),
    forAgent: (c) => ({
      text: [
        '# Odoo context',
        `- User: ${c.user.name} (user id ${c.user.id}, partner id ${c.user.partner_id})`,
        `- Timezone: ${c.tz}${c.lang ? `; language: ${c.lang}` : ''}`,
        c.company && `- Active company: ${c.company.name} (${c.company.id})`,
        `- Companies (all of them are read): ${c.companies.map((k) => `${k.name} (${k.id})`).join(', ')}`,
        `- Odoo ${c.version} at ${c.site}`,
        '- Dates and times are UTC (YYYY-MM-DD HH:MM:SS); dates alone are YYYY-MM-DD.'
      ]
        .filter(Boolean)
        .join('\n')
    })
  })

  const get_models = tool({
    title: 'List the models',
    description: 'The models the user may read: their technical name (what the other tools take as model_name) and their name in Odoo.',
    input: z.object({}),
    readOnly: true,
    run: () =>
      guarded(async () => {
        const rows: { model: string; display_name: string }[] = await ask('ir.model', 'get_available_models')
        return (rows ?? []).map((r) => ({ model: r.model, description: r.display_name })).sort((a, b) => a.model.localeCompare(b.model))
      }),
    forAgent: (models) => ({ text: ['model|description', ...models.map((m) => `${cell(m.model)}|${cell(m.description)}`)].join('\n') })
  })

  const fieldsInput = z.object({
    model_name: MODEL,
    include_description: z.boolean().optional().describe("Add each field's help text")
  })
  const get_fields = tool({
    title: 'List the fields',
    description: "A model's fields: name, label, type (with the related model, a selection's values), whether search may sort and read_group group by it, and whether it is read-only.",
    input: fieldsInput,
    readOnly: true,
    // Labels, help and a selection's labels are what an Odoo administrator wrote (Studio, translations).
    untrusted: true,
    run: ({ model_name, include_description }) =>
      guarded(async () => {
        const fields = await fieldsOf(model_name)
        const rows = Object.entries(fields)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([name, f]) => {
            // `groupable` came with 18; on 17 what can be sorted (a stored column) groups, and many2many too.
            const groupable = f.groupable ?? (!!f.sortable || f.type === 'many2many')
            const line = [name, f.string, typeOf(f), yes(f.sortable), yes(groupable), yes(f.readonly)].map(cell).join('|')
            return include_description ? `${line}|${cell(f.help).slice(0, 300)}` : line
          })
        return { model: model_name, header: `field_name|display_name|type|sortable|groupable|readonly${include_description ? '|description' : ''}`, rows }
      }),
    forAgent: (r) => ({ text: [`# ${r.model}: ${r.rows.length} fields`, r.header, ...r.rows].join('\n') })
  })

  const searchInput = z.object({
    model_name: MODEL,
    domain: DOMAIN.optional(),
    fields: z.array(z.string().min(1)).optional().describe('The fields to read (get_fields lists them); without them, only display_name. Name few: html and one2many / many2many fields are long'),
    offset: OFFSET,
    limit: z.number().int().min(1).optional().describe(`How many records, ${SEARCH_LIMIT} by default, at most ${SEARCH_MAX}`),
    order: z.string().max(200).optional().describe("Such as 'date_order desc, id'")
  })
  const search = tool({
    title: 'Search records',
    description: `Read the records of a model that match a domain, with the fields asked (only display_name without fields), ${SEARCH_LIMIT} at a time (at most ${SEARCH_MAX}), with how many match in all. Many2one values are [id, name], dates UTC.`,
    input: searchInput,
    readOnly: true,
    untrusted: true,
    run: (input) =>
      guarded(async () => {
        const domain = parseDomain(input.domain)
        const fields = await fieldsOf(input.model_name)
        const wanted = input.fields?.length ? [...new Set(input.fields)] : ['display_name']
        // Every model has an id and a name to show, whether its fields_get lists them or not.
        const unknown = wanted.filter((f) => !(f in fields) && f !== 'id' && f !== 'display_name')
        if (unknown.length)
          throw new Error(
            unknown
              .map((f) => {
                const near = closest(f, Object.keys(fields))
                return `${input.model_name} has no field "${f}"${near.length ? ` (did you mean ${near.join(', ')}?)` : ''}`
              })
              .join('. ')
          )
        const offset = input.offset ?? 0
        const limit = Math.min(input.limit ?? SEARCH_LIMIT, SEARCH_MAX)
        const rows: Record<string, unknown>[] = await ask(input.model_name, 'search_read', { domain, fields: wanted, offset, limit, ...(input.order && { order: input.order }) })
        // Fewer than asked: the count is known without asking it.
        const total = rows.length < limit && (rows.length > 0 || offset === 0) ? offset + rows.length : Number(await ask(input.model_name, 'search_count', { domain })) || 0
        // As many records as the answer holds, the next ones from the next offset.
        const records: Record<string, unknown>[] = []
        let size = 0
        for (const row of rows) {
          const record = shown(row, fields)
          const length = JSON.stringify(record).length + 1
          if (size + length > ANSWER_MAX - 1000) {
            if (!records.length) throw new Error(`One record of ${input.model_name} with these fields is ${length} characters, more than an answer holds (${ANSWER_MAX}): ask fewer fields`)
            break
          }
          records.push(record)
          size += length
        }
        const cut = records.length < rows.length ? `as many as one answer holds; fewer fields bring more at a time` : undefined
        const more = pagination('records', offset, records.length, total, cut)
        return { records, total_count: total, ...(more && { pagination: more }) }
      }),
    forAgent: (r) => ({ text: JSON.stringify(r) })
  })

  const groupInput = z.object({
    model_name: MODEL,
    domain: DOMAIN.optional(),
    groupby: z.array(z.string().regex(/^[a-zA-Z][\w.]*(:[a-z_]+)?$/)).optional().describe("Fields to group by, a date's with its granularity: ['partner_id', 'date_order:month'] (day, week, month, quarter, year). None: one group of all"),
    aggregates: z
      .array(z.string().regex(/^(__count|[a-zA-Z][\w.]*:[a-z_]+)$/))
      .optional()
      .describe("What to compute per group: ['__count', 'amount_total:sum'] (sum, avg, min, max, count, count_distinct, bool_and, bool_or). __count by default"),
    having: DOMAIN.optional().describe("A domain on the aggregates, such as [('amount_total:sum', '>', 1000)] (Odoo 19 and later)"),
    offset: OFFSET,
    limit: z.number().int().min(1).optional().describe(`How many groups, ${GROUP_LIMIT} by default, at most ${GROUP_MAX}`),
    order: z.string().max(200).optional().describe("Such as 'amount_total:sum desc'")
  })
  const read_group = tool({
    title: 'Group records',
    description: `Count and total a model's records by group (sales per customer and month, tasks per stage). ${GROUP_LIMIT} groups at a time, at most ${GROUP_MAX}. Each group gives its groupby values ([id, name] for a many2one) and its aggregates by their names.`,
    input: groupInput,
    readOnly: true,
    untrusted: true,
    run: (input) =>
      guarded(async () => {
        const domain = parseDomain(input.domain)
        const having = parseDomain(input.having)
        const groupby = input.groupby ?? []
        const aggregates = input.aggregates?.length ? input.aggregates : ['__count']
        const offset = input.offset ?? 0
        const limit = Math.min(input.limit ?? GROUP_LIMIT, GROUP_MAX)
        const { major } = await odoo().client.who()
        let groups: Record<string, unknown>[]
        if (major >= 19) {
          // formatted_read_group came with saas~18.2 and 19; read_group is deprecated on 19.0 and gone from saas~19.1.
          const rows: Record<string, unknown>[] = await ask(input.model_name, 'formatted_read_group', {
            domain,
            groupby,
            aggregates,
            having,
            offset,
            limit,
            ...(input.order && { order: input.order })
          })
          groups = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k === '__count' || !k.startsWith('__'))))
        } else {
          if (having.length) throw new Error('Odoo before 19 groups without having: ask for the groups, ordered, and keep those you need')
          // 17 and 18: read_group names 'amount_total:sum' by its field alone, so with 'amount_total:max' both would be one
          // value. Each goes as 'name:func(field)' under a name of its own, and comes back by it; lazy=false groups by
          // every field and counts in __count.
          const names = new Map<string, string>()
          const taken = new Set(['__count', ...groupby, ...groupby.map((g) => g.split(':')[0])])
          for (const a of aggregates) {
            if (a === '__count' || names.has(a)) continue
            const [field, func] = a.split(':')
            // read_group reads a name of letters, digits and _ only: 'partner_id.x:sum' would total partner_id.
            if (!/^\w+$/.test(field)) throw new Error(`Odoo before 19 totals a model's own fields, not "${field}": group by it, or total it on its model`)
            let name = `${field}_${func}`
            for (let n = 2; taken.has(name); n++) name = `${field}_${func}_${n}`
            taken.add(name)
            names.set(a, name)
          }
          const rows: Record<string, unknown>[] = await ask(input.model_name, 'read_group', {
            domain,
            fields: [...names].map(([a, name]) => `${name}:${a.split(':')[1]}(${a.split(':')[0]})`),
            groupby,
            offset,
            limit,
            lazy: false,
            ...(input.order && {
              orderby: input.order.replace(/([\w.]+):(sum|avg|min|max|count|count_distinct|bool_and|bool_or|array_agg)\b/g, (whole, field: string) => names.get(whole) ?? field)
            })
          })
          groups = rows.map((r) => Object.fromEntries([...groupby.map((g) => [g, r[g]]), ...aggregates.map((a) => [a, a === '__count' ? r.__count : r[names.get(a)!]])]))
        }
        const more = groups.length === limit ? pagination('groups', offset, groups.length) : undefined
        return { groups, ...(more && { pagination: more }) }
      }),
    forAgent: (r) => ({ text: JSON.stringify(r) })
  })

  // ---- project: reads ----

  const findInput = z.object({
    text: z.string().optional().describe("Words in the title or the description; '#4812' finds that task"),
    project: z.union([z.number().int().positive(), z.string().min(1)]).optional().describe("The project's id, or words of its name"),
    assignee: z.union([z.literal('me'), z.literal('none'), z.number().int().positive(), z.string().min(1)]).optional().describe("'me', 'none' (no one), a user's id or words of their name"),
    stage: z.string().optional().describe("Words of the stage's name"),
    status: z.enum(['open', 'closed', 'all']).optional().describe('open (the default): neither done nor cancelled'),
    deadline: z.enum(['overdue', 'today', 'week', 'next-week', 'later', 'none']).optional().describe("Deadline: overdue, today, this week, next week, later, or 'none' (no deadline)"),
    offset: OFFSET,
    limit: z.number().int().min(1).optional().describe(`How many, ${SEARCH_LIMIT} by default, at most ${SEARCH_MAX}`)
  })
  const find_tasks = tool({
    title: 'Find tasks',
    description:
      "Find Odoo project tasks: by words, project, assignee (the user is 'me'), stage, open or closed, deadline. The nearest deadline first. Each line: #number, title, project (id), stage, state, assignees, deadline, priority, tags. read_task gives one whole.",
    input: findInput,
    readOnly: true,
    untrusted: true,
    run: (input) =>
      guarded(async () => {
        const tasks = odoo()
        const who = await tasks.asker()
        const filters: Filters = {}
        const { project, assignee } = input
        if (typeof project === 'number') filters.project = [String(project)]
        if (assignee === 'me' || assignee === 'none' || typeof assignee === 'number') filters.assignee = [String(assignee)]
        if (input.deadline) filters.deadline = [input.deadline as DeadlineBucket]
        const status = input.status ?? 'open'
        const domain: Domain = all(
          queryDomain({ base: 'all', text: input.text ?? '', filters }, [], who),
          status === 'open' && OPEN,
          status === 'closed' && (['state', 'in', [ODOO_STATE.done, ODOO_STATE.canceled]] as Term),
          typeof project === 'string' && (['project_id', 'ilike', project.trim()] as Term),
          typeof assignee === 'string' && assignee !== 'me' && assignee !== 'none' && (['user_ids', 'ilike', assignee.trim()] as Term),
          input.stage?.trim() && (['stage_id', 'ilike', input.stage.trim()] as Term)
        )
        const offset = input.offset ?? 0
        const limit = Math.min(input.limit ?? SEARCH_LIMIT, SEARCH_MAX)
        const [found, priorities] = await Promise.all([tasks.search(domain, { offset, limit, order: 'date_deadline asc, priority desc, id desc' }), tasks.priorities()])
        return { ...found, offset, priorities }
      }),
    forAgent: ({ tasks, total, offset, priorities }) => ({
      text: total
        ? [pagination('tasks', offset, tasks.length, total) ?? `${total} ${total === 1 ? 'task' : 'tasks'}.`, ...tasks.map((t) => taskLine(t, priorities))].join('\n')
        : 'No task matches.'
    })
  })

  const read_task = tool({
    title: 'Read a task',
    description: 'One Odoo task whole, in Markdown: its description, facts, priority, sub-tasks, to-dos, time, the stages of its project, and its chatter (comments and changes), newest first.',
    input: z.object({ id: TASK }),
    readOnly: true,
    untrusted: true,
    run: ({ id }) =>
      guarded(async () => {
        const tasks = odoo()
        const [detail, priorities] = await Promise.all([tasks.task(id), tasks.priorities()])
        const stages = detail.project ? await tasks.stages([detail.project.id]) : []
        return { detail, priorities, stages }
      }),
    forAgent: ({ detail, priorities, stages }) => {
      // The item's text without its latest comments: the whole chatter follows.
      const item = taskItem(detail, { ...detail, activity: [] })
      const priority = priorities.find((p) => p.value === detail.priority)
      const forChanges = [
        detail.project && `- Project: ${detail.project.name} (${detail.project.id})`,
        `- Priority: ${detail.priority}${priority ? ` ${priority.label}` : ''} (this Odoo's: ${priorities.map((p) => `${p.value} ${p.label}`).join(', ')})`,
        stages.length > 0 && `- Stages of the project: ${stages.map((s) => `${s.name} (${s.id})`).join(', ')}`,
        `- Time tracked: ${detail.time ? 'yes' : 'no'}`
      ]
      const chatter = detail.activity.map(activityText)
      return {
        text: [
          `# #${detail.id} ${detail.title}`,
          item.text,
          `## For changes\n\n${forChanges.filter(Boolean).join('\n')}`,
          chatter.length > 0 && `## Chatter, newest first\n\n${chatter.join('\n\n')}${detail.olderActivity ? '\n\n(Older messages: in Odoo.)' : ''}`
        ]
          .filter(Boolean)
          .join('\n\n'),
        open: { label: 'Show in Odoo Project', path: taskPath(detail.id) }
      }
    }
  })

  // ---- project: writes ----

  const written = async (id: number, what: string) => ({ id, what, link: await linkOf(id) })
  const writtenText = (r: { id: number; what: string; link: string }) => ({ text: `${r.what} Link: ${r.link}`, open: { label: 'Show in Odoo Project', path: taskPath(r.id) } })

  const createInput = z.object({
    title: z.string().min(1).max(500),
    project: z.union([z.number().int().positive(), z.string().min(1)]).describe("The project's id, or its name"),
    description: z.string().max(20_000).optional().describe('Plain text; blank lines make paragraphs'),
    stage: z.union([z.number().int().positive(), z.string().min(1)]).optional().describe("One of the project's stages, by id or name; its first stage without it"),
    priority: z.number().int().min(0).max(3).optional().describe("0 normal (17 and 18: 0 or 1 High; 19: 0 Low to 3 Urgent; read_task says this Odoo's)"),
    deadline: DEADLINE.optional(),
    assignees: USERS.optional().describe("User ids, or 'me'; the user without it, [] for no one"),
    tags: TAGS.optional().describe('Existing tags, by id or name')
  })
  const create_task = tool({
    title: 'Create a task',
    description: 'Create an Odoo task in a project, assigned to the user unless assignees say otherwise.',
    input: createInput,
    // Its errors may quote Odoo's words: stage names, what Odoo said.
    untrusted: true,
    run: (input) =>
      guarded(async () => {
        const tasks = odoo()
        let projectId: number
        if (typeof input.project === 'number') projectId = input.project
        else {
          const name = input.project.trim().toLowerCase()
          const projects = await tasks.projects()
          const found = projects.filter((p) => p.name.toLowerCase() === name)
          // By ids: create_task's errors are not fenced, and a project's name is someone's words (search project.project gives them).
          if (found.length !== 1)
            throw new Error(
              found.length
                ? `Several projects are called "${input.project}" (${found.map((p) => p.id).join(', ')}): name one by its id`
                : `No project is called "${input.project}": name it by its id (search project.project for the projects and their ids)`
            )
          projectId = found[0].id
        }
        const id = await tasks.createWith(projectId, { title: input.title, description: input.description, stage: input.stage, priority: input.priority, deadline: input.deadline, assignees: input.assignees, tags: input.tags })
        return written(id, `Created task #${id}.`)
      }),
    forAgent: writtenText
  })

  const updateInput = z.object({
    id: TASK,
    title: z.string().min(1).max(500).optional(),
    description: z.string().max(20_000).optional().describe('Plain text, the whole description (it replaces it); "" empties it'),
    stage: z.union([z.number().int().positive(), z.string().min(1)]).optional().describe("One of the project's stages, by id or name (read_task lists them)"),
    state: z.enum(SETTABLE_STATES as [string, ...string[]]).optional().describe('in_progress, changes_requested, approved, done, canceled'),
    priority: z.number().int().min(0).max(3).optional().describe("One of this Odoo's priorities (read_task lists them)"),
    deadline: DEADLINE.nullable().optional().describe('YYYY-MM-DD, or YYYY-MM-DD HH:MM:SS in UTC; null removes it'),
    assignees: USERS.optional().describe("Every assignee, replacing them: user ids, or 'me'; [] for no one"),
    assign: USERS.optional().describe("Users to add: ids, or 'me'"),
    unassign: USERS.optional().describe("Users to remove: ids, or 'me'"),
    tags: TAGS.optional().describe('Every tag, replacing them: existing tags, by id or name'),
    add_tags: TAGS.optional(),
    remove_tags: TAGS.optional()
  })
  const update_task = tool({
    title: 'Update a task',
    description: "Change an Odoo task's title, description, stage, state, priority, deadline, assignees or tags. Only the fields given change.",
    input: updateInput,
    // Its errors may quote Odoo's words: stage names, what Odoo said.
    untrusted: true,
    run: ({ id, add_tags, remove_tags, state, ...rest }) =>
      guarded(async () => {
        const change: TaskChange = { ...rest, ...(state && { state: state as TaskChange['state'] }), addTags: add_tags, removeTags: remove_tags }
        const fields = await odoo().change(id, change)
        return written(id, `Updated task #${id}: ${fields.join(', ')}.`)
      }),
    forAgent: writtenText
  })

  const postInput = z.object({
    id: TASK,
    text: z.string().min(1).max(20_000).describe('Plain text; blank lines make paragraphs'),
    as: z.enum(['note', 'message']).optional().describe('note (the default): the team only, no email; message: emailed to every follower, customers too'),
    mentions: z.array(z.union([z.number().int().positive(), z.string().min(1)])).optional().describe('People to notify, by partner id or name (followers and internal users); write @Name in the text too')
  })
  const post_message = tool({
    title: 'Post on a task',
    description: "Post on an Odoo task's chatter: a note for the team (the default), or a message emailed to its followers.",
    input: postInput,
    // It names the people mentioned, whose names are their own words (a portal customer writes theirs).
    untrusted: true,
    run: ({ id, text, as = 'note', mentions = [] }) =>
      guarded(async () => {
        const tasks = odoo()
        const named: Partner[] = []
        for (const m of mentions) {
          if (typeof m === 'number') {
            const p = (await tasks.partners([m])).get(m)
            if (!p) throw new Error(`No partner ${m}`)
            named.push(p)
            continue
          }
          const found = await tasks.mentionable(id, m)
          const exact = found.filter((p) => p.name.toLowerCase() === m.trim().toLowerCase())
          const pick = exact.length === 1 ? exact : found
          // By ids, as the writes' errors: search res.partner with them gives their names.
          if (pick.length !== 1)
            throw new Error(pick.length ? `Several people match "${m}" (partners ${pick.map((p) => p.id).join(', ')}): mention one by its partner id` : `No one to mention matches "${m}"`)
          named.push(pick[0])
        }
        // As the app's own box: a note naming someone outside the company would email them.
        const outside = as === 'note' ? named.filter((p) => p.external) : []
        if (outside.length)
          throw new Error(
            `${outside.length === 1 ? 'Partner' : 'Partners'} ${outside.map((p) => p.id).join(', ')} ${outside.length === 1 ? 'is' : 'are'} outside the company: a note mentioning them would email them. Post a message, or leave them out.`
          )
        const messageId = await tasks.comment(id, { text, as, mentions: named.map((p) => p.id) })
        return written(id, `Posted a ${as} on task #${id} (message ${messageId}${named.length ? `, mentioning ${named.map((p) => p.name).join(', ')}` : ''}).`)
      }),
    forAgent: writtenText
  })

  const timeInput = z.object({
    id: TASK,
    hours: z.number().positive().max(24).describe('Hours spent, such as 1.5'),
    date: z.string().regex(/^\d{4}-\d\d-\d\d$/).optional().describe('YYYY-MM-DD; today without it'),
    description: z.string().max(2000).optional().describe('What was done')
  })
  const log_time = tool({
    title: 'Log time',
    description: "Log time spent on an Odoo task under the user's name (a timesheet line), where its project tracks time.",
    input: timeInput,
    // Its errors may quote Odoo's words: stage names, what Odoo said.
    untrusted: true,
    run: ({ id, hours, date, description }) =>
      guarded(async () => {
        const tasks = odoo()
        if (!('allow_timesheets' in (await tasks.taskFields()))) throw new Error('This Odoo has no Timesheets: time cannot be logged')
        const [task] = await ask('project.task', 'read', { ids: [id], fields: ['allow_timesheets', 'project_id'] })
        if (!task) throw new Error(`No task #${id}`)
        if (!task.allow_timesheets) throw new Error(Array.isArray(task.project_id) ? `Project ${task.project_id[0]} of task #${id} does not track time` : `Task #${id} has no project: time is logged in a project's`)
        const line = await tasks.logTime(id, { hours, date, description: description ?? '' })
        return written(id, `Logged ${hours} h on task #${id}${date ? ` for ${date}` : ''} (line ${line}).`)
      }),
    forAgent: writtenText
  })

  return { initial_context, get_models, get_fields, search, read_group, find_tasks, read_task, create_task, update_task, post_message, log_time }
}
