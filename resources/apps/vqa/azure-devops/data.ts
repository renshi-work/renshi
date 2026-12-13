import { fetch, fetchDataUrl } from '@renshi/app'
import { adoClient, enc, FILE, SIGNED_IN, type Op } from './client'
import { sprintLeft } from './listing'
import { itemId, select } from './wiql'
import { FIRST, MOST, pathOf, workItems } from './work-items'
import { AdoError, toneOf, type AdoData, type Category, type Person, type Query, type Sprint, type Tone, type WorkItem } from './types'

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

/** Whether a loaded work item passes a list's filters and words: for saved queries, whose question is Azure DevOps'. */
function passes(item: WorkItem, q: Query, me: Person): boolean {
  const f = q.filters
  const person = (values: string[] | undefined, p: Person | null) =>
    !values?.length || values.some((v) => (v === 'me' ? p?.id === me.id || p?.unique === me.unique : v === 'none' ? !p : p?.unique === v))
  const words = q.text.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []
  return (
    (!f.project?.length || f.project.includes(item.project)) &&
    (!f.type?.length || f.type.includes(item.type.name)) &&
    (!f.state?.length || f.state.includes(item.state.name)) &&
    person(f.assignee, item.assignee) &&
    person(f.creator, item.createdBy) &&
    (!f.area?.length || f.area.some((a) => item.area === a || item.area.startsWith(`${a}\\`))) &&
    (!f.iteration?.length || f.iteration.some((i) => item.iteration === i || item.iteration.startsWith(`${i}\\`))) &&
    (!f.tag?.length || f.tag.some((t) => item.tags.includes(t))) &&
    words.every((w) => item.title.toLowerCase().includes(w))
  )
}

/** A classification tree's paths (areas), as `System.AreaPath` says them. */
const paths = (node: any): string[] =>
  node ? [pathOf(node.path ?? node.name), ...[...(node.children ?? [])].sort((a: any, b: any) => String(a.name).localeCompare(String(b.name))).flatMap(paths)] : []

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

  async choices(facet, query, scope) {
    const projects = read.projectsOf(query, scope)
    if (facet === 'project') {
      const picked = query.filters.project ?? []
      return (await ado.projects()).filter((p) => scope.some((s) => s.project === p.name) || picked.includes(p.name)).map((p) => ({ value: p.name, label: p.name }))
    }
    if (!projects.length) return []
    if (facet === 'type') {
      const all = (await read.each(projects, read.types)).flat().filter((t) => !t.disabled)
      return [...new Set(all.map((t) => t.name))].sort().map((name) => ({ value: name, label: name }))
    }
    if (facet === 'state') {
      const byName = new Map<string, Category>()
      for (const t of (await read.each(projects, read.types)).flat()) for (const s of t.states) if (s.category !== 'Removed' && !byName.has(s.name)) byName.set(s.name, s.category)
      return [...byName]
        .sort((a, b) => ORDER.indexOf(a[1]) - ORDER.indexOf(b[1]))
        .map(([name, category]) => ({ value: name, label: name, tone: toneOf(category) as Tone }))
    }
    if (facet === 'assignee' || facet === 'creator') {
      const me = await client.me()
      const people = (await read.each(projects, (p) => read.people(p).catch(() => []))).flat()
      const unique = new Map(people.filter((p) => p.unique && p.unique !== me.unique).map((p) => [p.unique, p]))
      return [
        { value: 'me', label: 'Me' },
        ...[...unique.values()].map((p) => ({ value: p.unique, label: p.name })),
        ...(facet === 'assignee' ? [{ value: 'none', label: 'No one' }] : [])
      ]
    }
    if (facet === 'area') {
      const trees = await read.each(projects, (p) => get(`/${enc(p)}/_apis/wit/classificationnodes/Areas?$depth=4`).catch(() => null))
      return trees.flatMap(paths).map((path) => {
        const parts = path.split('\\')
        return { value: path, label: parts.at(-1)!, depth: parts.length - 1 }
      })
    }
    if (facet === 'iteration') {
      const sprints = (await read.each(read.scopeOf(query, scope), (s) => read.sprints(s).catch(() => [] as Sprint[]))).flat()
      const seen = new Set<string>()
      const listed = [...sprints.filter((s) => s.timeFrame !== 'past'), ...sprints.filter((s) => s.timeFrame === 'past').reverse().slice(0, 12)].filter((s) => !seen.has(s.path) && seen.add(s.path))
      const many = projects.length > 1
      return [{ value: '@current', label: 'Current sprint' }, ...listed.map((s) => ({ value: s.path, label: many ? `${s.project} ${s.name}` : s.name, hint: sprintLeft(s) }))]
    }
    const tags = await read.each(projects, async (p) => ((await get(`/${enc(p)}/_apis/wit/tags`, { version: '7.1-preview.1' }).catch(() => null))?.value ?? []) as any[])
    return [...new Set(tags.flat().map((t) => String(t.name)))].sort().map((name) => ({ value: name, label: name }))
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
      const found = (await read.savedQuery(query.adoQuery)).slice(0, WHOLE)
      const me = await client.me()
      return { items: (await read.load(found)).filter((i) => passes(i, query, me)) }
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
  comment: (item, text, mentioned) => read.comment(item, commentHtml(text, mentioned)),
  history: (item) => read.history(item),
  people: (project) => read.people(project),
  development: (links) => read.development(links),
  savedQueries: (scope) => read.savedQueries(scope),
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
