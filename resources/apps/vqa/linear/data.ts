import { fetch } from '@renshi/app'
import { format } from 'date-fns'
import { CHANGE_FIELDS, issueFields, issuePath, linear, mapIssue, NotFound, type Change, type Comment, type Issue, type IssueDetail, type Label, type Ref, type State, type TeamRef, type User } from './issue'

export * from './issue'

const gql = linear(fetch)
/** Files in Linear's texts are private: these queries get addresses that open without the key, for an hour. */
const gqlWithFiles = linear(fetch, { 'public-file-urls-expire-in': '3600' })

const FILE = /(https:\/\/uploads\.linear\.app\/[^\s?"'<>()]+)(\?signature=[\w.-]+)?/g
/** A file's address → the one that opens. */
const files = new Map<string, string>()

/** The text as Linear keeps it (it is edited, saved and handed to chats), its files' signed addresses noted for `withFiles`. */
const readText = (text: string) =>
  text.replace(FILE, (address: string, file: string) => {
    if (address !== file) files.set(file, address)
    return file
  })
/** Pages of another view (another copy of this code) show an issue this one loaded: they learn its files' addresses. */
export const knowFiles = (list: [string, string][] = []) => list.forEach(([file, address]) => files.set(file, address))
/** The text to show, its files loading. */
export const withFiles = (text: string) => text.replace(FILE, (address: string, file: string) => files.get(file) ?? address)

const ISSUE_FIELDS = issueFields()

export type Team = {
  id: string
  key: string
  name: string
  estimation: string
  estimationExtended: boolean
  states: State[]
  labels: Label[]
  members: User[]
  projects: Ref[]
}
export type Meta = { viewer: User; teams: Team[] }

export async function loadMeta(): Promise<Meta> {
  const d = await gql(`query { viewer { id name avatarUrl } teams(first: 50) { nodes { id } } }`)
  // One query per team: all teams' labels, members and projects in one query is too complex for Linear.
  const teams = await Promise.all(
    d.teams.nodes.map(async ({ id }: { id: string }) => {
      const r = await gql(
        `query($id: String!) { team(id: $id) {
          id key name issueEstimationType issueEstimationExtended
          states(first: 50) { nodes { id name type position } }
          labels(first: 150, filter: { isGroup: { eq: false } }) { nodes { id name color } }
          members(first: 100) { nodes { id name avatarUrl } }
          projects(first: 100) { nodes { id name } }
        } }`,
        { id }
      )
      return r.team
    })
  )
  return {
    viewer: d.viewer,
    teams: teams.map((t: any) => ({
      id: t.id,
      key: t.key,
      name: t.name,
      estimation: t.issueEstimationType,
      estimationExtended: t.issueEstimationExtended,
      states: [...t.states.nodes].sort((a: State, b: State) => STATE_TYPES.indexOf(a.type) - STATE_TYPES.indexOf(b.type) || a.position - b.position),
      labels: [...t.labels.nodes].sort((a: Label, b: Label) => a.name.localeCompare(b.name)),
      members: [...t.members.nodes].sort((a: User, b: User) => a.name.localeCompare(b.name)),
      projects: [...t.projects.nodes].sort((a: Ref, b: Ref) => a.name.localeCompare(b.name))
    }))
  }
}

export type Tab = 'assigned' | 'created' | 'subscribed' | 'all'

/** Issues and the moment the load started (to know which local edits are newer); `files`: what knowFiles needs. */
export type Loaded<T> = { at: number; value: T; files?: [string, string][] }

/** The workspace's teams, for the settings page. */
export async function loadTeams(): Promise<TeamRef[]> {
  const d = await gql(`query { teams(first: 50) { nodes { id key name } } }`)
  return [...d.teams.nodes].sort((a: TeamRef, b: TeamRef) => a.name.localeCompare(b.name))
}

/** `teams`: the ids picked on the settings page; none = every team. */
export async function loadIssues(tab: Tab, closed: boolean, teams: string[] = []): Promise<Loaded<Issue[]>> {
  const at = Date.now()
  const me = { isMe: { eq: true } }
  const filter: any = {}
  if (teams.length) filter.team = { id: { in: teams } }
  if (tab === 'assigned') filter.assignee = me
  if (tab === 'created') filter.creator = me
  if (tab === 'subscribed') filter.subscribers = { some: me }
  if (!closed) filter.state = { type: { nin: ['completed', 'canceled', 'duplicate'] } }
  const out: Issue[] = []
  let after: string | null = null
  do {
    const d: any = await gql(
      `query($filter: IssueFilter, $after: String) {
        issues(first: 100, after: $after, filter: $filter, orderBy: updatedAt) {
          nodes { ${ISSUE_FIELDS} } pageInfo { hasNextPage endCursor }
        }
      }`,
      { filter, after }
    )
    out.push(...d.issues.nodes.map(mapIssue))
    after = d.issues.pageInfo.hasNextPage ? d.issues.pageInfo.endCursor : null
  } while (after && out.length < 500)
  return { at, value: out }
}

const COMMENT_FIELDS = 'id body createdAt user { id name avatarUrl }'
const readComments = (list: Comment[]) => oldestFirst(list.map((c) => ({ ...c, body: readText(c.body) })))
const oldestFirst = <T extends { createdAt: string }>(list: T[]) => [...list].sort((a, b) => a.createdAt.localeCompare(b.createdAt))

/** The answer about one item; undefined when Linear does not have it, or the user may not see it. */
const unlessMissing = (err: unknown): undefined => {
  if (!(err instanceof NotFound)) throw err
}

/** Undefined when there is no such issue for this user. */
export async function loadIssue(id: string): Promise<Loaded<IssueDetail> | undefined> {
  const at = Date.now()
  const d = await gqlWithFiles(
    `query($id: String!) { issue(id: $id) {
      ${ISSUE_FIELDS} description creator { id name avatarUrl }
      comments(first: 100) { nodes { ${COMMENT_FIELDS} } }
      history(first: 50) { nodes { ${CHANGE_FIELDS} } }
    } }`,
    { id }
  ).catch(unlessMissing)
  const i = d?.issue
  if (!i) return undefined
  const value: IssueDetail = {
    ...mapIssue(i),
    description: i.description && readText(i.description),
    creator: i.creator ?? null,
    comments: readComments(i.comments.nodes),
    // The page's activity tells these changes only.
    history: oldestFirst(i.history.nodes.filter((c: Change) => c.toState || c.toAssignee || c.fromAssignee))
  }
  const texts = [value.description ?? '', ...value.comments.map((c) => c.body)].join('\n')
  return { at, value, files: [...files].filter(([file]) => texts.includes(file)) }
}

export type ProjectUpdate = {
  id: string
  body: string
  health: 'onTrack' | 'atRisk' | 'offTrack'
  url: string
  createdAt: string
  user: User | null
  project: Ref & { progress: number; targetDate: string | null }
  comments: Comment[]
}

/** Undefined when there is no such update for this user. */
export async function loadUpdate(id: string): Promise<ProjectUpdate | undefined> {
  const d = await gqlWithFiles(
    `query($id: String!) { projectUpdate(id: $id) {
      id body health url createdAt user { id name avatarUrl } project { id name progress targetDate }
      comments(first: 100) { nodes { ${COMMENT_FIELDS} } }
    } }`,
    { id }
  ).catch(unlessMissing)
  const u = d?.projectUpdate
  return u ? { ...u, body: readText(u.body), comments: readComments(u.comments.nodes) } : undefined
}

export type IssueInput = Partial<{
  title: string
  description: string
  stateId: string
  priority: number
  assigneeId: string | null
  labelIds: string[]
  projectId: string | null
  estimate: number | null
  dueDate: string | null
}>

/** Saves and returns the issue as Linear now has it. */
export async function updateIssue(id: string, input: IssueInput): Promise<Partial<IssueDetail>> {
  const d = await gql(
    `mutation($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success issue { ${ISSUE_FIELDS} description } } }`,
    { id, input }
  )
  if (!d.issueUpdate.success) throw new Error('Linear refused the update')
  return mapIssue(d.issueUpdate.issue)
}

export async function addComment(issueId: string, body: string) {
  const d = await gql(`mutation($input: CommentCreateInput!) { commentCreate(input: $input) { success } }`, { input: { issueId, body } })
  if (!d.commentCreate.success) throw new Error('Linear refused the comment')
}

/** What an edit changes on screen before Linear answers. */
export function previewEdit(issue: Issue, input: IssueInput, meta: Meta | null): Partial<IssueDetail> {
  const team = meta?.teams.find((t) => t.id === issue.team.id)
  const p: Partial<IssueDetail> = {}
  if (input.title !== undefined) p.title = input.title
  if (input.description !== undefined) p.description = input.description
  if (input.priority !== undefined) p.priority = input.priority
  if (input.estimate !== undefined) p.estimate = input.estimate
  if (input.dueDate !== undefined) p.dueDate = input.dueDate
  if (input.stateId) p.state = team?.states.find((s) => s.id === input.stateId) ?? issue.state
  if (input.assigneeId !== undefined) p.assignee = input.assigneeId ? team?.members.find((m) => m.id === input.assigneeId) ?? null : null
  if (input.projectId !== undefined) p.project = input.projectId ? team?.projects.find((x) => x.id === input.projectId) ?? null : null
  if (input.labelIds) p.labels = (team?.labels ?? issue.labels).filter((l) => input.labelIds!.includes(l.id))
  return p
}

export const STATE_TYPES = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled', 'duplicate']

/** Linear's order: Urgent first, No priority last. */
export const priorityRank = (p: number) => (p === 0 ? 5 : p)

export function estimateScale(team?: Team): number[] {
  switch (team?.estimation) {
    case 'exponential':
      return team.estimationExtended ? [1, 2, 4, 8, 16, 32, 64] : [1, 2, 4, 8, 16]
    case 'fibonacci':
      return team.estimationExtended ? [1, 2, 3, 5, 8, 13, 21] : [1, 2, 3, 5, 8]
    case 'linear':
      return team.estimationExtended ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5]
    case 'tShirt':
      return team.estimationExtended ? [1, 2, 3, 5, 8, 13, 21] : [1, 2, 3, 5, 8]
    default:
      return []
  }
}

export const initials = (name?: string) =>
  (name ?? '?')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

/** One comment of an issue as it goes to a chat. */
export function commentItem(issue: Issue, comment: Comment) {
  const who = comment.user?.name ?? 'Someone'
  return {
    title: `Comment on ${issue.identifier}`,
    kind: 'Comment',
    meta: `${who} · ${format(new Date(comment.createdAt), 'MMM d')}`,
    text: `${comment.body.trim()}\n\n${who} on ${issue.identifier} (${issue.title}), ${format(new Date(comment.createdAt), 'yyyy-MM-dd')}.\nLink: ${issue.url}`,
    url: issue.url,
    path: `${issuePath(issue)}?comment=${comment.id}`
  }
}
