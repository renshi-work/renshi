import { plainText } from './activity'
import { STATES, type ActivityItem, type Task, type TaskDetail } from './types'

/** What the pages and server.ts hand to chats and sessions: no `@renshi/app` nor the pages' packages here. */

/** A task's page in the app: what a pill of it opens. `?comment=` outlines a comment, `?todo=` a to-do. */
export const taskPath = (id: number) => `/tasks/${id}`

/** A task's number as Odoo users write it. */
export const taskKey = (id: number) => `#${id}`

/** The task an item names (`onSession`): its key is "#4812". */
export const taskIdOf = (item: { key?: string }) => {
  const n = /^#(\d+)$/.exec(item.key ?? '')?.[1]
  return n ? Number(n) : undefined
}

const section = (title: string, text?: string | false) => text && `## ${title}\n\n${text}`
const hours = (n: number) => `${Math.round(n * 100) / 100} h`
const day = (iso?: string) => iso?.slice(0, 10)

const WHO_READS = { note: 'note: the team only', message: 'message: emailed to the followers', email: 'email received' }

function commentText(a: Extract<ActivityItem, { kind: 'comment' }>) {
  return `**${a.who?.name ?? 'Someone'}** (${day(a.at)}, ${WHO_READS[a.as]}):\n${plainText(a.body)}`
}

/** One message of a task's chatter as agents read it (the read_task tool): a comment whole, a change in a line. */
export function activityText(a: ActivityItem): string {
  if (a.kind === 'comment') return commentText(a)
  const said = a.kind === 'todo-done' && a.body ? `: ${plainText(a.body)}` : ''
  return `${day(a.at)}: ${a.text}${said}`
}

/**
 * A task as it goes to a chat (dragged, Attach to chat, Start session): what the page has loaded, nothing fetched for
 * it. A row only has its own facts; the task's page gives everything on it.
 */
export function taskItem(task: Task, detail?: TaskDetail) {
  const facts = [
    `Title: ${task.title}`,
    task.project && `Project: ${task.project.name}`,
    task.customer && `Customer: ${task.customer.name}`,
    task.stage && `Stage: ${task.stage.name}`,
    `State: ${STATES[task.state]}`,
    `Assignees: ${task.assignees.map((a) => a.name).join(', ') || 'No one'}`,
    task.deadline && `Deadline: ${day(task.deadline)}`,
    task.milestone && `Milestone: ${task.milestone.name}`,
    task.tags.length > 0 && `Tags: ${task.tags.map((t) => t.name).join(', ')}`,
    task.parent && `Sub-task of: #${task.parent.id} ${task.parent.name}`,
    detail?.time && `Time: ${hours(detail.time.spent)} spent${detail.time.allocated ? ` of ${hours(detail.time.allocated)} allocated` : ''}`
  ]
  const comments = (detail?.activity ?? []).flatMap((a) => (a.kind === 'comment' ? [commentText(a)] : [])).slice(0, 10)
  const text = [
    detail?.description && section('Description', plainText(detail.description)),
    section('Facts', facts.filter(Boolean).join('\n')),
    detail && section('Waiting for', detail.waitingFor.map((t) => `- #${t.id} ${t.title} (${STATES[t.state]})`).join('\n')),
    detail && section('Sub-tasks', detail.subtaskLines.map((t) => `- #${t.id} ${t.title} (${STATES[t.state]})`).join('\n')),
    detail && section('Open to-dos', detail.todos.map((t) => `- ${t.summary ?? t.type}, due ${t.due}${t.user ? `, for ${t.user.name}` : ''}`).join('\n')),
    section('Latest comments', comments.join('\n\n')),
    detail && `Link: ${detail.url}`
  ]
  return {
    id: String(task.id),
    key: taskKey(task.id),
    title: task.title,
    kind: 'Task',
    meta: [task.stage?.name, STATES[task.state], task.assignees.map((a) => a.name).join(', ')].filter(Boolean).join(' · '),
    text: text.filter(Boolean).join('\n\n'),
    url: detail?.url,
    path: taskPath(task.id)
  }
}

/** A comment of a task as a chat's pill. It has no key: a session on it is not a session on the task. */
export const commentItem = (task: TaskDetail, comment: Extract<ActivityItem, { kind: 'comment' }>) => ({
  id: `comment:${comment.id}`,
  title: `${comment.who?.name ?? 'Someone'} on #${task.id}`,
  kind: 'Comment',
  text: `${commentText(comment)}\n\nTask: #${task.id} ${task.title}\nLink: ${task.url}`,
  url: task.url,
  path: `${taskPath(task.id)}?comment=${comment.id}`
})
