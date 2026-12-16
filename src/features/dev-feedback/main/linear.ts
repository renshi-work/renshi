import { KEY_REFUSED, type LinearIssue, type LinearLabelGroup, type LinearOptions, type LinearOptionsResult, type LinearTicket } from '../shared'

/**
 * Tickets in Linear from the feedback widget: what the form offers, and the ticket itself. Plain Node: the requests, the
 * key and the files come through `LinearDeps`. A personal API key on purpose, so the ticket (and its delegation to an
 * agent) is made by the person who pushed it: an agent may take work only from people it knows.
 */

const API = 'https://api.linear.app/graphql'
const TEAM = 'DUC'
/** The project every ticket goes to, and the label it starts with; left out when Linear has none of that name. */
const PROJECT = 'Desktop app'
const LABEL = 'Desktop app'
/** Accounts of automations that take a member's seat: their mailboxes are there. Not people to assign work to. */
const ROBOT_MAILBOX = '@agentmail.to'

export interface LinearDeps {
  fetch(url: string, init: { method: string; headers: Record<string, string>; body: string | Uint8Array; signal: AbortSignal }): Promise<Response>
  key: { get(): string | undefined; set(key: string): void }
  /** The bytes of a note's screenshot; undefined when the file is gone. */
  readScreenshot(path: string): Promise<Uint8Array | undefined>
  /** "rc at 1a2b3c4": what the running app was built from. */
  revision(): Promise<string | undefined>
}

/** Linear refuses the API key (revoked, mistyped). */
class KeyRefused extends Error {}

type LinearError = { message: string; extensions?: { type?: string; code?: string; userPresentableMessage?: string } }

async function send(deps: LinearDeps, url: string, init: { method: string; headers: Record<string, string>; body: string | Uint8Array }): Promise<Response> {
  try {
    return await deps.fetch(url, { ...init, signal: AbortSignal.timeout(30_000) })
  } catch {
    throw new Error('Linear did not answer.')
  }
}

async function query<T>(deps: LinearDeps, key: string, text: string, variables: Record<string, unknown>): Promise<T> {
  const response = await send(deps, API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: key },
    body: JSON.stringify({ query: text, variables })
  })
  if (response.status === 401) throw new KeyRefused(KEY_REFUSED)
  const answer = (await response.json().catch(() => null)) as { data?: T; errors?: LinearError[] } | null
  const error = answer?.errors?.[0]
  if (error) {
    const { type, code, userPresentableMessage } = error.extensions ?? {}
    if (type === 'authentication error' || code === 'AUTHENTICATION_ERROR') throw new KeyRefused(KEY_REFUSED)
    throw new Error(`Linear: ${userPresentableMessage ?? error.message}`)
  }
  if (!response.ok || !answer?.data) throw new Error(`Linear answered with an error (${response.status}).`)
  return answer.data
}

export const OPTIONS_QUERY = `query FeedbackOptions($team: String!) {
  viewer { id }
  teams(filter: { key: { eq: $team } }) { nodes { id members(first: 100) { nodes { id name email active app } } } }
  users(first: 50, filter: { app: { eq: true }, active: { eq: true } }) { nodes { id name createdAt isAssignable supportsAgentSessions } }
  issueLabels(first: 250, filter: { or: [{ team: { null: true } }, { team: { key: { eq: $team } } }] }) {
    nodes { id name color isGroup groupType parent { id } retiredBy { id } }
  }
}`

type LabelNode = { id: string; name: string; color: string; isGroup: boolean; groupType: string | null; parent: { id: string } | null; retiredBy: { id: string } | null }
type OptionsAnswer = {
  viewer: { id: string }
  teams: { nodes: { id: string; members: { nodes: { id: string; name: string; email: string; active: boolean; app: boolean }[] } }[] }
  users: { nodes: { id: string; name: string; createdAt: string; isAssignable: boolean; supportsAgentSessions: boolean }[] }
  issueLabels: { nodes: LabelNode[] }
}

/** The groups with their labels, the largest group first, then the labels in no group. */
function labelGroups(all: LabelNode[]): LinearLabelGroup[] {
  const usable = all.filter((label) => !label.retiredBy)
  const labelsOf = (parent: string | undefined) =>
    usable
      .filter((label) => !label.isGroup && label.parent?.id === parent)
      .map(({ id, name, color }) => ({ id, name, color }))
      .sort((a, b) => a.name.localeCompare(b.name))
  const groups = usable
    .filter((label) => label.isGroup)
    // A group without a type behaves as singleSelect (Linear's schema).
    .map((group): LinearLabelGroup => ({ id: group.id, name: group.name, single: group.groupType !== 'multiSelect', labels: labelsOf(group.id) }))
    .sort((a, b) => b.labels.length - a.labels.length)
  return [...groups, { id: 'none', single: false, labels: labelsOf(undefined) }].filter((group) => group.labels.length)
}

async function readOptions(deps: LinearDeps, key: string): Promise<LinearOptions> {
  const { viewer, teams, users, issueLabels } = await query<OptionsAnswer>(deps, key, OPTIONS_QUERY, { team: TEAM })
  const team = teams.nodes[0]
  if (!team) throw new Error(`Your Linear account has no team ${TEAM}.`)
  // The agent installed last comes first: it is the one tickets go to.
  const agents = users.nodes
    .filter((user) => user.isAssignable && user.supportsAgentSessions)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(({ id, name }) => ({ id, name, agent: true, you: false }))
  const people = team.members.nodes
    .filter((user) => user.active && !user.app && !user.email.endsWith(ROBOT_MAILBOX))
    .map(({ id, name }) => ({ id, name, agent: false, you: id === viewer.id }))
    .sort((a, b) => Number(b.you) - Number(a.you) || a.name.localeCompare(b.name))
  const groups = labelGroups(issueLabels.nodes)
  const label = groups.flatMap((group) => group.labels).find(({ name }) => name === LABEL)
  return { assignees: [...agents, ...people], labelGroups: groups, assigneeId: agents[0]?.id ?? viewer.id, labelIds: label ? [label.id] : [] }
}

const optionsOr = async (read: Promise<LinearOptions>): Promise<LinearOptionsResult> => {
  try {
    return { options: await read }
  } catch (err) {
    if (err instanceof KeyRefused) return { key: 'refused' }
    throw err
  }
}

export async function linearOptions(deps: LinearDeps): Promise<LinearOptionsResult> {
  const key = deps.key.get()
  return key ? optionsOr(readOptions(deps, key)) : { key: 'missing' }
}

export async function linearConnect(deps: LinearDeps, typed: string): Promise<LinearOptionsResult> {
  const key = typed.trim()
  // A header takes no other character: the request itself would fail, with the key in its error.
  if (!/^[\x21-\x7e]+$/.test(key)) return { key: 'refused' }
  const result = await optionsOr(readOptions(deps, key))
  if ('options' in result) deps.key.set(key)
  return result
}

export const TARGET_QUERY = `query FeedbackTarget($team: String!, $project: String!) {
  viewer { id }
  teams(filter: { key: { eq: $team } }) { nodes { id projects(first: 1, filter: { name: { eq: $project } }) { nodes { id } } } }
}`
export const UPLOAD_MUTATION = `mutation FeedbackUpload($contentType: String!, $filename: String!, $size: Int!) {
  fileUpload(contentType: $contentType, filename: $filename, size: $size) { uploadFile { uploadUrl assetUrl headers { key value } } }
}`
export const CREATE_MUTATION = `mutation FeedbackCreate($input: IssueCreateInput!) { issueCreate(input: $input) { issue { identifier url } } }`
export const ISSUE_QUERY = `query FeedbackIssue($id: String!) { issue(id: $id) { identifier url } }`

/** Uploads a PNG to Linear's storage and returns its address there. */
async function upload(deps: LinearDeps, key: string, filename: string, png: Uint8Array): Promise<string> {
  const contentType = 'image/png'
  type Answer = { fileUpload: { uploadFile: { uploadUrl: string; assetUrl: string; headers: { key: string; value: string }[] } | null } }
  const { uploadFile } = (await query<Answer>(deps, key, UPLOAD_MUTATION, { contentType, filename, size: png.byteLength })).fileUpload
  if (!uploadFile) throw new Error('Linear did not take the screenshot.')
  const headers = {
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=31536000',
    ...Object.fromEntries(uploadFile.headers.map((header) => [header.key, header.value]))
  }
  const response = await send(deps, uploadFile.uploadUrl, { method: 'PUT', headers, body: png })
  if (!response.ok) throw new Error(`Linear did not take the screenshot (${response.status}).`)
  return uploadFile.assetUrl
}

/** The ticket's text: each note with its picture, then what the agent needs to find the place, folded. */
export function ticketDescription(notes: (LinearTicket['notes'][number] & { image?: string })[], revision?: string): string {
  const many = notes.length > 1
  const written = notes.map(({ feedback, image }, index) => [`${many ? `**${index + 1}.** ` : ''}${feedback}`, ...(image ? [`![Screenshot ${index + 1}](${image})`] : [])].join('\n\n'))
  const details = notes.map(({ details }, index) => [...(many ? [`Note ${index + 1}`] : []), ...details].join('\n'))
  // Text of the page can hold a fence of its own.
  const facts = [...details, ...(revision ? [`Seen on ${revision}`] : [])].join('\n\n').replaceAll('```', "'''")
  return [...written, '>>> Details for the agent', `\`\`\`text\n${facts}\n\`\`\``, '>>>'].join('\n\n')
}

export async function linearPush(deps: LinearDeps, ticket: LinearTicket): Promise<LinearIssue> {
  const key = deps.key.get()
  if (!key) throw new Error('Connect Linear first.')
  type Target = { viewer: { id: string }; teams: { nodes: { id: string; projects: { nodes: { id: string }[] } }[] } }
  const { viewer, teams } = await query<Target>(deps, key, TARGET_QUERY, { team: TEAM, project: PROJECT })
  const team = teams.nodes[0]
  if (!team) throw new Error(`Your Linear account has no team ${TEAM}.`)

  const notes = await Promise.all(
    ticket.notes.map(async (note, index) => {
      const png = note.screenshot ? await deps.readScreenshot(note.screenshot) : undefined
      return png ? { ...note, image: await upload(deps, key, `note-${index + 1}.png`, png) } : note
    })
  )
  const { assignee } = ticket
  const input = {
    id: ticket.id,
    teamId: team.id,
    title: ticket.title,
    description: ticketDescription(notes, await deps.revision()),
    priority: ticket.priority,
    labelIds: ticket.labelIds,
    projectId: team.projects.nodes[0]?.id,
    // The person who pushes stays responsible for what an agent does.
    assigneeId: assignee?.agent ? viewer.id : (assignee?.id ?? null),
    ...(assignee?.agent ? { delegateId: assignee.id } : {})
  }
  try {
    const { issue } = (await query<{ issueCreate: { issue: LinearIssue | null } }>(deps, key, CREATE_MUTATION, { input })).issueCreate
    if (!issue) throw new Error('Linear did not create the ticket.')
    return issue
  } catch (err) {
    // It may exist all the same: an answer lost on the way, or a try after one.
    const made = await query<{ issue: LinearIssue | null }>(deps, key, ISSUE_QUERY, { id: ticket.id }).catch(() => null)
    if (made?.issue) return made.issue
    throw err
  }
}
