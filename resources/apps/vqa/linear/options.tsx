import { BoxIcon, CircleIcon } from 'lucide-react'
import { estimateScale, PRIORITIES, type Issue, type IssueInput, type Meta } from './data'
import { PriorityIcon, StateIcon, UserAvatar, type Option } from './parts'

export type Kind = 'status' | 'priority' | 'assignee' | 'labels' | 'project' | 'estimate'

export const NONE = '__none'

/** The choices of each property for one issue (its team's states, members, labels, projects). */
export function issueOptions(issue: Issue, meta: Meta | null) {
  const team = meta?.teams.find((t) => t.id === issue.team.id)
  const status: Option[] = (team?.states ?? [issue.state]).map((s) => ({ value: s.id, label: s.name, icon: <StateIcon type={s.type} /> }))
  const priority: Option[] = [1, 2, 3, 4, 0].map((p) => ({ value: String(p), label: PRIORITIES[p].label, icon: <PriorityIcon priority={p} /> }))
  const assignee: Option[] = [
    { value: NONE, label: 'No assignee', icon: <UserAvatar user={null} /> },
    ...(team?.members ?? (issue.assignee ? [issue.assignee] : [])).map((m) => ({ value: m.id, label: m.name, icon: <UserAvatar user={m} /> }))
  ]
  const labels: Option[] = (team?.labels ?? issue.labels).map((l) => ({ value: l.id, label: l.name, icon: <CircleIcon className="size-2 fill-current text-muted-foreground" /> }))
  const project: Option[] = [
    { value: NONE, label: 'No project', icon: <BoxIcon className="text-muted-foreground" /> },
    ...(team?.projects ?? (issue.project ? [issue.project] : [])).map((p) => ({ value: p.id, label: p.name, icon: <BoxIcon /> }))
  ]
  const scale = estimateScale(team)
  const estimate: Option[] = scale.length
    ? [{ value: NONE, label: 'No estimate' }, ...scale.map((n) => ({ value: String(n), label: n + (n === 1 ? ' point' : ' points') }))]
    : []
  return { status, priority, assignee, labels, project, estimate }
}

/** The picker's current value and the edit a pick makes, per property. */
export function kindValue(issue: Issue, kind: Kind): string | string[] {
  switch (kind) {
    case 'status':
      return issue.state.id
    case 'priority':
      return String(issue.priority)
    case 'assignee':
      return issue.assignee?.id ?? NONE
    case 'labels':
      return issue.labels.map((l) => l.id)
    case 'project':
      return issue.project?.id ?? NONE
    case 'estimate':
      return issue.estimate == null ? NONE : String(issue.estimate)
  }
}

export function kindInput(kind: Kind, v: string | string[]): IssueInput {
  const one = Array.isArray(v) ? v[0] : v
  switch (kind) {
    case 'status':
      return { stateId: one }
    case 'priority':
      return { priority: Number(one) }
    case 'assignee':
      return { assigneeId: one === NONE ? null : one }
    case 'labels':
      return { labelIds: v as string[] }
    case 'project':
      return { projectId: one === NONE ? null : one }
    case 'estimate':
      return { estimate: one === NONE ? null : Number(one) }
  }
}

export const KIND_PLACEHOLDER: Record<Kind, string> = {
  status: 'Change status…',
  priority: 'Set priority…',
  assignee: 'Assign to…',
  labels: 'Change labels…',
  project: 'Move to project…',
  estimate: 'Set estimate…'
}
