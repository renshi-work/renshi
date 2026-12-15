/**
 * What the pages and server.ts share: Linear's API, an issue's shape, and an issue as it goes to a chat.
 * server.ts runs without `@renshi/app` and the pages' packages, so nothing is imported here.
 */

const ENDPOINT = 'https://api.linear.app/graphql'

/** Linear has no such thing, or the key's user may not see it: "Entity not found: Issue". */
export class NotFound extends Error {}
const isNotFound = (e: any) => /entity not found|could not find referenced/i.test(`${e.message} ${e.extensions?.userPresentableMessage}`)

/** Linear's API, through the pages' fetch or server.ts's. */
export const linear = (fetch: (input: string | URL, init?: RequestInit) => Promise<Response>, extra: Record<string, string> = {}) => async (query: string, variables?: Record<string, unknown>): Promise<any> => {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    // The installation's own key, filled in by Renshi.
    headers: { 'Content-Type': 'application/json', Authorization: '{{LINEAR_API_KEY}}', ...extra },
    body: JSON.stringify({ query, variables })
  })
  const json = await res.json().catch(() => null)
  if (!res.ok || !json || json.errors) {
    const msg = json?.errors?.map((e: any) => e.message).join('; ') ?? (json ? JSON.stringify(json) : 'HTTP ' + res.status)
    throw new (json?.errors?.some(isNotFound) ? NotFound : Error)('Linear: ' + msg)
  }
  return json.data
}

export type User = { id: string; name: string; avatarUrl?: string | null }
export type Ref = { id: string; name: string }
export type State = { id: string; name: string; type: string; position: number }
export type Label = { id: string; name: string; color: string }
export type TeamRef = { id: string; key: string; name: string }

export type Issue = {
  id: string
  identifier: string
  title: string
  url: string
  priority: number
  estimate: number | null
  dueDate: string | null
  createdAt: string
  updatedAt: string
  state: State
  assignee: User | null
  team: { id: string; key: string; name: string }
  project: Ref | null
  labels: Label[]
}

export type Comment = { id: string; body: string; createdAt: string; user: User | null }
/** A change of status or assignee, in an issue's activity. */
export type Change = {
  id: string
  createdAt: string
  actor: User | null
  fromState: Ref | null
  toState: Ref | null
  fromAssignee: Ref | null
  toAssignee: Ref | null
}
export type IssueDetail = Issue & {
  description: string | null
  creator: User | null
  comments: Comment[]
  history: Change[]
}

/** `labels`: how many at most; a query of many issues costs less with few. */
export const issueFields = (labels = 50) => `id identifier title url priority estimate dueDate createdAt updatedAt
  state { id name type position } assignee { id name avatarUrl } team { id key name } project { id name }
  labels(first: ${labels}) { nodes { id name color } }`

export const CHANGE_FIELDS = `id createdAt actor { id name avatarUrl }
  fromState { id name } toState { id name } fromAssignee { id name } toAssignee { id name }`

export const mapIssue = (i: any): Issue => ({ ...i, labels: i.labels.nodes })

export const PRIORITIES = [
  { value: 0, label: 'No priority' },
  { value: 1, label: 'Urgent' },
  { value: 2, label: 'High' },
  { value: 3, label: 'Medium' },
  { value: 4, label: 'Low' }
]

/** An issue's page in the app: what a pill of it opens. */
export const issuePath = (issue: Issue) => `/issues/${issue.identifier}`

const priorityLabel = (issue: Issue) => (issue.priority ? PRIORITIES.find((p) => p.value === issue.priority)?.label : undefined)

/**
 * An issue as it goes to a chat (dragged, Attach to chat, Start session): what the page has loaded, nothing
 * fetched for it. A row has no description or comments; the issue's page has both.
 */
export function issueItem(issue: Issue & Partial<Pick<IssueDetail, 'description' | 'comments'>>) {
  const facts = [
    `Title: ${issue.title}`,
    `Status: ${issue.state.name}`,
    `Priority: ${priorityLabel(issue) ?? 'No priority'}`,
    `Assignee: ${issue.assignee?.name ?? 'Unassigned'}`,
    issue.labels.length > 0 && `Labels: ${issue.labels.map((l) => l.name).join(', ')}`,
    issue.project && `Project: ${issue.project.name}`,
    issue.dueDate && `Due: ${issue.dueDate}`
  ].filter(Boolean)
  const comments = (issue.comments ?? []).map((c) => `**${c.user?.name ?? 'Someone'}** (${c.createdAt.slice(0, 10)}):\n${c.body.trim()}`)
  // The description first: it is what the pill's card shows.
  const text = [
    issue.description?.trim(),
    facts.join('\n'),
    comments.length > 0 && `## Comments\n\n${comments.join('\n\n')}`,
    `Link: ${issue.url}`
  ]
    .filter(Boolean)
    .join('\n\n')
  return {
    id: issue.id,
    key: issue.identifier,
    title: issue.title,
    kind: 'Issue',
    meta: [issue.state.name, priorityLabel(issue), issue.assignee?.name].filter(Boolean).join(' · '),
    text,
    url: issue.url,
    path: issuePath(issue)
  }
}
