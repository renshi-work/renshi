import { enc, type Client } from './client'
import { each, stateOf, teamPath, toPerson, toType, type Metadata } from './metadata'
import { both, descendants, either, filtered, isIn, isNotIn, parentsOf, says, select, under, value } from './wiql'
import type { BacklogGroup, ChoiceAsk, Found, Page, Query, SavedQuery, Scope, TypeInfo, WorkItem } from './types'

/** The lists: the WIQL a list's filters, a backlog or a saved query ask, and the work items' rows they find. */

/** A list loads this many rows at first, the rest with "Load more". */
export const FIRST = 50
/** What one WIQL question may find: past it, the list says so and the search narrows it. */
export const MOST = 1000
/** The saved queries a menu lists before Load all; a search lists every match. */
const QUERIES = 15
/** The most matches Azure DevOps' search of saved queries answers, per project. */
const MATCHES = 200
/** Folders deeper than one answer reaches (two levels), each asked apart: at most this many per project. */
const DEEPER = 40
const BATCH = 200

export const EFFORT = ['Microsoft.VSTS.Scheduling.StoryPoints', 'Microsoft.VSTS.Scheduling.Effort', 'Microsoft.VSTS.Scheduling.Size']
/** The processes' order fields: Agile and CMMI rank by StackRank, Scrum by BacklogPriority. */
const RANK = ['Microsoft.VSTS.Common.StackRank', 'Microsoft.VSTS.Common.BacklogPriority']
export const ROW_FIELDS = [
  'System.Id',
  'System.Rev',
  'System.TeamProject',
  'System.Title',
  'System.WorkItemType',
  'System.State',
  'System.AssignedTo',
  'System.CreatedBy',
  'System.AreaPath',
  'System.IterationPath',
  'System.Tags',
  'System.Parent',
  'System.CreatedDate',
  'System.ChangedDate',
  'Microsoft.VSTS.Common.Priority',
  'Microsoft.VSTS.Common.Severity',
  ...EFFORT,
  ...RANK
]

export type Lists = ReturnType<typeof lists>

export function lists(client: Client, meta: Metadata) {
  const { get, post } = client
  const { memo, fields, types, process, doneStates, teamSettings, teamAreas, planning, currentPaths } = meta

  // ---- questions ----

  /** The ids WIQL finds, at most `top`. `team`: the team the question is asked as (its @CurrentIteration). */
  async function wiql(query: string, top = MOST, team?: Scope): Promise<number[]> {
    const found = await post(`${team ? teamPath(team) : ''}/_apis/wit/wiql?$top=${top}&timePrecision=true`, { query })
    return ids(found)
  }
  const ids = (found: any): number[] => [...new Set<number>([...(found?.workItems ?? []).map((w: any) => w.id), ...(found?.workItemRelations ?? []).flatMap((r: any) => (r.target ? [r.target.id] : []))])]

  /** A query saved in Azure DevOps, run by its id. */
  const savedQuery = async (q: { id: string; project: string }) => ids(await get(`/${enc(q.project)}/_apis/wit/wiql/${enc(q.id)}?$top=${MOST}`))

  // ---- rows ----

  /** These fields of these work items, in their order; those the user may not see are left out. */
  async function raw(list: number[], wanted: string[]): Promise<any[]> {
    if (!list.length) return []
    const known = await fields()
    const asked = wanted.filter((f) => known.has(f))
    const chunks = Array.from({ length: Math.ceil(list.length / BATCH) }, (_, n) => list.slice(n * BATCH, (n + 1) * BATCH))
    const found = (await each(chunks, async (chunk) => (await post('/_apis/wit/workitemsbatch', { ids: chunk, fields: asked, errorPolicy: 'omit' })).value ?? [])).flat()
    const byId = new Map(found.filter(Boolean).map((w: any) => [w.id, w]))
    return list.flatMap((id) => byId.get(id) ?? [])
  }

  async function toItems(found: any[]): Promise<WorkItem[]> {
    const projects = [...new Set(found.map((w) => String(w.fields['System.TeamProject'])))]
    const known = new Map(await each(projects, async (p) => [p, await types(p).catch(() => [])] as const))
    const processes = new Map(await each(projects, async (p) => [p, await process(p).catch(() => null)] as const))
    return found.map((w) => {
      const project = String(w.fields['System.TeamProject'])
      return toItem(w, known.get(project) ?? [], processes.get(project) ?? undefined)
    })
  }

  const load = async (list: number[]) => toItems(await raw(list, ROW_FIELDS))

  /** The first rows of what was found, the rest to load with `more`. */
  async function page(found: number[], size = FIRST): Promise<Page> {
    const rest = found.slice(size)
    return { items: await load(found.slice(0, size)), ...(rest.length && { next: rest.join(',') }) }
  }
  const more = (next: string, size = FIRST) => page(next.split(',').map(Number), size)

  // ---- what a list asks ----

  /** The projects a query covers: those its filter names, else the scope's. */
  const projectsOf = (q: Query, scope: Scope[]) => (q.filters.project?.length ? q.filters.project : scope.map((s) => s.project))
  const scopeOf = (q: Query, scope: Scope[]) => (q.filters.project?.length ? scope.filter((s) => q.filters.project!.includes(s.project)) : scope)

  /**
   * The work items under these, at every depth, these left out. Kept a minute: each list and its count ask it. The
   * link query answers each link as a source and its target; the parents themselves come with no source.
   */
  const family = (parents: number[]) =>
    memo(`family:${[...parents].sort((a, b) => a - b).join()}`, 1, async (): Promise<number[]> => {
      if (!parents.length) return []
      const found = await post(`/_apis/wit/wiql?$top=${MOST}`, { query: descendants(parents) })
      return [...new Set<number>((found?.workItemRelations ?? []).flatMap((r: any) => (r.source && r.target ? [r.target.id] : [])))]
    })
  /**
   * What a list's Parent filter stands for. `stable`: the parents' own ids, so the question a view asks (the background
   * check's) stays the same when a child is added.
   */
  const familyOf = (q: Query, stable = false) => (stable ? Promise.resolve(parentsOf(q.filters)) : family(parentsOf(q.filters)))

  /** The WIQL of a list of filters (base `all`), or undefined when it covers no project. */
  async function searchWiql(q: Query, scope: Scope[], stable = false): Promise<string | undefined> {
    const projects = projectsOf(q, scope)
    if (!projects.length) return undefined
    const state = q.filters.state ?? []
    const [removed, done, current, kin] = await Promise.all([
      state.length ? [] : doneStates(projects, true),
      state.includes('@open') ? doneStates(projects) : [],
      q.filters.iteration?.includes('@current') ? currentPaths(scope) : [],
      familyOf(q, stable)
    ])
    return both(
      isIn('System.TeamProject', projects),
      removed.length > 0 && isNotIn('System.State', removed),
      filtered({ ...q.filters, project: undefined }, current, kin, done),
      says(q.text)
    )
  }

  /** A team's backlog: its requirements (and bugs, when the team tracks them so) nobody finished, in the team's order. */
  async function backlogWiql(q: Query, s: Scope, stable = false) {
    const [settings, areas, plan, { order }, hidden, kin] = await Promise.all([teamSettings(s), teamAreas(s), planning(s), process(s.project), doneStates([s.project]), familyOf(q, stable)])
    const bugs = settings.bugsBehavior === 'asRequirements'
    const where = both(
      `[System.TeamProject] = ${value(s.project)}`,
      either(`[System.WorkItemType] IN GROUP 'Microsoft.RequirementCategory'`, bugs && `[System.WorkItemType] IN GROUP 'Microsoft.BugCategory'`),
      hidden.length > 0 && isNotIn('System.State', hidden),
      areas.clause,
      under('System.IterationPath', [plan.backlog]),
      filtered({ ...q.filters, project: undefined, iteration: undefined }, [], kin),
      says(q.text)
    )
    return { where, order: `[${order}] ASC, [System.Id] ASC` }
  }

  /**
   * The ids a view holds, as its tab would list them (the background check's question). The question names the parents
   * picked, not what is under them: a child added since is news, not another question.
   */
  async function viewIds(q: Query, scope: Scope[]): Promise<{ question: string; ids: number[] }> {
    if (q.base === 'query') return { question: JSON.stringify(q.adoQuery ?? null), ids: q.adoQuery ? await savedQuery(q.adoQuery) : [] }
    if (q.base === 'backlog') {
      const asked = await each(scopeOf(q, scope), async (s) => {
        const [w, said] = await Promise.all([backlogWiql(q, s), backlogWiql(q, s, true)])
        return { question: said.where, ids: await wiql(select(w.where, w.order), MOST, s) }
      })
      return { question: asked.map((a) => a.question).join('\n'), ids: asked.flatMap((a) => a.ids) }
    }
    const [where, said] = await Promise.all([searchWiql(q, scope), searchWiql(q, scope, true)])
    return { question: said ?? '', ids: where ? await wiql(select(where), MOST) : [] }
  }

  /** The team backlog of each team on screen: its current sprint, its coming ones, then the rest, in the team's order. */
  async function backlog(q: Query, scope: Scope[]): Promise<BacklogGroup[]> {
    const groups = await each(scopeOf(q, scope), async (s): Promise<BacklogGroup[]> => {
      const [{ where, order }, plan] = await Promise.all([backlogWiql(q, s), planning(s)])
      const found = await wiql(select(where, order), MOST, s)
      const all = await raw(found, ['System.IterationPath'])
      const at = new Map(all.map((w) => [w.id as number, String(w.fields['System.IterationPath'])]))
      const shown = plan.sprints.filter((x) => x.timeFrame === 'current' || x.timeFrame === 'future')
      const sections = [...shown.map((sprint) => ({ sprint, ids: found.filter((id) => at.get(id) === sprint.path) })), { sprint: undefined, ids: found.filter((id) => !shown.some((x) => x.path === at.get(id))) }]
      return each(sections, async ({ sprint, ids: inIt }) => ({
        id: `${s.project}:${s.team}:${sprint?.id ?? 'rest'}`,
        project: s.project,
        team: s.team,
        ...(sprint && { sprint }),
        ...(await page(inIt, 100)),
        total: inIt.length
      }))
    })
    return groups.flat()
  }

  // ---- saved queries ----

  /**
   * A project's saved queries, every folder down: one answer holds two levels, each folder below is asked by its id
   * (four at a time, `DEEPER` at most). Kept a couple of minutes: the menu asks again as it opens.
   */
  const queryTree = (project: string) =>
    memo(`queries:${project}`, 2, async (): Promise<any[]> => {
      const roots: any[] = (await get(`/${enc(project)}/_apis/wit/queries?$depth=2&$expand=minimal`)).value ?? []
      const unopened = (nodes: any[]): any[] => nodes.flatMap((n) => (!n.isFolder ? [] : n.children ? unopened(n.children) : n.hasChildren && n.id ? [n] : []))
      let open = unopened(roots)
      for (let asked = 0; open.length && asked < DEEPER; ) {
        const now = open.slice(0, DEEPER - asked)
        asked += now.length
        await each(now, async (folder) => {
          const found = await get(`/${enc(project)}/_apis/wit/queries/${enc(folder.id)}?$depth=2&$expand=minimal`).catch(() => null)
          folder.children = found?.children ?? []
        })
        open = unopened(now)
      }
      return roots
    })

  /**
   * The saved queries of the projects (My Queries, Shared Queries, by their top folder): the first ones, or (`ask.all`)
   * every one, or every one whose name has `ask.text` (Azure DevOps' search, `MATCHES` per project at most).
   */
  async function savedQueries(scope: Scope[], ask: ChoiceAsk = {}): Promise<Found<SavedQuery>> {
    const projects = [...new Set(scope.map((s) => s.project))]
    const text = ask.text?.trim()
    if (text) {
      const found = await each(projects, async (project) => {
        const r = await get(`/${enc(project)}/_apis/wit/queries?$filter=${enc(text)}&$top=${MATCHES}&$expand=minimal`).catch(() => null)
        const items: SavedQuery[] = (r?.value ?? []).filter((q: any) => !q.isFolder && q.id).map((q: any) => toSavedQuery(q, project))
        return { items, more: !!r?.hasMore }
      })
      return { items: found.flatMap((f) => f.items), complete: !found.some((f) => f.more) }
    }
    const found = await each(projects, async (project) => {
      const roots = await queryTree(project).catch(() => [])
      const flat = (node: any, top: string): SavedQuery[] => (node.isFolder ? (node.children ?? []).flatMap((c: any) => flat(c, top || node.name)) : node.id ? [toSavedQuery(node, project, top)] : [])
      return roots.flatMap((r) => flat(r, ''))
    })
    const all = found.flat()
    return { items: ask.all ? all : all.slice(0, QUERIES), complete: !!ask.all || all.length <= QUERIES, total: all.length }
  }

  return { wiql, savedQuery, raw, toItems, load, page, more, projectsOf, scopeOf, family, familyOf, searchWiql, backlogWiql, viewIds, backlog, savedQueries }
}

function toItem(w: any, known: TypeInfo[], fieldsOf?: { effort?: string; order: string }): WorkItem {
  const f = w.fields
  const number = (refs: (string | undefined)[]) => refs.flatMap((ref) => (ref && typeof f[ref] === 'number' ? [f[ref] as number] : []))[0]
  const effort = number([fieldsOf?.effort, ...EFFORT])
  const rank = number([fieldsOf?.order, ...RANK])
  return {
    id: w.id,
    rev: w.rev ?? f['System.Rev'],
    project: f['System.TeamProject'],
    title: f['System.Title'] ?? '',
    type: toType(f['System.WorkItemType']),
    state: stateOf(known, f['System.WorkItemType'], f['System.State']),
    assignee: toPerson(f['System.AssignedTo']),
    createdBy: toPerson(f['System.CreatedBy']),
    area: f['System.AreaPath'] ?? '',
    iteration: f['System.IterationPath'] ?? '',
    tags: tagsOf(f['System.Tags']),
    ...(typeof f['System.Parent'] === 'number' && { parent: f['System.Parent'] }),
    ...(effort !== undefined && { effort }),
    ...(rank !== undefined && { rank }),
    ...(typeof f['Microsoft.VSTS.Common.Priority'] === 'number' && { priority: f['Microsoft.VSTS.Common.Priority'] }),
    ...(f['Microsoft.VSTS.Common.Severity'] && { severity: String(f['Microsoft.VSTS.Common.Severity']) }),
    created: f['System.CreatedDate'],
    changed: f['System.ChangedDate']
  }
}

const tagsOf = (tags: unknown) =>
  typeof tags === 'string'
    ? tags
        .split(';')
        .map((t) => t.trim())
        .filter(Boolean)
    : []

/** A saved query as Azure DevOps lists it: its path (`Shared Queries/Team A/Backlog`) says its folders; else `top`, the folder it was found in. */
function toSavedQuery(q: any, project: string, top = ''): SavedQuery {
  const parts = String(q.path ?? '').split('/')
  const place = parts.slice(1, -1).join(' / ')
  return { id: String(q.id), name: String(q.name), project, folder: parts.length > 1 ? parts[0] : top, ...(place && { place }) }
}
