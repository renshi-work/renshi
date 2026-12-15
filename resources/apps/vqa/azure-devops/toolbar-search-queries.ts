import { enc, type Client } from './client'
import { decodeEntities } from './items'
import { both, isIn, says, select } from './wiql'
import { MOST, toPerson, type WorkItems } from './work-items'
import { AdoError, type FoundItem, type FoundItems, type PullRequest, type Scope, type Snippet, type WikiPage } from './types'

/**
 * The search of the toolbar's lens, across the projects the lists cover: work items by any of their fields (Azure DevOps'
 * search, on almsearch.dev.azure.com), pull requests by title, branch, repository or author, and wiki pages by their text.
 */

/** Work items a page of the search shows. */
export const FOUND_PAGE = 25
/** Pull requests each project lists, the latest first: those searched. */
const RECENT_PRS = 300
/** Longest passage under a found work item or wiki page. */
const PASSAGE = 160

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

/**
 * A highlight of Azure DevOps' search as text and hits: `<highlighthit>` marks a hit, any other tag goes, entities are
 * read. A long one is cut around its first hit, at most `max` characters.
 */
export function snippetOf(highlight: string, max = PASSAGE): Snippet {
  const parts: Snippet = []
  for (const [n, piece] of highlight.split(/<\/?highlighthit>/i).entries()) {
    const text = decodeEntities(piece.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ')
    if (text) parts.push(n % 2 ? { text, hit: true } : { text })
  }
  const length = parts.reduce((n, p) => n + p.text.length, 0)
  if (length <= max) return trimEnds(parts)
  // Some words before the first hit, then up to `max`.
  const first = parts.findIndex((p) => p.hit)
  const before = parts.slice(0, Math.max(first, 0)).reduce((n, p) => n + p.text.length, 0)
  let skip = Math.max(0, before - 40)
  let left = max
  const cut: Snippet = []
  for (const p of parts) {
    let text = p.text
    if (skip >= text.length) {
      skip -= text.length
      continue
    }
    if (skip) {
      text = `…${text.slice(skip).replace(/^\S*\s/, '')}`
      skip = 0
    }
    if (left <= 0) break
    if (text.length > left) text = `${text.slice(0, left).replace(/\s\S*$/, '')}…`
    left -= text.length
    cut.push({ ...p, text })
  }
  return trimEnds(cut)
}

function trimEnds(parts: Snippet): Snippet {
  if (!parts.length) return parts
  const out = parts.map((p) => ({ ...p }))
  out[0].text = out[0].text.trimStart()
  out[out.length - 1].text = out[out.length - 1].text.trimEnd()
  return out.filter((p) => p.text)
}

/**
 * A wiki page's path in Azure DevOps' web pages from its file in the wiki's repository: under the folder the wiki is
 * published from, without `.md`, a `-` for each space and `%2D` for a dash ("/Guides/Set-up-%2D-Mac.md" is
 * "/Guides/Set up - Mac").
 */
export function wikiPagePath(file: string, mappedPath = '/'): string {
  const root = mappedPath.replace(/\/+$/, '')
  const inWiki = root && file.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? file.slice(root.length) : file
  const name = (part: string) => {
    const spaced = part.replace(/-/g, ' ')
    try {
      return decodeURIComponent(spaced)
    } catch {
      return spaced
    }
  }
  return `/${inWiki
    .replace(/\.md$/i, '')
    .split('/')
    .filter(Boolean)
    .map(name)
    .join('/')}`
}

/** `!12` or `12` typed: a pull request's id. */
const prId = (text: string) => {
  const found = /^!?(\d{1,9})$/.exec(text.trim())
  return found ? Number(found[1]) : undefined
}

/** Search answers saying the organization's index is not ready: being built, rebuilt, or the account onboarded. */
const NOT_INDEXED = [1, 2, 6, 7]

/** Fields named under a found work item, in the words Azure DevOps' form uses for the common ones. */
const FIELD_NAMES: Record<string, string> = {
  'system.description': 'Description',
  'system.history': 'Discussion',
  'microsoft.vsts.tcm.reprosteps': 'Repro steps',
  'microsoft.vsts.common.acceptancecriteria': 'Acceptance criteria',
  'system.tags': 'Tags',
  'system.assignedto': 'Assigned to',
  'system.createdby': 'Created by',
  'system.areapath': 'Area',
  'system.iterationpath': 'Iteration'
}
/** Hits that say nothing the row does not: its title, its id, its type and state. */
const SHOWN = new Set(['system.title', 'system.id', 'system.workitemtype', 'system.state', 'system.teamproject'])

export function toolbarSearch(client: Client, read: WorkItems) {
  const { get, post } = client
  const projectsOf = (scope: Scope[]) => [...new Set(scope.map((s) => s.project))]
  const base = async () => `https://dev.azure.com/${enc((await client.me()).org)}`

  /** Titles and descriptions, by WIQL: when Azure DevOps' search cannot answer. */
  async function plain(text: string, projects: string[], types: string[], skip: number): Promise<FoundItems> {
    const ids = await read.wiql(select(both(isIn('System.TeamProject', projects), types.length > 0 && isIn('System.WorkItemType', types), says(text))), MOST)
    const items = await read.load(ids.slice(skip, skip + FOUND_PAGE))
    return { items: items.map((item) => ({ item })), total: ids.length, types: [], plain: true, ...(ids.length > skip + FOUND_PAGE && { next: skip + FOUND_PAGE }) }
  }

  /** Work items with the words in any field, the most relevant first, `types` narrowing them; `#12` is that work item first. */
  async function items(text: string, scope: Scope[], types: string[] = [], skip = 0): Promise<FoundItems> {
    const projects = projectsOf(scope)
    const typed = text.trim()
    if (!projects.length || !typed) return { items: [], total: 0, types: [] }
    const id = /^#?(\d{1,9})$/.exec(typed)?.[1]
    const own = id && !skip ? read.load([Number(id)]).catch(() => []) : []
    let answer: any
    try {
      answer = await post(
        '/_apis/search/workitemsearchresults',
        { searchText: typed, $skip: skip, $top: FOUND_PAGE, filters: { 'System.TeamProject': projects, ...(types.length && { 'System.WorkItemType': types }) }, $orderBy: null, includeFacets: !skip },
        { host: 'almsearch' }
      )
    } catch (e) {
      // A token refused, Azure DevOps out of reach: said. Search itself refusing (not set up, a word it cannot take): WIQL.
      if (e instanceof AdoError && (e.kind === 'auth' || e.kind === 'offline' || e.kind === 'busy')) throw e
      return withOwn(await own, await plain(typed, projects, types, skip))
    }
    const results: any[] = answer?.results ?? []
    if (!results.length && NOT_INDEXED.includes(answer?.infoCode)) return withOwn(await own, await plain(typed, projects, types, skip))
    const ids = results.map((r) => Number(r.fields?.['system.id'])).filter(Number.isFinite)
    const [loaded, known] = await Promise.all([read.load(ids), read.fields().catch(() => new Map<string, { name: string }>())])
    const names = new Map([...known].map(([ref, f]) => [ref.toLowerCase(), f.name]))
    const byId = new Map(results.map((r) => [Number(r.fields?.['system.id']), r]))
    const found: FoundItem[] = loaded.map((item) => {
      const hit = ((byId.get(item.id)?.hits ?? []) as any[]).find((h) => !SHOWN.has(String(h.fieldReferenceName).toLowerCase()) && h.highlights?.length)
      if (!hit) return { item }
      const ref = String(hit.fieldReferenceName).toLowerCase()
      const snippet = snippetOf(String(hit.highlights[0]))
      return snippet.length ? { item, match: { field: FIELD_NAMES[ref] ?? names.get(ref) ?? hit.fieldReferenceName, snippet } } : { item }
    })
    const total = Number(answer?.count ?? found.length)
    const facets: any[] = answer?.facets?.['System.WorkItemType'] ?? []
    return withOwn(await own, {
      items: found,
      total,
      types: facets.filter((f) => f.resultCount > 0).map((f) => ({ name: String(f.name), count: Number(f.resultCount) })),
      ...(skip + results.length < total && results.length > 0 && { next: skip + results.length })
    })
  }

  const withOwn = (own: Awaited<ReturnType<WorkItems['load']>>, found: FoundItems): FoundItems =>
    own.length ? { ...found, items: [{ item: own[0] }, ...found.items.filter((f) => f.item.id !== own[0].id)] } : found

  /** A project's latest pull requests, any status: kept two minutes, searched as the user types. */
  const projectPrs = (project: string) =>
    read.memo(`pull-requests:${project}`, 2, async () => ((await get(`/${enc(project)}/_apis/git/pullrequests?searchCriteria.status=all&$top=${RECENT_PRS}`)).value ?? []) as any[])

  /** Pull requests whose title, branch, repository or author has the words (each a word's start), or of the id typed; open ones first. */
  async function pullRequests(text: string, scope: Scope[]): Promise<PullRequest[]> {
    const typed = text.trim()
    if (!typed) return []
    const projects = projectsOf(scope)
    const id = prId(typed)
    // A project without repositories (or Repos turned off) has none to give.
    const all = (await read.each(projects, (p) => projectPrs(p).catch(() => []))).flat()
    const web = await base()
    const branch = (ref: unknown) => String(ref ?? '').replace(/^refs\/heads\//, '')
    const list: PullRequest[] = all.map((pr) => {
      const project = String(pr.repository?.project?.name ?? '')
      const repo = String(pr.repository?.name ?? '')
      return {
        id: Number(pr.pullRequestId),
        title: String(pr.title ?? ''),
        project,
        repo,
        status: pr.isDraft && pr.status === 'active' ? 'draft' : pr.status === 'completed' || pr.status === 'abandoned' ? pr.status : 'active',
        author: toPerson(pr.createdBy),
        branch: branch(pr.sourceRefName),
        target: branch(pr.targetRefName),
        created: String(pr.creationDate ?? ''),
        url: `${web}/${enc(project)}/_git/${enc(repo)}/pullrequest/${pr.pullRequestId}`
      }
    })
    const open = (pr: PullRequest) => (pr.status === 'active' || pr.status === 'draft' ? 0 : 1)
    return list
      .filter((pr) => pr.id === id || fits(typed, pr.title, pr.branch, pr.repo, pr.author?.name ?? ''))
      .sort((a, b) => (a.id === id ? -1 : b.id === id ? 1 : open(a) - open(b) || b.created.localeCompare(a.created)))
  }

  /** Wiki pages with the words in their text or name, the most relevant first. */
  async function wikiPages(text: string, scope: Scope[]): Promise<WikiPage[]> {
    const typed = text.trim()
    const projects = projectsOf(scope)
    if (!typed || !projects.length) return []
    const answer = await post('/_apis/search/wikisearchresults', { searchText: typed, $skip: 0, $top: FOUND_PAGE, filters: { Project: projects }, $orderBy: null, includeFacets: false }, { host: 'almsearch' })
    const web = await base()
    return ((answer?.results ?? []) as any[]).map((r) => {
      const project = String(r.project?.name ?? '')
      const wiki = String(r.wiki?.name ?? '')
      const page = wikiPagePath(String(r.path ?? r.fileName ?? ''), r.wiki?.mappedPath)
      const parts = page.split('/').filter(Boolean)
      const content = ((r.hits ?? []) as any[]).find((h) => h.fieldReferenceName === 'content' && h.highlights?.length)
      return {
        title: parts.at(-1) ?? wiki,
        folders: parts.slice(0, -1).join(' / '),
        wiki,
        project,
        url: `${web}/${enc(project)}/_wiki/wikis/${enc(wiki)}?pagePath=${enc(page)}`,
        ...(content && { snippet: snippetOf(String(content.highlights[0])) })
      }
    })
  }

  return { items, pullRequests, wikiPages }
}
