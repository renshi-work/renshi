import { enc, type Client } from './client'
import { ROW_FIELDS, EFFORT, type Lists } from './lists'
import { editableMarkdown, isMarkdown, mentionedIds } from './markdown'
import { each, toPerson, type FieldDef, type Metadata } from './metadata'
import type { Change, Comment, DevLink, DevStatus, FieldKind, FieldValue, ItemDetail, ItemRef, RichText, TextField, WorkItem } from './types'

/** One work item's page: its fields and texts, links, development, comments and history. */

/** The comments API's version: a preview still. */
export const COMMENTS = '7.1-preview.4'

const REPRO = 'Microsoft.VSTS.TCM.ReproSteps'
const SYSTEM_INFO = 'Microsoft.VSTS.TCM.SystemInfo'
const CRITERIA = 'Microsoft.VSTS.Common.AcceptanceCriteria'
const DESCRIPTION = 'System.Description'
/** The rich text fields the item page shows: HTML, or Markdown where Azure DevOps' Markdown editor wrote them. */
const RICH = [DESCRIPTION, REPRO, CRITERIA, SYSTEM_INFO]

/** How the item page edits a field of this definition. */
function kindOf(def: FieldDef): FieldKind {
  if (def.readOnly || def.type === 'guid') return 'readOnly'
  if (def.identity || def.type === 'identity') return 'person'
  if (def.type === 'integer' || def.type === 'picklistInteger') return 'integer'
  if (def.type === 'double' || def.type === 'picklistDouble') return 'number'
  if (def.type === 'dateTime') return 'date'
  if (def.type === 'boolean') return 'boolean'
  if (def.type === 'plainText') return 'longText'
  return 'text'
}

const TEXT_NAMES: Record<string, string> = { [REPRO]: 'Repro steps', [SYSTEM_INFO]: 'System info', [CRITERIA]: 'Acceptance criteria', [DESCRIPTION]: 'Description' }
/**
 * The rich text fields of the page, in its order: a bug's repro steps come first; a story's description says what it is,
 * so it comes before its acceptance criteria. `main`: shown empty too, when the type has them.
 */
const TEXTS = {
  bug: { order: [REPRO, SYSTEM_INFO, CRITERIA, DESCRIPTION], main: [REPRO] },
  other: { order: [DESCRIPTION, CRITERIA, REPRO, SYSTEM_INFO], main: [DESCRIPTION, CRITERIA] }
}

/** Fields the item page shows apart, or that say nothing to a reader. */
const SHOWN = new Set([
  ...ROW_FIELDS,
  'System.Description',
  'System.History',
  'System.Reason',
  'System.CommentCount',
  'System.ChangedBy',
  'System.AuthorizedAs',
  'System.AuthorizedDate',
  'System.RevisedDate',
  'System.Watermark',
  'System.BoardColumn',
  'System.BoardColumnDone',
  'System.BoardLane',
  'System.AreaId',
  'System.IterationId',
  'System.NodeName',
  'System.TeamProject',
  'System.PersonId',
  'Microsoft.VSTS.TCM.ReproSteps',
  'Microsoft.VSTS.TCM.SystemInfo',
  'Microsoft.VSTS.Common.AcceptanceCriteria',
  'Microsoft.VSTS.Common.Severity',
  'Microsoft.VSTS.Common.StackRank',
  'Microsoft.VSTS.Common.BacklogPriority',
  'Microsoft.VSTS.Common.StateChangeDate',
  'Microsoft.VSTS.Common.ActivatedDate',
  'Microsoft.VSTS.Common.ActivatedBy',
  'Microsoft.VSTS.Common.ResolvedDate',
  'Microsoft.VSTS.Common.ResolvedBy',
  'Microsoft.VSTS.Common.ClosedDate',
  'Microsoft.VSTS.Common.ClosedBy',
  'Microsoft.VSTS.TCM.Steps',
  'Microsoft.VSTS.TCM.Parameters',
  'Microsoft.VSTS.TCM.LocalDataSource'
])

/** The area and iteration paths cut into levels: what the Area and Iteration rows already say. */
const LEVELS = /^System\.(Area|Iteration)Level\d+$/

/** Changes History leaves out: Azure DevOps' own bookkeeping. */
const QUIET = /^(System\.(Rev|ChangedDate|ChangedBy|AuthorizedDate|AuthorizedAs|RevisedDate|Watermark|PersonId|AreaId|IterationId|NodeName|AreaLevel\d|IterationLevel\d|CommentCount|History|BoardColumnDone|TeamProject|Id)|Microsoft\.VSTS\.Common\.(StateChangeDate|StackRank|BacklogPriority|ActivatedDate|ResolvedDate|ClosedDate)|WEF_.*)$/

export function details(client: Client, meta: Metadata, rows: Lists) {
  const { get } = client
  const { fields, typeFields, process, editable } = meta
  const { load, toItems } = rows

  /** The names of the people Markdown mentions (`@<id>`), by lower-case id; those not found are left out. */
  async function mentionNames(ids: string[]): Promise<Map<string, string>> {
    const asked = [...new Set(ids)]
    if (!asked.length) return new Map()
    const found: any[] = (await get(`/_apis/identities?identityIds=${asked.map(enc).join(',')}&queryMembership=None`, { host: 'vssps' }).catch(() => null))?.value ?? []
    return new Map(found.filter((i) => i?.id && (i.customDisplayName || i.providerDisplayName)).map((i) => [String(i.id).toLowerCase(), String(i.customDisplayName || i.providerDisplayName)]))
  }

  async function item(id: number): Promise<ItemDetail> {
    const w = await get(`/_apis/wit/workitems/${id}?$expand=all`)
    const [base] = await toItems([w])
    const f = w.fields
    const known = await fields()
    const rels: any[] = w.relations ?? []
    const idOf = (url: string) => Number(/\/workItems\/(\d+)$/i.exec(url)?.[1])
    const parentId = rels.filter((r) => r.rel === 'System.LinkTypes.Hierarchy-Reverse').map((r) => idOf(r.url))[0]
    const childIds = rels.filter((r) => r.rel === 'System.LinkTypes.Hierarchy-Forward').map((r) => idOf(r.url))
    const relatedLinks = rels.filter((r) => /^(System\.LinkTypes|Microsoft\.VSTS)\./.test(r.rel) && !r.rel.startsWith('System.LinkTypes.Hierarchy') && /\/workItems\/\d+$/i.test(r.url))
    const linked = await load([...new Set([parentId, ...childIds, ...relatedLinks.map((r) => idOf(r.url))].filter((n) => Number.isFinite(n)))]).catch(() => [])
    const ref = (n: number): ItemRef => {
      const found = linked.find((x) => x.id === n)
      return { id: n, ...(found && { title: found.title, item: found }) }
    }
    const org = (await client.me()).org
    const field = (ref: string) => (typeof f[ref] === 'string' && f[ref].trim() ? (f[ref] as string) : undefined)
    const markdown = RICH.filter((ref) => isMarkdown(w.multilineFieldsFormat, ref))
    const [names, own, effortRef, onForm] = await Promise.all([
      mentionNames(markdown.flatMap((ref) => mentionedIds(field(ref) ?? ''))),
      typeFields(base.project, base.type.name).catch(() => new Map<string, { allowed: string[] }>()),
      process(base.project).then((p) => p.effort).catch(() => undefined),
      editable(base.project, base.type.name)
    ])
    const rich = (ref: string): RichText | undefined => {
      const said = field(ref)
      return said === undefined ? undefined : markdown.includes(ref) ? { markdown: editableMarkdown(said, names) } : { html: said }
    }
    // A type Azure DevOps did not describe (no answer) shows what it holds and its main fields.
    const has = (ref: string) => !own.size || own.has(ref)
    const { order, main } = TEXTS[base.type.kind === 'bug' ? 'bug' : 'other']
    const texts: TextField[] = order.flatMap((ref) => {
      const text = rich(ref)
      return text || (main.includes(ref) && has(ref)) ? [{ ref, name: TEXT_NAMES[ref], ...(text && { text }), format: markdown.includes(ref) ? ('markdown' as const) : ('html' as const) }] : []
    })
    const effort = [effortRef, ...EFFORT].find((ref) => ref && (own.size ? own.has(ref) : typeof f[ref] === 'number'))

    const shown: FieldValue[] = Object.entries<any>(f).flatMap(([ref, v]): FieldValue[] => {
      if (SHOWN.has(ref) || LEVELS.test(ref) || ref.startsWith('WEF_') || v === null || v === '' || v === undefined) return []
      const def = known.get(ref)
      if (!def || def.type === 'html' || def.type === 'history' || def.type === 'treePath') return []
      const kind = onForm && !onForm.has(ref) ? 'readOnly' : kindOf(def)
      const person = toPerson(v)
      if (person && typeof v === 'object') return [{ ref, name: def.name, value: person.name, person, kind, raw: person.unique }]
      if (typeof v === 'object') return []
      const text = def.type === 'dateTime' ? new Date(v).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' }) : String(v)
      return [{ ref, name: def.name, value: text, kind, raw: String(v) }]
    })
    const allowed = Object.fromEntries([...own].filter(([, t]) => t.allowed.length > 0).map(([ref, t]) => [ref, t.allowed]))
    return {
      ...base,
      url: w._links?.html?.href ?? `https://dev.azure.com/${enc(org)}/${enc(base.project)}/_workitems/edit/${id}`,
      texts,
      ...(f['Microsoft.VSTS.Common.Severity'] && { severity: String(f['Microsoft.VSTS.Common.Severity']) }),
      allowed,
      ...(effort && { effortField: { ref: effort, name: known.get(effort)?.name ?? 'Effort' } }),
      fields: shown,
      ...(Number.isFinite(parentId) && { parentRef: ref(parentId) }),
      children: childIds.filter(Number.isFinite).map(ref),
      related: relatedLinks.map((r) => ({ ...ref(idOf(r.url)), label: r.attributes?.name ?? 'Related' })),
      dev: rels.filter((r) => r.rel === 'ArtifactLink').map((r) => devLink(r, org, base.project)),
      attachments: rels
        .filter((r) => r.rel === 'AttachedFile')
        .map((r) => ({ id: String(r.url).split('/').pop() ?? r.url, name: r.attributes?.name ?? 'File', size: r.attributes?.resourceSize, url: r.url })),
      comments: Number(f['System.CommentCount'] ?? 0)
    }
  }

  /** What a development link points at, and its status: a pull request's, a commit's message. */
  async function development(links: DevLink[]): Promise<Record<string, DevStatus>> {
    const out: Record<string, DevStatus> = {}
    await each(links, async (l) => {
      const [project, repo, id] = gitParts(l.artifact)
      if (!project || !repo || !id) return
      if (l.kind === 'pr') {
        const pr = await get(`/${enc(project)}/_apis/git/repositories/${enc(repo)}/pullrequests/${enc(id)}`).catch(() => null)
        if (pr) out[l.artifact] = { title: pr.title, status: pr.isDraft && pr.status === 'active' ? 'draft' : pr.status }
      } else if (l.kind === 'commit') {
        const commit = await get(`/${enc(project)}/_apis/git/repositories/${enc(repo)}/commits/${enc(id)}`).catch(() => null)
        if (commit) out[l.artifact] = { title: String(commit.comment ?? '').split('\n')[0] }
      }
    })
    return out
  }

  async function comments(item: WorkItem, next?: string): Promise<{ comments: Comment[]; next?: string }> {
    // A Markdown comment comes as Azure DevOps draws it too (`renderedText`), its mentions as HTML's.
    const page = await get(`/${enc(item.project)}/_apis/wit/workItems/${item.id}/comments?$top=50&order=desc&$expand=renderedText${next ? `&continuationToken=${enc(next)}` : ''}`, {
      version: COMMENTS
    })
    const list: any[] = page.comments ?? []
    return {
      comments: list.filter((c) => !c.isDeleted).map((c) => ({ id: c.id, who: toPerson(c.createdBy), at: c.createdDate, ...(c.modifiedDate && c.modifiedDate !== c.createdDate && { edited: c.modifiedDate }), html: (c.format === 'markdown' && c.renderedText) || c.text || '' })),
      ...(page.continuationToken && { next: String(page.continuationToken) })
    }
  }

  async function history(item: WorkItem): Promise<Change[]> {
    const known = await fields()
    const updates: any[] = []
    for (let skip = 0; skip < 2000; skip += 200) {
      const page: any[] = (await get(`/${enc(item.project)}/_apis/wit/workItems/${item.id}/updates?$top=200&$skip=${skip}`)).value ?? []
      updates.push(...page)
      if (page.length < 200) break
    }
    const said = (v: unknown) => (v === undefined || v === null || v === '' ? undefined : typeof v === 'object' ? (toPerson(v)?.name ?? undefined) : String(v))
    return updates.flatMap((u) => {
      const at = u.fields?.['System.ChangedDate']?.newValue ?? u.revisedDate
      const who = toPerson(u.revisedBy)
      return Object.entries<any>(u.fields ?? {}).flatMap(([ref, change]): Change[] => {
        if (QUIET.test(ref)) return []
        const def = known.get(ref)
        const plain = def?.type !== 'html'
        const [from, to] = [change.oldValue, change.newValue].map((v) => (v && typeof v === 'object' ? toPerson(v) : null))
        return [{ id: u.id * 1000 + Object.keys(u.fields).indexOf(ref), who, at, field: def?.name ?? ref, ...(plain && { from: said(change.oldValue), to: said(change.newValue) }), ...((from || to) && { persons: { from, to } }) }]
      })
    })
  }

  return { item, development, comments, history }
}

/** A git artifact's project, repository and the rest (a pull request's id, a commit, a branch). */
function gitParts(artifact: string): string[] {
  const at = /^vstfs:\/\/\/Git\/\w+\/(.+)$/i.exec(artifact)
  if (!at) return []
  const parts = decodeURIComponent(at[1]).split('/')
  return [parts[0], parts[1], parts.slice(2).join('/')]
}

function devLink(r: any, org: string, project: string): DevLink {
  const artifact = String(r.url)
  const label = String(r.attributes?.name ?? 'Link')
  const base = `https://dev.azure.com/${encodeURIComponent(org)}`
  const [p, repo, rest] = gitParts(artifact)
  if (/\/Git\/PullRequestId\//i.test(artifact)) return { kind: 'pr', label, artifact, name: `Pull request ${rest}`, ...(org && { url: `${base}/${p}/_git/${repo}/pullrequest/${rest}` }) }
  if (/\/Git\/Commit\//i.test(artifact)) return { kind: 'commit', label, artifact, name: rest.slice(0, 8), ...(org && { url: `${base}/${p}/_git/${repo}/commit/${rest}` }) }
  if (/\/Git\/Ref\//i.test(artifact)) {
    const branch = rest.replace(/^GB/, '')
    return { kind: 'branch', label, artifact, name: branch, ...(org && { url: `${base}/${p}/_git/${repo}?version=GB${encodeURIComponent(branch)}` }) }
  }
  const build = /\/Build\/Build\/(\d+)$/i.exec(artifact)
  if (build) return { kind: 'build', label, artifact, name: `Build ${build[1]}`, ...(org && { url: `${base}/${encodeURIComponent(project)}/_build/results?buildId=${build[1]}` }) }
  return { kind: 'other', label, artifact, name: label }
}
