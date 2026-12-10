import { issueFields, issueItem, issuePath, mapIssue } from './issue'

/** Linear's inbox as Renshi's notifications: what server.ts's check reads, and how each entry is told. */

const COMMENT = 'id body url createdAt user { id name }'

/** One entry per group of related activity, its latest. `about`: the id of what it is about. */
export const INBOX = `query($after: String) { inboxNotifications(first: 50, after: $after) {
  pageInfo { hasNextPage endCursor }
  nodes {
    id type category createdAt readAt snoozedUntilAt unsnoozedAt
    actor { id name } botActor { name userDisplayName } externalUserActor { name }
    ... on IssueNotification {
      about: issueId comment { ${COMMENT} }
      issue { ${issueFields(10)} description history(first: 10) { nodes { id createdAt actorId fromAssigneeId toAssigneeId toState { name } } } }
    }
    ... on ProjectNotification {
      about: projectId comment { ${COMMENT} } project { name url } document { id title url }
      projectUpdate { id body shortSummary url }
    }
    ... on InitiativeNotification {
      about: initiativeId comment { ${COMMENT} } initiative { name url } document { id title url }
      initiativeUpdate { id body url }
    }
    ... on DocumentNotification { about: documentId }
    ... on PullRequestNotification { about: pullRequestId }
    ... on PostNotification { about: postId }
    ... on AgentSessionNotification { about: agentSessionId }
    ... on CustomerNotification { about: customerId customer { name url } }
    ... on CustomerNeedNotification {
      about: customerNeedId customerNeed { body url customer { name } }
      relatedIssue { identifier title url } relatedProject { name url }
    }
    ... on ProductAnnouncementNotification { productAnnouncement { title } }
    ... on WorkflowDefinitionNotification { workflowDefinition { name } }
  }
} }`

/** A document's notification carries its id only. */
export const DOCUMENTS = `query($ids: [ID!]) { documents(first: 50, filter: { id: { in: $ids } }) { nodes { id title url } } }`

export const notificationKinds = {
  mention: { label: 'Mentions', icon: 'at-sign' },
  assigned: { label: 'Assignments', icon: 'user' },
  comment: { label: 'Comments', icon: 'message-circle' },
  status: { label: 'Status changes', icon: 'circle-dot', banner: false, sound: false },
  update: { label: 'Project updates', icon: 'megaphone', banner: false, sound: false, quick: [] }
}
type Kind = keyof typeof notificationKinds

/**
 * Linear's notification types, named <thing><event> (issueNewComment, projectUpdateMention…), by what they end
 * with: the kind, and what happened ("@" = who did it). The first that matches wins.
 */
const EVENTS: [RegExp, Kind, string][] = [
  [/Mention$/, 'mention', '@ mentioned you'],
  [/CommentReaction$/, 'comment', '@ reacted to your comment'],
  [/UpdateReaction$/, 'comment', '@ reacted to your update'],
  [/Reaction$/, 'comment', '@ reacted'],
  [/ThreadResolved$/, 'comment', '@ resolved a thread'],
  [/(NewComment|Commented)$/, 'comment', '@ commented'],

  [/UnassignedFromYou$/, 'assigned', '@ unassigned you'],
  [/AssignedToYou$/, 'assigned', '@ assigned this to you'],
  [/AddedAsLead$/, 'assigned', '@ made you the lead'],
  [/AddedAsMember$/, 'assigned', '@ added you as a member'],
  [/AddedAsOwner$/, 'assigned', '@ made you the owner'],
  [/RemovedAsOwner$/, 'assigned', 'You are no longer the owner'],
  [/Review(Re)?requested$/i, 'assigned', '@ asked for your review'],
  [/^triageResponsibility/, 'assigned', 'New in triage, and you are responsible'],
  [/Reminder$/, 'assigned', 'Your reminder'],
  [/^issueDue$/, 'assigned', 'The due date is close or past'],
  [/SlaBreached$/, 'assigned', 'The SLA was missed'],
  [/SlaHighRisk$/, 'assigned', 'The SLA is about to be missed'],

  [/StatusChanged/, 'status', '@ changed the status'],
  [/^issueCreated$/, 'status', '@ created this issue'],
  [/^issueReopened$/, 'status', '@ reopened this'],
  [/^issueAddedToTriage$/, 'status', 'New in triage'],
  [/^issueAddedToView$/, 'status', 'Added to a view you follow'],
  [/PriorityUrgent$/, 'status', '@ made this urgent'],
  [/^issueBlocking$/, 'status', 'This is blocking another issue'],
  [/^issueUnblocked$/, 'status', 'This is no longer blocked'],
  [/^pullRequestApproved$/, 'status', '@ approved it'],
  [/^pullRequestChangesRequested$/, 'status', '@ asked for changes'],
  [/^pullRequestChecksFailed$/, 'status', 'Its checks failed'],
  [/^pullRequestRemovedFromMergeQueue$/, 'status', 'Removed from the merge queue'],
  [/Unsubscribed$/, 'status', '@ unsubscribed you'],
  [/Subscribed$/, 'status', '@ subscribed you'],

  [/^projectUpdateCreated$/, 'update', '@ posted a project update'],
  [/UpdateCreated$/, 'update', '@ posted an update'],
  [/UpdatePrompt$/, 'update', 'It is time to post an update'],
  [/^documentContentChange$/, 'update', '@ edited this document'],
  [/ContentChange$/, 'update', '@ edited the description'],
  [/SharedWithYou$/, 'update', '@ shared this with you'],
  [/RoleChanged$/, 'update', '@ changed your access'],
  [/^customerNeedCreated$/, 'update', '@ added a customer request'],
  [/^customerNeedResolved$/, 'update', 'The customer request is resolved'],
  [/MarkedAsImportant$/, 'update', '@ marked the customer request as important'],
  [/^feedSummaryGenerated$/, 'update', 'Your summary is ready'],
  [/^oauthClientApprovalCreated$/, 'update', '@ asks to approve an app'],
  [/^system$/, 'update', 'A message from Linear'],
  [/Created$/, 'update', '@ created this'],
  [/Deleted$/, 'update', '@ deleted this'],
  [/Moved$/, 'update', '@ moved this'],
  [/Restored$/, 'update', '@ restored this']
]

/** A type Linear adds later: by its category. */
const CATEGORIES: Record<string, [Kind, string]> = {
  mentions: ['mention', '@ mentioned you'],
  assignments: ['assigned', '@ changed who this is assigned to'],
  reviews: ['assigned', 'News about a review'],
  reminders: ['assigned', 'Your reminder'],
  commentsAndReplies: ['comment', '@ commented'],
  reactions: ['comment', '@ reacted'],
  statusChanges: ['status', '@ changed the status'],
  triage: ['status', 'News in triage']
}

function eventOf(type: string, category: string): [Kind, string] {
  const event = EVENTS.find(([pattern]) => pattern.test(type))
  return event ? [event[1], event[2]] : (CATEGORIES[category] ?? ['update', 'Something changed'])
}

/** Markdown as one line of words, its headings left out. */
function plain(markdown: string | null | undefined): string {
  const text = (markdown ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*#{1,6} .*$/gm, ' ')
    .replace(/^\s*(>|[-*+]|\d+\.|\+\+\+)\s+/gm, '')
    .replace(/\*\*|__|~~|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > 200 ? `${text.slice(0, 199).trimEnd()}…` : text
}

type Change = { id: string; createdAt: string; actorId: string | null; fromAssigneeId: string | null; toAssigneeId: string | null; toState: { name: string } | null }

/** The line of the issue's activity a notification is about: the same person's closest change. */
function changeOf(n: any, kind: Kind): Change | undefined {
  const at = Date.parse(n.createdAt)
  const away = (c: Change) => Math.abs(Date.parse(c.createdAt) - at)
  return (n.issue?.history.nodes as Change[] | undefined)
    ?.filter((c) => (kind === 'status' ? c.toState : c.toAssigneeId || c.fromAssigneeId) && (!n.actor || c.actorId === n.actor.id) && away(c) < 3600_000)
    .sort((a, b) => away(a) - away(b))[0]
}

/** What server.ts needs to change it in Linear. */
export type Data = {
  /** The notifications naming its groups in Linear. */
  groups: string[]
  /** Back from a snooze. */
  returned: boolean
}

export function notification(n: any, documents: Map<string, { title: string; url: string }>) {
  const [kind, event] = eventOf(n.type, n.category)
  const who = n.actor?.name ?? n.botActor?.userDisplayName ?? n.botActor?.name ?? n.externalUserActor?.name ?? 'Linear'
  const issue = n.issue && mapIssue(n.issue)
  const update = n.projectUpdate ?? n.initiativeUpdate
  const change = /StatusChanged|AssignedToYou|UnassignedFromYou/.test(n.type) ? changeOf(n, kind) : undefined
  const document = n.document ?? documents.get(n.about)
  const about = update ? (n.project ?? n.initiative) : (document ?? n.project ?? n.initiative ?? n.relatedIssue ?? n.relatedProject ?? n.customer)

  const happened = (kind === 'status' && change?.toState ? `@ moved this to ${change.toState.name}` : event).replace('@', () => who)
  const body = n.comment?.body ?? (/UpdateCreated$/.test(n.type) ? update?.shortSummary || update?.body : /^customerNeed/.test(n.type) ? n.customerNeed?.body : '')
  // "Maya mentioned you: can you…", without the "@you" it starts with.
  const said = plain(kind === 'mention' ? body.replace(/^\s*@[\w.-]+[,:]?\s+/, '') : body)

  // A snoozed one is news again when it comes back, whatever was read before.
  const now = Date.now()
  const back = Math.max(0, ...[n.unsnoozedAt, n.snoozedUntilAt].map((d) => (d ? Date.parse(d) : 0)).filter((d) => d <= now))
  return {
    id: String(update?.id ?? n.document?.id ?? n.about ?? n.id),
    kind,
    key: issue?.identifier ?? n.relatedIssue?.identifier,
    title: issue?.title ?? about?.title ?? about?.name ?? n.customerNeed?.customer?.name ?? n.productAnnouncement?.title ?? n.workflowDefinition?.name ?? THINGS.find(([pattern]) => pattern.test(n.type))?.[1] ?? 'Linear',
    text: said ? `${happened}: ${said}` : happened,
    page: issue ? issuePath(issue) + query(n.comment, change) : n.projectUpdate ? `/updates/${n.projectUpdate.id}${query(n.comment)}` : undefined,
    url: n.comment?.url ?? issue?.url ?? update?.url ?? about?.url ?? n.customerNeed?.url ?? 'https://linear.app/inbox',
    item: issue && issueItem({ ...issue, comments: n.comment ? [n.comment] : [] }),
    at: Math.max(Date.parse(n.createdAt), back),
    read: !!n.readAt && Date.parse(n.readAt) >= back,
    data: { groups: [n.id], returned: back > 0 } as Data
  }
}

const query = (comment: { id: string } | null | undefined, change?: Change) => (comment ? `?comment=${comment.id}` : change ? `?activity=${change.id}` : '')

/** What it is about, when Linear does not say its name. */
const THINGS: [RegExp, string][] = [
  [/^pullRequest/, 'Pull request'],
  [/^document/, 'Document'],
  [/^agent/, 'Agent conversation'],
  [/^teamUpdate/, 'Team update'],
  [/^feed/, 'Feed'],
  [/^oauth/, 'App approval']
]

/** One row per thing: should Linear hold several groups about it, the latest shows and what the user does covers them all. */
export function merged(list: ReturnType<typeof notification>[]) {
  const rows = new Map<string, (typeof list)[number]>()
  for (const n of list) {
    const other = rows.get(n.id)
    if (!other) {
      rows.set(n.id, n)
      continue
    }
    const latest = n.at > other.at ? n : other
    rows.set(n.id, {
      ...latest,
      read: n.read && other.read,
      data: { groups: [...other.data.groups, ...n.data.groups], returned: n.data.returned || other.data.returned }
    })
  }
  return [...rows.values()]
}
