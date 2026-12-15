import { fetch, fetchDataUrl, server } from '@renshi/app'
import { differenceInCalendarDays, format } from 'date-fns'
import { textToAdf } from './adf'
import { enc, jiraClient, SIGNED_IN } from './client'
import { both, isIn, isKey, isNotIn } from './jql'
import { BOARD_LIMIT, jiraTickets, toChanges, toComment, toPerson, toStatus } from './tickets'
import {
  JiraError,
  type BacklogGroup,
  type Choice,
  type Facet,
  type JiraData,
  type Move,
  type MoveField,
  type Person,
  type Query,
  type Rank,
  type Sprint,
  type Status,
  type Ticket,
  type Tone
} from './types'

/** Everything the pages ask Jira. */

const client = jiraClient(fetch, {
  scoped: () => server.scoped() as Promise<boolean>,
  remember: (scoped) => server.rememberScoped(scoped)
})
const { get, post, put, del } = client
const read = jiraTickets(client)

const FILE = /^\/rest\/api\/\d+\/attachment\/(content|thumbnail)\/\d+$/
/** A picture attached to a ticket, as something an <img> can show. Only Jira's own: it is fetched signed in. */
export async function picture(url: string): Promise<string> {
  const base = await client.base()
  const at = URL.parse(url)
  const address = at ? at.origin + at.pathname : ''
  // Jira names its files on the site, or on the address a token with scopes uses.
  const from = [await read.site(), base].find((start) => address.startsWith(`${start}/`))
  const file = from && address.slice(from.length)
  if (!file || !FILE.test(file)) throw new JiraError('other', 'Not a file of this Jira')
  return fetchDataUrl(base + file, { headers: SIGNED_IN })
}

/** The comment property that says which thread a reply made in Renshi belongs to. */
// Keeps its vQA name: the replies written before the rename carry it in Jira.
const PARENT = 'vqa.parent'

const inOrder = (jql: string, order: string) => `${jql} ORDER BY ${order}`
const RANKED = 'Rank ASC'
const LATEST = 'updated DESC'

// ---- the choices of a filter ----

function when(s: Sprint): string | undefined {
  if (s.state === 'future') return s.start && `starts ${format(s.start, 'MMM d')}`
  if (!s.end) return undefined
  const days = differenceInCalendarDays(s.end, new Date())
  if (s.state === 'closed' || days < 0) return `ended ${format(s.end, 'MMM d')}`
  return days === 0 ? 'last day' : `${days} day${days === 1 ? '' : 's'} left`
}

/** Who and what the spaces' latest tickets name, the most frequent first: Jira has no such list per space. */
async function lately(spaces: string[], field: 'assignee' | 'reporter' | 'labels'): Promise<any[]> {
  const issues = await read.allIssues(inOrder(isIn('project', spaces), LATEST), 500, { fields: [field], max: 500 })
  const counts = new Map<string, { value: any; n: number }>()
  for (const value of issues.flatMap((i) => i.fields[field] ?? [])) {
    const id = value.accountId ?? value
    counts.set(id, { value, n: (counts.get(id)?.n ?? 0) + 1 })
  }
  return [...counts.values()].sort((a, b) => b.n - a.n).map((c) => c.value)
}

async function peopleChoices(facet: 'assignee' | 'reporter', query: Query, spaces: string[]): Promise<Choice[]> {
  const found = (await lately(spaces, facet)).flatMap((p) => toPerson(p) ?? [])
  const missing = (query.filters[facet] ?? []).filter((id) => id !== 'me' && id !== 'none' && !found.some((p) => p.id === id))
  const others = missing.length ? (await get(`/rest/api/3/user/bulk?maxResults=50&${missing.map((id) => `accountId=${enc(id)}`).join('&')}`)).values.flatMap((p: any) => toPerson(p) ?? []) : []
  const me = await client.me()
  const people: Person[] = [...others, ...found].filter((p) => p.id !== me.id)
  return [{ value: 'me', label: 'Me' }, ...people.map((p) => ({ value: p.id, label: p.name })), ...(facet === 'assignee' ? [{ value: 'none', label: 'No one' }] : [])]
}

async function sprintChoices(query: Query, spaces: string[]): Promise<Choice[]> {
  const choice = (s: Sprint): Choice => ({ value: String(s.id), label: spaces.length > 1 ? `${s.space} ${s.name}` : s.name, hint: when(s) })
  const { sprints } = await read.plan(spaces)
  if (query.base === 'sprint') return sprints.filter((s) => s.state === 'active').map(choice)
  const ended = await read.endedSprints(spaces)
  return [{ value: 'active', label: 'Active sprints' }, ...[...sprints, ...ended].map(choice), { value: 'none', label: 'No sprint' }]
}

async function workflowChoices(facet: 'status' | 'type', spaces: string[]): Promise<Choice[]> {
  const types: any[] = (await read.each(spaces, (s) => get(`/rest/api/3/project/${enc(s)}/statuses`))).flat()
  if (facet === 'type') return [...new Set(types.map((t) => t.name as string))].map((name) => ({ value: name, label: name }))
  const tones: Tone[] = ['todo', 'doing', 'done']
  const byName = new Map<string, Status>(types.flatMap((t) => t.statuses.map(toStatus)).map((s: Status) => [s.name, s]))
  return [...byName.values()].sort((a, b) => tones.indexOf(a.tone) - tones.indexOf(b.tone)).map((s) => ({ value: s.name, label: s.name, tone: s.tone }))
}

async function epicChoices(query: Query, spaces: string[]): Promise<Choice[]> {
  const { epics } = await read.types()
  const open = epics.length
    ? await read.allIssues(inOrder(both(isIn('project', spaces), isIn('issuetype', epics), 'statusCategory != Done'), LATEST), 200, { fields: ['summary'] })
    : []
  const found = open.map((i) => ({ key: i.key, title: String(i.fields.summary) }))
  const missing = (query.filters.epic ?? []).filter((key) => !found.some((e) => e.key === key))
  return [...(await read.byKeys(missing)), ...found].map((e) => ({ value: e.key, label: e.title, hint: e.key }))
}

// ---- moving a ticket ----

const isComment = (key: string, field: any) => key === 'comment' || field.schema?.system === 'comment'
const RICH = /:textarea$/

function toMoveField(key: string, field: any): MoveField {
  const schema = field.schema ?? {}
  const base = { key, name: field.name ?? key }
  const choices: Choice[] = (field.allowedValues ?? []).flatMap((v: any) => (v?.id ? [{ value: String(v.id), label: v.name ?? v.value ?? String(v.id) }] : []))
  if (isComment(key, field)) return { ...base, key: 'comment', input: 'paragraph' }
  // Two lists in one: Jira's own form has it.
  if (schema.type === 'option-with-child') return { ...base, input: 'unsupported' }
  if (choices.length) return { ...base, input: schema.type === 'array' ? 'choices' : 'choice', choices }
  if (schema.type === 'user') return { ...base, input: 'person' }
  if (schema.type === 'number') return { ...base, input: 'number' }
  if (schema.type === 'date') return { ...base, input: 'date' }
  if (schema.type === 'string') return { ...base, input: RICH.test(schema.custom ?? '') || ['description', 'environment'].includes(schema.system) ? 'paragraph' : 'text' }
  return { ...base, input: 'unsupported' }
}

/** A field's value the way Jira takes it. */
function given(field: MoveField, value: string | string[]): unknown {
  const one = String(value)
  if (field.input === 'choices') return [value].flat().map((id) => ({ id }))
  if (field.input === 'choice') return { id: one }
  if (field.input === 'person') return { accountId: one }
  if (field.input === 'number') return Number(one)
  return field.input === 'paragraph' ? textToAdf(one) : one
}

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']

/** Jira's refusal in plain words, with the reason when the ticket shows it. */
async function refusal(key: string, move: Move, err: JiraError): Promise<JiraError> {
  const plain = `Jira refused ${move.name}`
  if (!err.said.some((s) => /sub-?tasks?/i.test(s))) return new JiraError('refused', `${plain}.`, err.said)
  const issue = await get(`/rest/api/3/issue/${enc(key)}?fields=subtasks`).catch(() => null)
  const open = (issue?.fields.subtasks ?? []).filter((s: any) => toStatus(s.fields?.status).tone !== 'done').length
  const why = open ? `: ${NUMBERS[open] ?? open} sub-task${open === 1 ? ' is' : 's are'} still open.` : '.'
  return new JiraError('refused', plain + why, err.said)
}

/** After a change: the lists loaded next must show it. */
async function changed(key: string) {
  const [ticket] = await read.byKeys([key])
  if (ticket) read.note(ticket.id)
}

// ---- the pages' calls ----

export const jira: JiraData = {
  me: async () => ({ ...(await client.me()), site: await read.site() }),

  async spaces() {
    const spaces: any[] = []
    for (let last = false; !last && spaces.length < 2000; ) {
      const page = await get(`/rest/api/3/project/search?orderBy=name&maxResults=100&startAt=${spaces.length}`)
      spaces.push(...page.values)
      last = page.isLast !== false || !page.values.length
    }
    return spaces.map((s) => ({ id: String(s.id), key: s.key, name: s.name }))
  },

  async recentSpaces() {
    const mine = '(assignee = currentUser() OR reporter = currentUser()) AND updated >= "-30d"'
    const issues = await read.allIssues(inOrder(mine, LATEST), 100, { fields: ['project'] })
    return [...new Set(issues.map((i) => i.fields.project.key as string))]
  },

  async choices(facet: Facet, query, spaces) {
    if (facet === 'space') return (await jira.spaces()).filter((s) => spaces.includes(s.key) || query.filters.space?.includes(s.key)).map((s) => ({ value: s.key, label: s.key, hint: s.name }))
    const keys = read.spacesOf(query, spaces)
    if (!keys.length) return []
    if (facet === 'status' || facet === 'type') return workflowChoices(facet, keys)
    if (facet === 'assignee' || facet === 'reporter') return peopleChoices(facet, query, keys)
    if (facet === 'sprint') return sprintChoices(query, keys)
    if (facet === 'epic') return epicChoices(query, keys)
    return (await lately(keys, 'labels')).map((label) => ({ value: label, label }))
  },

  async sprint(query, spaces) {
    const keys = read.spacesOf(query, spaces)
    const plan = await read.plan(keys, true)
    const { sprints: shown, picked } = read.sprintsShown(query, plan)
    const all: Query = { base: 'sprint', text: '', filters: { space: query.filters.space } }
    const [jql, whole] = await Promise.all([read.viewJql(query, spaces), read.viewJql(all, spaces)])
    const load = async (q: string | undefined, fields?: string[]) => (q ? read.allIssues(inOrder(q, RANKED), BOARD_LIMIT, { fields }) : [])
    const f = await read.fields()
    const issues = load(jql)
    const [found, everything] = await Promise.all([issues, jql === whole ? issues : load(whole, ['status', ...(f.sprint ? [f.sprint] : [])])])

    const progress: Record<number, Record<Tone, number>> = {}
    for (const issue of everything) {
      const { tone } = toStatus(issue.fields.status)
      for (const s of (f.sprint && issue.fields[f.sprint]) || []) (progress[s.id] ??= { todo: 0, doing: 0, done: 0 })[tone]++
    }
    const kept = (s: (typeof shown)[number]) => s.own || !!progress[s.id]
    const sprints = plan.sprints.filter((s) => s.state === 'active' && kept(s))
    return {
      sprints,
      progress: Object.fromEntries(sprints.map((s) => [s.id, progress[s.id] ?? { todo: 0, doing: 0, done: 0 }])),
      columns: await read.columns([...shown.filter(kept).map((s) => s.boardId), ...(picked ? [] : plan.kanban.flatMap((k) => k.boards))]),
      tickets: found.map((i) => read.toTicket(i, f)),
      kanban: plan.kanban.length > 0 && plan.kanban.length === keys.length
    }
  },

  async backlog(query, spaces) {
    const keys = read.spacesOf(query, spaces)
    const [{ sprints }, { epics, subtasks }] = await Promise.all([read.plan(keys, true), read.types()])
    const [work, any] = await Promise.all([read.viewJql({ ...query, base: 'backlog' }, spaces), read.viewJql({ ...query, base: 'all', filters: { ...query.filters, space: keys } }, spaces)])
    if (!work || !any) return []
    // A running sprint shows all its work, done included; sub-tasks follow their parent, as in Jira.
    const notWork = [...epics, ...subtasks]
    const running = both(any, notWork.length > 0 && isNotIn('issuetype', notWork))
    const groups = keys.flatMap((space) => [
      ...sprints.filter((s) => s.space === space).map((sprint) => ({ id: `${space}:${sprint.id}`, space, sprint, jql: both(sprint.state === 'active' ? running : work, isIn('sprint', [sprint.id])) })),
      { id: `${space}:rest`, space, sprint: undefined, jql: both(work, isIn('project', [space]), rest(sprints)) }
    ])
    const loaded = await read.each(groups, async ({ jql, sprint, ...group }): Promise<BacklogGroup & { own: boolean }> => {
      const page = await read.page(inOrder(jql, RANKED), query.text)
      return { ...group, ...(sprint && { sprint }), ...page, total: page.next ? await read.count(jql) : page.tickets.length, own: sprint?.own ?? true }
    })
    // Another board's sprint only when it holds some of the spaces' tickets.
    return loaded.filter((g) => g.tickets.length || g.own).map(({ own: _own, ...g }) => g)
  },

  backlogMore: async (group, query) => (group.next ? read.page({ next: group.next }, query.text) : { tickets: [] }),

  async search(query, spaces, next) {
    if (next) return read.page({ next }, query.text)
    if (query.base === 'all' && isKey(query.text)) return { tickets: await read.byKeys([query.text.trim().toUpperCase()]) }
    const jql = await read.viewJql(query, spaces)
    if (!jql) return { tickets: [] }
    const order = query.base === 'filter' && query.jiraFilter ? await read.filterOrder(query.jiraFilter) : undefined
    return read.page(inOrder(jql, order ?? LATEST), query.text)
  },

  async count(view, spaces) {
    const jql = await read.viewJql(view, spaces)
    return jql ? read.count(jql) : 0
  },

  byKeys: (keys): Promise<Ticket[]> => read.byKeys(keys),
  ticket: (key) =>
    read.ticket(key).catch(async (err) => {
      // To a stranger Jira says a ticket is not there: asked who this is, an expired token says so instead.
      if (err instanceof JiraError && err.kind === 'missing') await client.me(true)
      throw err
    }),

  async moves(key) {
    const { transitions } = await get(`/rest/api/3/issue/${enc(key)}/transitions?expand=transitions.fields`)
    return transitions
      .filter((t: any) => t.isAvailable !== false)
      .map((t: any): Move => ({
        id: t.id,
        name: t.name,
        to: toStatus(t.to),
        fields: Object.entries<any>(t.fields ?? {})
          .filter(([, f]) => f.required && !f.hasDefaultValue)
          .map(([id, f]) => toMoveField(id, f))
      }))
  },

  async move(key, move, values) {
    const filled = move.fields.filter((f) => values[f.key]?.length)
    const comment = filled.find((f) => f.key === 'comment')
    const fields = Object.fromEntries(filled.filter((f) => f !== comment).map((f) => [f.key, given(f, values[f.key])]))
    try {
      await post(`/rest/api/3/issue/${enc(key)}/transitions`, {
        transition: { id: move.id },
        ...(Object.keys(fields).length && { fields }),
        // A comment is no field of the ticket: it is added to it.
        ...(comment && { update: { comment: [{ add: { body: given(comment, values.comment) } }] } })
      })
    } catch (err) {
      throw err instanceof JiraError && err.kind === 'refused' ? await refusal(key, move, err) : err
    }
    await changed(key)
  },

  async assign(key, accountId) {
    await put(`/rest/api/3/issue/${enc(key)}/assignee`, { accountId })
    await changed(key)
  },

  comment: async (key, text) => void (await post(`/rest/api/3/issue/${enc(key)}/comment`, { body: textToAdf(text) })),

  // ---- a ticket's activity ----

  async history(key) {
    const histories: any[] = []
    for (let last = false; !last && histories.length < 5000; ) {
      const page = await get(`/rest/api/3/issue/${enc(key)}/changelog?startAt=${histories.length}&maxResults=100`)
      histories.push(...page.values)
      last = page.isLast !== false || !page.values.length
    }
    return histories.flatMap(toChanges)
  },

  async comments(key, skip) {
    const page = await get(`/rest/api/3/issue/${enc(key)}/comment?orderBy=-created&startAt=${skip}&maxResults=100`)
    return { comments: page.comments.map(toComment), more: skip + page.comments.length < (page.total ?? 0) }
  },

  async threads(ids) {
    const parents: Record<string, string> = {}
    // Jira's own comments have no parent: Renshi notes it on a reply as one of the comment's properties.
    for (let at = 0; at < ids.length; at += 1000) {
      const page = await post('/rest/api/3/comment/list?expand=properties', { ids: ids.slice(at, at + 1000).map(Number) })
      for (const c of page.values ?? []) {
        const value = (c.properties ?? []).find((p: any) => p.key === PARENT)?.value
        // Written as { id } (a JSON object, as Jira asks); a plain id read too.
        const parent = typeof value === 'object' ? value?.id : value
        if (parent) parents[String(c.id)] = String(parent)
      }
    }
    return parents
  },

  async reply(key, body, thread) {
    const added = await post(`/rest/api/3/issue/${enc(key)}/comment`, { body })
    const id = String(added.id)
    // Without it the reply still reads as one in Jira, and shows here as a comment of its own.
    await put(`/rest/api/3/comment/${enc(id)}/properties/${PARENT}`, { id: thread }).catch(() => undefined)
    return id
  },

  editComment: async (key, id, body) => void (await put(`/rest/api/3/issue/${enc(key)}/comment/${enc(id)}`, { body })),
  deleteComment: async (key, id) => void (await del(`/rest/api/3/issue/${enc(key)}/comment/${enc(id)}`)),

  people: async (key, text) => (await get(`/rest/api/3/user/assignable/search?issueKey=${enc(key)}&query=${enc(text.trim())}&maxResults=50`)).flatMap((p: any) => toPerson(p) ?? []),

  jiraFilters: async () => (await get('/rest/api/3/filter/favourite')).map((f: any) => ({ id: String(f.id), name: f.name })),

  // ---- sprints and rank ----

  planning: (space) => read.planning(space),

  async toSprint(key, space, sprint, rank) {
    const next = rank && (await rankedBy(key, space, sprint, rank))
    if (sprint === null) {
      await post('/rest/agile/1.0/backlog/issue', { issues: [key] })
      if (next) await rankAt(key, next)
    } else await post(`/rest/agile/1.0/sprint/${sprint}/issue`, { issues: [key], ...next })
    await changed(key)
  },

  async rank(key, space, sprint, rank) {
    const next = await rankedBy(key, space, sprint, rank)
    if (next) await rankAt(key, next)
    await changed(key)
  }
}

// ---- sprints and rank ----

/** The backlog's rest: in none of the spaces' running or coming sprints. */
const rest = (sprints: Sprint[]) => sprints.length > 0 && `(sprint is EMPTY OR ${isNotIn('sprint', sprints.map((s) => s.id))})`

type Neighbour = { rankBeforeIssue: string } | { rankAfterIssue: string }

/** Who the ticket goes next to; for the top or the bottom, the first or the last of its sprint or backlog. */
async function rankedBy(key: string, space: string, sprint: number | null, rank: Rank): Promise<Neighbour | undefined> {
  if (typeof rank !== 'string') return 'before' in rank ? { rankBeforeIssue: rank.before } : { rankAfterIssue: rank.after }
  const { sprints } = await read.plan([space])
  const section = sprint !== null ? isIn('sprint', [sprint]) : await read.viewJql({ base: 'backlog', text: '', filters: { space: [space] } }, [space]).then((work) => work && both(work, rest(sprints)))
  if (!section) return undefined
  const [end] = (await read.issues({ jql: inOrder(both(section, isNotIn('issuekey', [key])), rank === 'top' ? RANKED : 'Rank DESC') }, { fields: ['summary'], max: 1 })).issues
  if (!end) return undefined
  return rank === 'top' ? { rankBeforeIssue: end.key } : { rankAfterIssue: end.key }
}

async function rankAt(key: string, next: Neighbour) {
  const answer = await put('/rest/agile/1.0/issue/rank', { issues: [key], ...next })
  // Some tickets may be refused while the call succeeds.
  const refused = (answer?.entries ?? []).find((e: any) => e.status >= 400)
  if (refused) throw new JiraError('refused', 'Jira refused', refused.errors ?? [])
}
