import { adfLines, BRIEF_NAMES, matchingLine, sectionOf, textToAdf, type BriefKind } from './adf'
import { enc, type Client } from './client'
import { both, either, EVERYTHING, filtered, isIn, isKey, isNotIn, orderOf, says, wordsOf } from './jql'
import { JiraError, type Activity, type Adf, type Column, type FieldValue, type Page, type Person, type Planning, type Query, type Sprint, type Status, type Ticket, type TicketDetail, type TicketType } from './types'

/** Reading Jira: its tickets, boards and sprints as the app knows them. For the pages (data.ts) and server.ts. */

const MINUTE = 60_000
/** What a page of a search holds, and how many tickets a board shows at most. */
const PAGE = 50
export const BOARD_LIMIT = 1000

interface Field {
  id: string
  name: string
  schema?: { type?: string; custom?: string }
}
/** The company's own fields the app needs, whatever they are called there. */
interface Fields {
  all: Field[]
  sprint?: string
  points: string[]
}
/** A sprint, and whether its board belongs to one of the spaces on screen: a guest only counts with tickets of theirs. */
export type ListedSprint = Sprint & { own: boolean }
interface Board {
  id: number
  type: string
  /** The space it belongs to; none when it is someone's own. */
  space?: string
}
/** How the spaces on screen work. */
export interface Plan {
  /** Active ones first, then those to come. */
  sprints: ListedSprint[]
  /** Spaces without sprints, with their boards. */
  kanban: { space: string; boards: number[] }[]
}
export interface SearchOptions {
  fields?: string[]
  max?: number
  expand?: string
}

type Issue = { id: string; key: string; fields: Record<string, any>; changelog?: { histories?: any[] } }

const TONES: Record<string, Status['tone']> = { new: 'todo', indeterminate: 'doing', done: 'done' }
export const toStatus = (s: any): Status => ({ id: String(s?.id ?? ''), name: s?.name ?? '', tone: TONES[s?.statusCategory?.key] ?? 'todo' })
export const toPerson = (p: any): Person | null => (p?.accountId ? { id: p.accountId, name: p.displayName ?? 'Someone' } : null)
const toDate = (text: string) => new Date(text).toISOString()

export function toType(t: any): TicketType {
  const name: string = t?.name ?? ''
  const is = (words: RegExp) => words.test(name)
  if (t?.subtask) return { name, kind: 'subtask' }
  if (t?.hierarchyLevel > 0 || is(/^epic$/i)) return { name, kind: 'epic' }
  if (is(/bug|defect|incident|fehler|anomal/i)) return { name, kind: 'bug' }
  if (is(/story|histoire|récit/i)) return { name, kind: 'story' }
  return { name, kind: is(/task|tâche|aufgabe/i) ? 'task' : 'other' }
}

/** Keeps an answer for a while; a failed one is asked again. */
function kept<A extends string | number | void, T>(ms: number, load: (about: A) => Promise<T>) {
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

/** A few at a time: a space may have dozens of boards. */
async function each<T, R>(list: T[], work: (one: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  let next = 0
  await Promise.all(Array.from({ length: Math.min(6, list.length) }, async () => {
    while (next < list.length) {
      const n = next++
      out[n] = await work(list[n])
    }
  }))
  return out
}

export type Tickets = ReturnType<typeof jiraTickets>

export function jiraTickets({ get, post, me }: Client) {
  // ---- what the company calls things ----

  const fields = kept(60 * MINUTE, async (_: void): Promise<Fields> => {
    const all: Field[] = await get('/rest/api/3/field')
    const custom = (end: string) => all.filter((f) => f.schema?.custom?.endsWith(end))
    const points = [...custom(':jsw-story-points'), ...all.filter((f) => f.schema?.type === 'number' && /^story points?( estimate)?$/i.test(f.name))]
    return { all, sprint: custom(':gh-sprint')[0]?.id, points: [...new Set(points.map((f) => f.id))] }
  })

  /** Names of the types that are no work of their own on a board: epics, and sub-tasks in a backlog. */
  const types = kept(60 * MINUTE, async (_: void) => {
    const all: any[] = await get('/rest/api/3/issuetype')
    const names = (some: (t: any) => boolean) => [...new Set(all.filter(some).map((t) => t.name as string))]
    return { epics: names((t) => t.hierarchyLevel > 0), subtasks: names((t) => t.subtask) }
  })

  const site = kept(60 * MINUTE, async (_: void): Promise<string> => new URL((await get('/rest/api/3/serverInfo')).baseUrl).origin)

  // ---- boards and sprints ----

  async function pages<T>(path: string, limit: number): Promise<T[]> {
    const out: T[] = []
    for (;;) {
      const page = await get(`${path}${path.includes('?') ? '&' : '?'}startAt=${out.length}&maxResults=50`)
      out.push(...page.values)
      if (page.isLast !== false || !page.values.length || out.length >= limit) return out
    }
  }

  const boards = kept(10 * MINUTE, async (space: string): Promise<Board[]> =>
    (await pages<any>(`/rest/agile/1.0/board?projectKeyOrId=${enc(space)}`, 100)).map((b) => ({ id: b.id, type: b.type, space: b.location?.projectKey }))
  )

  /** A board's sprints; none at all when it works without. */
  async function sprintsOn({ id, type }: Board): Promise<any[] | undefined> {
    if (type === 'kanban') return undefined
    const path = `/rest/agile/1.0/board/${id}/sprint`
    try {
      const sprints = await pages(`${path}?state=active,future`, 100)
      // A space its own team manages has one kind of board for both: it works without sprints when it never had one.
      if (type === 'simple' && !sprints.length && !(await get(`${path}?maxResults=1`)).values.length) return undefined
      return sprints
    } catch (err) {
      if (err instanceof JiraError && (err.kind === 'refused' || err.kind === 'missing')) return undefined
      throw err
    }
  }

  const toSprint = (s: any, board: Board, space: string, own: boolean): ListedSprint => ({
    id: s.id,
    name: s.name,
    state: s.state,
    ...(s.startDate && { start: toDate(s.startDate) }),
    ...((s.completeDate ?? s.endDate) && { end: toDate(s.completeDate ?? s.endDate) }),
    space,
    boardId: board.id,
    own
  })

  const planned = kept(2 * MINUTE, async (keys: string): Promise<Plan> => {
    const spaces = keys.split(',').filter(Boolean)
    const found = new Map<number, ListedSprint & { home: boolean }>()
    const kanban: Plan['kanban'] = []
    await each(spaces, async (space) => {
      const all = await boards(space)
      const sprints = await each(all, sprintsOn)
      if (sprints.every((s) => !s)) kanban.push({ space, boards: all.map((b) => b.id) })
      for (const [n, list] of sprints.entries()) {
        const board = all[n]
        const own = !board.space || spaces.includes(board.space)
        for (const s of list ?? []) {
          // On several boards: the one it was made on says whose it is.
          const home = s.originBoardId === board.id
          if (!found.has(s.id) || (home && !found.get(s.id)!.home)) found.set(s.id, { ...toSprint(s, board, own && board.space ? board.space : space, own), home })
        }
      }
    })
    const place = (s: ListedSprint) => spaces.indexOf(s.space)
    const sprints = [...found.values()].map(({ home: _home, ...s }) => s)
    const bySpace = (state: Sprint['state']) => sprints.filter((s) => s.state === state).sort((a, b) => place(a) - place(b))
    return { sprints: [...bySpace('active'), ...bySpace('future')], kanban: kanban.sort((a, b) => spaces.indexOf(a.space) - spaces.indexOf(b.space)) }
  })
  const plan = (spaces: string[], again?: boolean) => planned(spaces.join(','), again)

  /** The last sprints that ended on the spaces' boards, the latest first. */
  async function endedSprints(spaces: string[]): Promise<Sprint[]> {
    const all = (await each(spaces, async (space) => (await boards(space)).filter((b) => b.type !== 'kanban' && (!b.space || b.space === space)).map((b) => ({ ...b, space })))).flat()
    const ended = await each(all, async (b) => {
      const path = `/rest/agile/1.0/board/${b.id}/sprint?state=closed`
      try {
        // The oldest come first.
        const { total = 0 } = await get(`${path}&maxResults=1`)
        const last = total ? await get(`${path}&startAt=${Math.max(0, total - 5)}&maxResults=5`) : { values: [] }
        return last.values.map((s: any) => toSprint(s, b, b.space, true)) as Sprint[]
      } catch (err) {
        if (err instanceof JiraError && err.kind === 'refused') return []
        throw err
      }
    })
    const byId = new Map(ended.flat().map((s) => [s.id, s]))
    return [...byId.values()].sort((a, b) => (b.end ?? '').localeCompare(a.end ?? ''))
  }

  const configuration = kept(10 * MINUTE, (board: number) => get(`/rest/agile/1.0/board/${board}/configuration`))

  const boardColumns = kept(10 * MINUTE, async (board: number): Promise<Column[]> => {
    const { columnConfig } = await configuration(board)
    // Jira counts the last column that holds a status as done.
    const columns = columnConfig.columns.filter((c: any) => c.statuses.length)
    return columns.map((c: any, n: number) => ({ name: c.name, statusIds: c.statuses.map((s: any) => String(s.id)), done: n === columns.length - 1 }))
  })

  /** The boards' columns, those of the same name as one, each board's order kept. */
  async function columns(of: number[]): Promise<Column[]> {
    const merged: Column[] = []
    for (const list of await each([...new Set(of)], (b) => boardColumns(b))) {
      let after = -1
      for (const column of list) {
        // A status shows once, wherever another board puts it.
        const statusIds = column.statusIds.filter((id) => !merged.some((m) => m.statusIds.includes(id)))
        const same = merged.findIndex((m) => m.name.toLowerCase() === column.name.toLowerCase())
        if (same >= 0) merged[same] = { ...merged[same], statusIds: [...merged[same].statusIds, ...statusIds], done: merged[same].done || column.done }
        else if (statusIds.length) merged.splice(after + 1, 0, { ...column, statusIds })
        else continue
        after = same >= 0 ? same : after + 1
      }
    }
    return merged
  }

  // ---- planning: who may move tickets between sprints, and whether they can go between two others ----

  const mayPlan = kept(10 * MINUTE, async (space: string): Promise<boolean> => {
    const { permissions } = await get(`/rest/api/3/mypermissions?projectKey=${enc(space)}&permissions=SCHEDULE_ISSUES`)
    return permissions?.SCHEDULE_ISSUES?.havePermission === true
  })

  /** Jira only puts a ticket between two others on a board ordered by rank. */
  const rankedBoard = kept(10 * MINUTE, async (board: number): Promise<boolean> => {
    const { filter } = await configuration(board)
    const jql = filter?.id && (await get(`/rest/api/3/filter/${enc(String(filter.id))}`).catch(() => null))?.jql
    // When the filter cannot be read, Jira says so at the drop.
    return typeof jql !== 'string' || /^"?rank"?(\s|$)/i.test(orderOf(jql) ?? '')
  })

  /** The space's own running and coming sprints, and what the user may do with them. */
  async function planning(space: string): Promise<Planning> {
    const [{ sprints: all }, canPlan] = await Promise.all([plan([space]), mayPlan(space)])
    const sprints = all.filter((s) => s.own && s.space === space).map(({ own: _own, ...s }) => s)
    const ids = sprints.length ? sprints.map((s) => s.boardId) : (await boards(space)).map((b) => b.id)
    const ranked = (await each([...new Set(ids)], (b) => rankedBoard(b))).every(Boolean)
    return { sprints, canPlan, ranked }
  }

  // ---- searching ----

  /** Tickets just changed here: Jira's search takes a while to know, unless it is told to look at them. */
  const changed = new Map<string, number>()
  const note = (id: string) => changed.set(id, Date.now())
  const recent = () => [...changed].filter(([, at]) => Date.now() - at < 5 * MINUTE).slice(-50).map(([id]) => Number(id))

  async function ticketFields(): Promise<string[]> {
    const f = await fields()
    return ['summary', 'status', 'issuetype', 'assignee', 'reporter', 'parent', 'project', 'created', 'updated', ...(f.sprint ? [f.sprint] : []), ...f.points]
  }

  /** One page of issues. `next`: everything the following page needs, its question included. */
  async function issues(question: { jql: string; token?: string; changed?: number[] }, { fields: wanted, max = PAGE, expand }: SearchOptions = {}): Promise<{ issues: Issue[]; next?: string }> {
    const reconcileIssues = question.changed ?? recent()
    const page = await post('/rest/api/3/search/jql', {
      jql: question.jql,
      fields: wanted ?? (await ticketFields()),
      maxResults: max,
      ...(expand && { expand }),
      ...(question.token && { nextPageToken: question.token }),
      ...(reconcileIssues.length && { reconcileIssues })
    })
    return { issues: page.issues ?? [], ...(page.nextPageToken && { next: JSON.stringify({ jql: question.jql, token: page.nextPageToken, changed: reconcileIssues }) }) }
  }

  /** Every issue a query finds, up to `limit`. */
  async function allIssues(jql: string, limit: number, options: SearchOptions = {}): Promise<Issue[]> {
    const out: Issue[] = []
    for (let next: string | undefined = JSON.stringify({ jql }); next && out.length < limit; ) {
      const page = await issues(JSON.parse(next), { max: 100, ...options })
      out.push(...page.issues)
      next = page.next
    }
    return out
  }

  const toTicket = (issue: Issue, f: Fields): Ticket => {
    const v = issue.fields
    const points = f.points.map((id) => v[id]).find((p) => typeof p === 'number')
    return {
      id: issue.id,
      key: issue.key,
      space: v.project?.key ?? issue.key.replace(/-\d+$/, ''),
      title: v.summary ?? '',
      type: toType(v.issuetype),
      status: toStatus(v.status),
      assignee: toPerson(v.assignee),
      reporter: toPerson(v.reporter),
      ...(v.parent && { parent: { key: v.parent.key, title: v.parent.fields?.summary ?? '' } }),
      sprintIds: ((f.sprint && v[f.sprint]) || []).map((s: any) => s.id),
      ...(points !== undefined && { points }),
      created: toDate(v.created),
      updated: toDate(v.updated)
    }
  }

  /** A page of tickets; with `text`, each with the line that matched when its title does not say it. */
  async function page(question: string | { next: string }, text = ''): Promise<Page> {
    const f = await fields()
    const words = wordsOf(text)
    const wanted = words.length ? [...(await ticketFields()), 'description', 'comment'] : undefined
    const found = await issues(typeof question === 'string' ? { jql: question } : JSON.parse(question.next), { fields: wanted })
    return { tickets: found.issues.map((i) => ({ ...toTicket(i, f), ...(words.length && matchOf(i, words)) })), ...(found.next && { next: found.next }) }
  }

  function matchOf(issue: Issue, words: string[]): { match?: string } {
    const title = String(issue.fields.summary ?? '').toLowerCase()
    if (words.every((w) => title.includes(w))) return {}
    const comments: any[] = issue.fields.comment?.comments ?? []
    const lines = [...adfLines(issue.fields.description), ...comments.flatMap((c) => adfLines(c.body).map((l) => `${c.author?.displayName ?? 'Someone'}: ${l}`))]
    const match = matchingLine(lines, words)
    return match ? { match } : {}
  }

  async function byKeys(keys: string[]): Promise<Ticket[]> {
    if (!keys.length) return []
    const [f, wanted] = await Promise.all([fields(), ticketFields()])
    const found: Issue[] = (await post('/rest/api/3/issue/bulkfetch', { issueIdsOrKeys: keys.slice(0, 100), fields: wanted })).issues ?? []
    const place = (i: Issue) => keys.findIndex((k) => k === i.key || k === i.id)
    return found.sort((a, b) => place(a) - place(b)).map((i) => toTicket(i, f))
  }

  // ---- what a view holds ----

  const spacesOf = (query: Query, spaces: string[]) => (query.filters.space?.length ? query.filters.space : spaces)

  /** The active sprints on screen: the filter's, as long as one of them is running. */
  function sprintsShown(query: Query, all: Plan): { sprints: ListedSprint[]; picked: boolean } {
    const active = all.sprints.filter((s) => s.state === 'active')
    const picked = active.filter((s) => query.filters.sprint?.includes(String(s.id)))
    return picked.length ? { sprints: picked, picked: true } : { sprints: active, picked: false }
  }

  const OPEN = 'statusCategory != Done'

  /** The text of a search: a full key must be there before Jira accepts it in a query. */
  async function textClause(text: string): Promise<string | undefined> {
    if (!isKey(text)) return says(text)
    const [ticket] = await byKeys([text.trim().toUpperCase()])
    return ticket && isIn('issuekey', [ticket.key])
  }

  /** The work of a tab based on the sprint or the backlog, filters aside. Nothing when there is none. */
  async function scope(query: Query, spaces: string[]): Promise<string | undefined> {
    const keys = spacesOf(query, spaces)
    if (!keys.length) return undefined
    const [all, { epics, subtasks }] = await Promise.all([plan(keys), types()])
    const projects = isIn('project', keys)
    const kanban = all.kanban.map((k) => k.space)
    if (query.base === 'sprint') {
      const { sprints, picked } = sprintsShown(query, all)
      const work = either(
        sprints.length > 0 && isIn('sprint', sprints.map((s) => s.id)),
        !picked && kanban.length > 0 && `(${both(isIn('project', kanban), OPEN, epics.length > 0 && isNotIn('issuetype', epics))})`
      )
      return work && both(projects, work)
    }
    const active = all.sprints.filter((s) => s.state === 'active').map((s) => s.id)
    const notWork = [...epics, ...subtasks]
    return both(projects, OPEN, active.length > 0 && outside(active), notStarted(kanban), notWork.length > 0 && isNotIn('issuetype', notWork))
  }
  const outside = (sprints: number[]) => `(sprint is EMPTY OR ${isNotIn('sprint', sprints)})`
  /** Without sprints, what comes next is what nobody started. */
  const notStarted = (kanban: string[]) => kanban.length > 0 && `(${isNotIn('project', kanban)} OR statusCategory = "To Do")`

  /** A whole view as a query. Nothing when it cannot hold a ticket. */
  async function viewJql(query: Query, spaces: string[]): Promise<string | undefined> {
    const text = await textClause(query.text)
    if (text === undefined) return undefined
    if (query.base === 'sprint' || query.base === 'backlog') {
      const work = await scope(query, spaces)
      return work && both(work, filtered(query.filters, ['space', 'sprint']), text)
    }
    // A filter saved in Jira runs as Jira runs it, wherever it looks.
    const where = query.base === 'filter' ? isIn('filter', [Number(query.jiraFilter)]) : spacesOf(query, spaces).length > 0 && isIn('project', spacesOf(query, spaces))
    return both(where, filtered(query.filters, query.base === 'filter' ? [] : ['space']), text) || EVERYTHING
  }

  const filterOrder = kept(10 * MINUTE, async (id: string) => orderOf((await get(`/rest/api/3/filter/${enc(id)}`)).jql ?? ''))

  const count = async (jql: string): Promise<number | undefined> => (await post('/rest/api/3/search/approximate-count', { jql })).count

  // ---- one ticket ----

  async function ticket(key: string): Promise<TicketDetail> {
    const path = `/rest/api/3/issue/${enc(key)}`
    const [f, origin, [issue, comments]] = await Promise.all([
      fields(),
      site(),
      Promise.all([get(`${path}?expand=names,schema,changelog,editmeta`), get(`${path}/comment?orderBy=-created&maxResults=100`)]).catch((err) => {
        throw err instanceof JiraError && err.kind === 'missing' ? new JiraError('missing', `No ${key}`, err.said) : err
      })
    ])
    return toDetail(issue, comments, f, origin)
  }

  function toDetail(issue: any, comments: { comments: any[]; total?: number }, f: Fields, origin: string): TicketDetail {
    const v = issue.fields
    const ticket = toTicket(issue, f)
    const { brief, briefField, description } = briefOf(v, issue.names ?? {}, ticket.type.kind)
    const own = (id: string) => !SHOWN.has(id) && !f.points.includes(id) && id !== briefField && !HIDDEN.test(issue.schema?.[id]?.custom ?? '')
    const name = (id: string): string => issue.names?.[id] ?? f.all.find((x) => x.id === id)?.name ?? id
    const values = Object.keys(v).filter(own).flatMap((id): FieldValue[] => {
      const type = issue.schema?.[id]?.type
      const value = id === f.sprint ? sprintName(v[id]) : asText(v[id], type)
      if (!value) return []
      const person = type === 'user' ? toPerson(v[id]) : null
      return [{
        id,
        name: name(id),
        value,
        standard: !id.startsWith('customfield_') || id === f.sprint,
        ...(person && { person }),
        ...(id === 'components' && { chips: v[id].map((c: any) => String(c.name)) })
      }]
    })
    const histories = issue.changelog?.histories ?? []
    // Those on the ticket's screen: Jira returns every field of the company.
    const empty = Object.keys(issue.editmeta?.fields ?? {}).filter((id) => own(id) && isEmpty(v[id]))
    const at = (id: string) => `${origin}/rest/api/3/attachment/${id}`
    return {
      ...ticket,
      url: `${origin}/browse/${issue.key}`,
      description,
      ...(brief && { brief }),
      ...(v.priority && { priority: v.priority.name }),
      labels: v.labels ?? [],
      fields: values,
      empty: empty.map(name),
      attachments: (v.attachment ?? []).map((a: any) => ({
        id: String(a.id),
        name: a.filename,
        mime: a.mimeType ?? '',
        size: a.size ?? 0,
        url: at(`content/${enc(a.id)}`),
        ...(a.thumbnail && { thumbnail: at(`thumbnail/${enc(a.id)}`) })
      })),
      subtasks: (v.subtasks ?? []).map(toRef),
      links: (v.issuelinks ?? []).flatMap((l: any) => {
        const other = l.outwardIssue ?? l.inwardIssue
        return other ? [{ label: l.outwardIssue ? l.type.outward : l.type.inward, ...toRef(other) }] : []
      }),
      activity: [...comments.comments.map(toComment), ...histories.flatMap(toChanges)].sort((a, b) => a.at.localeCompare(b.at)),
      older: { comments: (comments.total ?? 0) > comments.comments.length, changes: (issue.changelog?.total ?? 0) > histories.length }
    }
  }

  return { fields, types, site, plan, planning, sprintsShown, endedSprints, columns, each, issues, allIssues, page, byKeys, toTicket, note, count, viewJql, spacesOf, filterOrder, ticket, me }
}

const toRef = (i: any) => ({ key: i.key as string, title: i.fields?.summary ?? '', status: toStatus(i.fields?.status) })

// ---- a ticket's fields ----

/** Shown on their own, or of no use to a reader. */
const SHOWN = new Set(
  `summary status issuetype assignee reporter parent project created updated description comment attachment subtasks issuelinks priority labels
   worklog timetracking progress aggregateprogress votes watches workratio lastViewed statuscategorychangedate statusCategory thumbnail issuerestriction
   creator timespent timeestimate timeoriginalestimate aggregatetimespent aggregatetimeestimate aggregatetimeoriginalestimate issuekey`.split(/\s+/)
)
/** Custom fields Jira keeps for itself: ranks, colours of epics, what the code's tools report. */
const HIDDEN = /lexo-rank|gh-epic-|devsummary|jira-development/

const isEmpty = (value: any) => value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)

const day = (text: string) => new Date(/^\d{4}-\d\d-\d\d$/.test(text) ? `${text}T00:00` : text).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

/** Any field's value in words. Nothing for one that has no words. */
function asText(value: any, type?: string): string | undefined {
  if (isEmpty(value)) return undefined
  if (type === 'date' || type === 'datetime') return day(String(value))
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  if (Array.isArray(value)) return value.map((v) => asText(v)).filter(Boolean).join(', ') || undefined
  if (value.type === 'doc') return adfLines(value).join(' ') || undefined
  const name = value.displayName ?? value.name ?? value.value ?? value.title
  const child = value.child?.value
  return typeof name === 'string' ? (child ? `${name} / ${child}` : name) : undefined
}

/** The sprint it is in, or the last one it was in. */
const sprintName = (sprints: any): string | undefined => (Array.isArray(sprints) ? (sprints.find((s) => s.state !== 'closed') ?? sprints.at(-1))?.name : undefined)

/** What to check first: the company's own field for it, else its section of the description, which then shows once. */
function briefOf(v: Record<string, any>, names: Record<string, string>, kind: TicketType['kind']): { brief?: TicketDetail['brief']; briefField?: string; description: Adf | null } {
  const order: BriefKind[] = kind === 'bug' ? ['steps', 'criteria'] : ['criteria', 'steps']
  const description: Adf | null = v.description ?? null
  for (const what of order) {
    const id = Object.keys(names).find((n) => n.startsWith('customfield_') && BRIEF_NAMES[what].test(names[n].trim()) && (typeof v[n] === 'string' ? v[n].trim() : v[n]?.type === 'doc' && adfLines(v[n]).length))
    if (id) return { brief: { kind: what, from: `from the field “${names[id]}”`, body: typeof v[id] === 'string' ? textToAdf(v[id]) : v[id] }, briefField: id, description }
    const section = sectionOf(description, what)
    if (section) return { brief: { kind: what, from: 'found in the description', body: section.body }, description: section.rest }
  }
  return { description }
}

export const toComment = (c: any): Activity => ({ kind: 'comment', id: String(c.id), who: toPerson(c.author), at: toDate(c.created), body: c.body })

/** Changes nobody reads: the rank moves at every drag in a backlog, time tracking is not shown. */
const UNTOLD = /^(rank|worklogid|timeestimate|timeoriginalestimate|timespent)$/i

/** One entry of a ticket's history: one change per field. */
export const toChanges = (h: any): Activity[] =>
  (h.items ?? [])
    .filter((i: any) => !UNTOLD.test(i.field ?? ''))
    .map((i: any, n: number) => ({ kind: 'change', id: `${h.id}-${n}`, who: toPerson(h.author), at: toDate(h.created), field: i.field, from: i.fromString || undefined, to: changedTo(i) }))

/** Jira names it like the function every object has. */
export const changedTo = (item: any): string | undefined => (typeof item.toString === 'string' && item.toString ? item.toString : undefined)
