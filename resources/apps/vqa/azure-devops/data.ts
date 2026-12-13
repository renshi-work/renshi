import { fetch, fetchDataUrl } from '@renshi/app'
import { adoClient, enc, FILE, SIGNED_IN, type Op } from './client'
import { sprintLeft } from './listing'
import { both, isIn, isNotIn, itemId, says, select, wordsOf } from './wiql'
import { FIRST, MOST, pathOf, workItems } from './work-items'
import { AdoError, toneOf, type AdoData, type Category, type Choice, type ItemType, type ChoiceAsk, type Facet, type Found, type Person, type Query, type Scope, type Sprint, type Tone, type WorkItem } from './types'

/** Everything the pages ask Azure DevOps. */

const client = adoClient(fetch)
const { get } = client
const read = workItems(client)

/** A picture attached to a work item or put in its text, as something an <img> can show. Only Azure DevOps' own: it is fetched signed in. */
export async function picture(url: string): Promise<string> {
  const at = URL.parse(url)
  if (!at || !FILE.test(at.origin + at.pathname)) throw new AdoError('other', 'Not a file of Azure DevOps')
  return fetchDataUrl(at.href, { headers: SIGNED_IN })
}

const ORDER: Category[] = ['Proposed', 'InProgress', 'Resolved', 'Completed', 'Removed']
/** Most a sprint or a saved query loads at once. */
const WHOLE = 500
/** How many people or tags a list shows until Load all: thousands take long to arrive and to draw. */
const SOME = 50
/** Azure DevOps' search of people wants this many letters. */
const SEARCHED = 2

/** An HTML comment from what was typed: the people picked with @ as Azure DevOps' mentions. */
function commentHtml(text: string, mentioned: Person[]): string {
  const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  let html = escape(text.trim())
  for (const p of mentioned) {
    const name = escape(`@${p.name}`)
    html = html.split(name).join(`<a href="#" data-vss-mention="version:2.0,${escape(p.id)}">${name}</a>`)
  }
  return `<div>${html.replace(/\r?\n/g, '<br>')}</div>`
}

/**
 * Whether a loaded work item passes a list's filters and words: for saved queries, whose question is Azure DevOps'.
 * `family`: the ids under the parents picked.
 */
function passes(item: WorkItem, q: Query, me: Person, family: Set<number>): boolean {
  const f = q.filters
  const person = (values: string[] | undefined, p: Person | null) =>
    !values?.length || values.some((v) => (v === 'me' ? p?.id === me.id || p?.unique === me.unique : v === 'none' ? !p : p?.unique === v))
  const words = wordsOf(q.text)
  return (
    (!f.project?.length || f.project.includes(item.project)) &&
    (!f.type?.length || f.type.includes(item.type.name)) &&
    (!f.state?.length || f.state.includes(item.state.name)) &&
    (!f.parent?.length || family.has(item.id)) &&
    person(f.assignee, item.assignee) &&
    person(f.creator, item.createdBy) &&
    (!f.area?.length || f.area.some((a) => item.area === a || item.area.startsWith(`${a}\\`))) &&
    (!f.iteration?.length || f.iteration.some((i) => item.iteration === i || item.iteration.startsWith(`${i}\\`))) &&
    (!f.tag?.length || f.tag.some((t) => item.tags.includes(t))) &&
    (item.id === itemId(q.text) || words.every((w) => item.title.toLowerCase().includes(w)))
  )
}

/** A classification tree's paths (areas), as `System.AreaPath` says them. */
const paths = (node: any): string[] =>
  node ? [pathOf(node.path ?? node.name), ...[...(node.children ?? [])].sort((a: any, b: any) => String(a.name).localeCompare(String(b.name))).flatMap(paths)] : []

/**
 * Whether every word of `text` starts a word of `said` (a name, an address), in any order and case: "vin" and
 * "vinamra agarwal" fit "AGARWAL Vinamra", "vin" does not fit "Kevin".
 */
export const fits = (text: string, ...said: string[]) => {
  const words = said.join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u)
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .every((typed) => !typed || words.some((w) => w.startsWith(typed)))
}

/** Every person a list met: a search looks among them too, so it finds at least what the lists showed before. */
const met = new Map<string, Person>()

/** People each once, by unique name, the first met kept: those with their id in the organization come first. */
const once = (people: Person[]) => {
  const byUnique = new Map<string, Person>()
  for (const p of people) if (p.unique && !byUnique.has(p.unique.toLowerCase())) byUnique.set(p.unique.toLowerCase(), p)
  return [...byUnique.values()]
}

/**
 * People. Nothing typed: the first members of `teams`. Words: the organization's people with every word somewhere in
 * their name or address, Azure DevOps' own search (the start of a name), and the people met so far. `all`: every member
 * of the projects' teams (up to 20 teams each) and of the organization.
 */
async function searchPeople(teams: Scope[], projects: string[], ask: ChoiceAsk): Promise<Found<Person>> {
  const typed = ask.text?.trim() ?? ''
  const text = typed.toLowerCase()
  // Without Graph (Read), the organization's people are left out: Azure DevOps' own search still runs.
  const org = text || ask.all ? read.orgPeople().catch((e: unknown) => e as Error) : undefined
  let listed: Person[]
  if (ask.all) listed = (await read.each(projects, (p) => read.people(p).catch(() => []))).flat()
  else if (text) {
    const searched = typed.length >= SEARCHED ? await read.findPeople(typed).catch((e: unknown) => e as Error) : []
    const everyone = await org
    // Fails only when neither could answer.
    if (searched instanceof Error && (everyone instanceof Error || !everyone)) throw searched
    listed = searched instanceof Error ? [] : searched
  } else {
    // A project without a team picked: its default team.
    const missing = projects.filter((p) => !teams.some((s) => s.project === p))
    const defaults = await read.each(missing, async (project) => ({ project, team: await read.memo(`default-team:${project}`, 30, () => ado.defaultTeam(project)).catch(() => `${project} Team`) }))
    listed = (await read.teamPeople([...teams.filter((s) => projects.includes(s.project)), ...defaults], SOME)).slice(0, SOME)
  }
  for (const p of listed) met.set(p.unique, p)
  const everyone = await org
  const more = Array.isArray(everyone) ? everyone : []
  const people = text ? once([...listed, ...[...met.values(), ...more].filter((p) => fits(text, p.name, p.unique))]) : once([...listed, ...more])
  return { items: people.sort((a, b) => a.name.localeCompare(b.name)), complete: !!ask.all }
}

/** Assigned to, Created by: the people, with Me first and (Assigned to) No one last. */
async function peopleChoices(facet: Facet, query: Query, scope: Scope[], ask: ChoiceAsk): Promise<Found<Choice>> {
  const me = await client.me()
  const text = ask.text?.trim().toLowerCase() ?? ''
  const found = await searchPeople(read.scopeOf(query, scope), read.projectsOf(query, scope), ask)
  return {
    items: [
      ...(fits(text, 'Me', me.name, me.unique) ? [{ value: 'me', label: 'Me' }] : []),
      ...found.items.filter((p) => p.unique !== me.unique).map((p) => ({ value: p.unique, label: p.name, person: p })),
      ...(facet === 'assignee' && fits(text, 'No one', 'Unassigned') ? [{ value: 'none', label: 'No one' }] : [])
    ],
    complete: found.complete
  }
}

/** Tags. Azure DevOps has no search of them: they come in one answer per project, kept a while, and are searched here. */
async function searchTags(projects: string[], ask: ChoiceAsk): Promise<Found<string>> {
  const tags = await read.each(projects, (p) =>
    read.memo(`tags:${p}`, 5, async () => ((await get(`/${enc(p)}/_apis/wit/tags`, { version: '7.1-preview.1' }).catch(() => null))?.value ?? []) as any[])
  )
  const text = ask.text?.trim().toLowerCase() ?? ''
  const found = [...new Set(tags.flat().map((t) => String(t.name)))].filter((name) => name.toLowerCase().includes(text)).sort((a, b) => a.localeCompare(b))
  return { items: ask.all ? found : found.slice(0, SOME), complete: !!ask.all || found.length <= SOME, total: found.length }
}

/** Parents listed first: what holds the most. */
const LEVELS: ItemType['kind'][] = ['epic', 'feature', 'story', 'issue']

/**
 * Parents. Nothing typed: the epics and features nobody finished, latest change first. Words: those, and stories, in
 * any state but removed. An id: that work item first, whatever its type, project or state, then those whose words
 * start with it.
 */
async function parentChoices(projects: string[], ask: ChoiceAsk): Promise<Found<Choice>> {
  const typed = ask.text?.trim() ?? ''
  const id = itemId(typed)
  const kinds = LEVELS.slice(0, typed ? 4 : 2)
  const types = (await read.each(projects, read.types)).flat().filter((t) => !t.disabled && kinds.includes(t.kind))
  const hidden = types.length ? await read.doneStates(projects, !!typed) : []
  const where = both(isIn('System.TeamProject', projects), isIn('System.WorkItemType', [...new Set(types.map((t) => t.name))]), hidden.length > 0 && isNotIn('System.State', hidden), says(typed))
  const matched = types.length ? await read.wiql(select(where), ask.all ? MOST : SOME + 1) : []
  const found = id ? [id, ...matched.filter((n) => n !== id)] : matched
  const rank = (i: WorkItem) => (i.id === id ? -1 : LEVELS.indexOf(i.type.kind))
  const items = (await read.load(found.slice(0, ask.all ? MOST : SOME))).sort((a, b) => rank(a) - rank(b))
  const many = projects.length > 1
  return {
    items: items.map((i) => ({ value: String(i.id), label: i.title || `#${i.id}`, hint: many ? `${i.project} ${i.id}` : String(i.id), type: i.type })),
    complete: !!ask.all || found.length <= SOME
  }
}

export const ado: AdoData = {
  me: () => client.me(),

  async projects() {
    const all: any[] = (await get('/_apis/projects?$top=1000&stateFilter=wellFormed')).value ?? []
    return all.map((p) => ({ id: String(p.id), name: p.name })).sort((a, b) => a.name.localeCompare(b.name))
  },

  teams: async (project) => ((await get(`/_apis/projects/${enc(project)}/teams?$top=500`)).value ?? []).map((t: any) => ({ id: String(t.id), name: t.name })),

  defaultTeam: async (project) => (await get(`/_apis/projects/${enc(project)}`)).defaultTeam?.name ?? `${project} Team`,

  async recentProjects() {
    const ids = await read.wiql(select('([System.AssignedTo] = @Me OR [System.ChangedBy] = @Me) AND [System.ChangedDate] >= @Today - 30'), 200)
    return [...new Set((await read.raw(ids, ['System.TeamProject'])).map((w) => String(w.fields['System.TeamProject'])))]
  },

  types: (project) => read.types(project),

  async choices(facet, query, scope, ask = {}) {
    const projects = read.projectsOf(query, scope)
    const whole = (items: Choice[]): Found<Choice> => ({ items, complete: true })
    if (facet === 'project') {
      const picked = query.filters.project ?? []
      return whole((await ado.projects()).filter((p) => scope.some((s) => s.project === p.name) || picked.includes(p.name)).map((p) => ({ value: p.name, label: p.name })))
    }
    if (!projects.length) return whole([])
    if (facet === 'type') {
      const all = (await read.each(projects, read.types)).flat().filter((t) => !t.disabled)
      return whole([...new Set(all.map((t) => t.name))].sort().map((name) => ({ value: name, label: name })))
    }
    if (facet === 'state') {
      const byName = new Map<string, Category>()
      for (const t of (await read.each(projects, read.types)).flat()) for (const s of t.states) if (s.category !== 'Removed' && !byName.has(s.name)) byName.set(s.name, s.category)
      return whole(
        [...byName].sort((a, b) => ORDER.indexOf(a[1]) - ORDER.indexOf(b[1])).map(([name, category]) => ({ value: name, label: name, tone: toneOf(category) as Tone }))
      )
    }
    if (facet === 'assignee' || facet === 'creator') return peopleChoices(facet, query, scope, ask)
    if (facet === 'parent') return parentChoices(projects, ask)
    if (facet === 'area') {
      const trees = await read.each(projects, (p) => get(`/${enc(p)}/_apis/wit/classificationnodes/Areas?$depth=4`).catch(() => null))
      return whole(
        trees.flatMap(paths).map((path) => {
          const parts = path.split('\\')
          return { value: path, label: parts.at(-1)!, depth: parts.length - 1 }
        })
      )
    }
    if (facet === 'iteration') {
      const sprints = (await read.each(read.scopeOf(query, scope), (s) => read.sprints(s).catch(() => [] as Sprint[]))).flat()
      const seen = new Set<string>()
      const listed = [...sprints.filter((s) => s.timeFrame !== 'past'), ...sprints.filter((s) => s.timeFrame === 'past').reverse().slice(0, 12)].filter((s) => !seen.has(s.path) && seen.add(s.path))
      const many = projects.length > 1
      return whole([{ value: '@current', label: 'Current sprint' }, ...listed.map((s) => ({ value: s.path, label: many ? `${s.project} ${s.name}` : s.name, hint: sprintLeft(s) }))])
    }
    const tags = await searchTags(projects, ask)
    return { ...tags, items: tags.items.map((name) => ({ value: name, label: name })) }
  },

  async sprint(query, scope) {
    const loads = await read.each(read.scopeOf(query, scope), async (s) => {
      const w = await read.sprintWiql(query, s)
      if (!w) return undefined
      const found = await read.wiql(select(w.where, w.order), WHOLE, s)
      const all = w.where === w.whole ? found : await read.wiql(select(w.whole), WHOLE, s)
      return { sprint: w.sprint, found, all }
    })
    const shown = loads.filter((l): l is NonNullable<typeof l> => !!l)
    const items = await read.load(shown.flatMap((l) => l.found))
    const everything = new Map(items.map((i) => [i.id, i]))
    for (const i of await read.load([...new Set(shown.flatMap((l) => l.all))].filter((id) => !everything.has(id)))) everything.set(i.id, i)
    const progress: Record<string, Record<Tone, number>> = {}
    for (const l of shown) {
      const counts = (progress[l.sprint.path] = { todo: 0, doing: 0, done: 0 })
      for (const id of l.all) {
        const it = everything.get(id)
        if (it) counts[toneOf(it.state.category)]++
      }
    }
    return { sprints: shown.map((l) => l.sprint), progress, items }
  },

  backlog: (query, scope) => read.backlog(query, scope),
  backlogMore: async (group) => (group.next ? read.more(group.next, 100) : { items: [] }),

  async search(query, scope, next) {
    if (next) return read.more(next)
    const id = query.base === 'all' ? itemId(query.text) : undefined
    if (id) return { items: await read.load([id]) }
    if (query.base === 'query') {
      if (!query.adoQuery) return { items: [] }
      const [found, me, family] = await Promise.all([read.savedQuery(query.adoQuery), client.me(), read.familyOf(query)])
      return { items: (await read.load(found.slice(0, WHOLE))).filter((i) => passes(i, query, me, new Set(family))) }
    }
    const where = await read.searchWiql(query, scope)
    if (!where) return { items: [] }
    return read.page(await read.wiql(select(where), MOST), FIRST)
  },

  async count(view, scope) {
    if (view.base === 'sprint') return (await ado.sprint(view, scope)).items.length
    if (view.base === 'backlog') return (await ado.backlog(view, scope)).reduce((n, g) => n + g.total, 0)
    if (view.base === 'query') return (await ado.search(view, scope)).items.length
    const where = await read.searchWiql(view, scope)
    return where ? (await read.wiql(select(where), MOST)).length : 0
  },

  byIds: (ids) => read.load(ids),
  item: (id) => read.item(id),

  async states(item) {
    const type = (await read.types(item.project)).find((t) => t.name === item.type.name)
    return (type?.states ?? []).filter((s) => s.category !== 'Removed' || s.name === item.state.name)
  },
  setState: (item, state) => read.setState(item, state),
  assign: (item, person) => read.assign(item, person),
  setTags: (item, tags) => read.setTags(item, tags),
  comments: (item, next) => read.comments(item, next),
  // Someone found among the organization's people is named by their id there, asked now.
  comment: async (item, text, mentioned) => read.comment(item, commentHtml(text, await Promise.all(mentioned.map(read.realId)))),
  history: (item) => read.history(item),
  people: (project, scope, ask = {}) => searchPeople(scope, [project], ask),
  tags: (project, ask = {}) => searchTags([project], ask),
  development: (links) => read.development(links),
  savedQueries: (scope, ask = {}) => read.savedQueries(scope, ask),
  planning: (scope) => read.planning(scope),
  toSprint: (item, planning, sprint) => read.setIteration(item, sprint?.path ?? planning.backlog),
  rank: (item, scope, between) => read.rank(item, scope, between),

  async create(project, type, title, fields) {
    const ops: Op[] = [
      { op: 'add', path: '/fields/System.Title', value: title.trim() },
      ...(fields.area ? [{ op: 'add' as const, path: '/fields/System.AreaPath', value: fields.area }] : []),
      ...(fields.iteration ? [{ op: 'add' as const, path: '/fields/System.IterationPath', value: fields.iteration }] : []),
      ...(fields.repro?.trim() ? [{ op: 'add' as const, path: '/fields/Microsoft.VSTS.TCM.ReproSteps', value: commentHtml(fields.repro, []) }] : []),
      ...(fields.assignee ? [{ op: 'add' as const, path: '/fields/System.AssignedTo', value: fields.assignee.unique }] : [])
    ]
    return read.create(project, type, ops)
  }
}
