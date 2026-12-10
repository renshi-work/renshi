import { type MouseEvent, type ReactNode } from 'react'
import { Badge, Button, Item, ItemActions, ItemContent, ItemTitle } from '@renshi/ui'
import { draggable } from '@renshi/app'
import { format, isBefore, startOfToday } from 'date-fns'
import { BoxIcon, CalendarIcon } from 'lucide-react'
import { issueItem, type Issue, type IssueInput, type Meta } from './data'
import { issueOptions, kindInput, kindValue, KIND_PLACEHOLDER, type Kind } from './options'
import { Picker, PriorityIcon, StateIcon, UserAvatar } from './parts'
import { SessionsButton } from './sessions'
import { useShared } from './shell'

export function IssueRow({
  issue,
  meta,
  focused,
  menu,
  setMenu,
  onOpen,
  onFocus,
  onSave
}: {
  issue: Issue
  meta: Meta | null
  focused: boolean
  menu: Kind | null
  setMenu: (kind: Kind | null) => void
  onOpen: () => void
  onFocus: () => void
  onSave: (input: IssueInput) => void
}) {
  const linked = useShared().sessions.get(issue.id) ?? []
  const opts = issueOptions(issue, meta)
  const picker = (kind: Kind, trigger: ReactNode, align: 'start' | 'end' = 'start') => (
    <Picker
      options={opts[kind]}
      value={kindValue(issue, kind)}
      multi={kind === 'labels'}
      onChange={(v) => onSave(kindInput(kind, v))}
      open={menu === kind}
      onOpenChange={(o) => setMenu(o ? kind : null)}
      placeholder={KIND_PLACEHOLDER[kind]}
      align={align}
    >
      {trigger}
    </Picker>
  )
  const stop = (e: MouseEvent) => e.stopPropagation()
  const overdue = issue.dueDate && isBefore(new Date(issue.dueDate), startOfToday()) && issue.state.type !== 'completed'

  return (
    <Item
      size="xs"
      variant={focused ? 'muted' : 'default'}
      data-issue={issue.id}
      // Dragged onto a chat's message box, the issue becomes an attachment there.
      {...draggable(issueItem(issue))}
      className="cursor-default gap-2 rounded-none px-4 py-1"
      onClick={onOpen}
      onMouseMove={focused ? undefined : onFocus}
    >
      {picker(
        'priority',
        <Button size="icon-xs" variant="ghost" aria-label="Priority" onClick={stop}>
          <PriorityIcon priority={issue.priority} />
        </Button>
      )}
      <span className="w-16 shrink-0 text-xs text-muted-foreground tabular-nums">{issue.identifier}</span>
      {picker(
        'status',
        <Button size="icon-xs" variant="ghost" aria-label="Status" onClick={stop}>
          <StateIcon type={issue.state.type} />
        </Button>
      )}
      <ItemContent className="min-w-0">
        <ItemTitle className="block w-full min-w-0 truncate font-normal">{issue.title}</ItemTitle>
      </ItemContent>
      <ItemActions className="gap-2">
        <SessionsButton linked={linked} />
        {issue.labels.length > 0 && (
          <span className="hidden items-center gap-1 md:flex">
            {issue.labels.slice(0, 2).map((l) => (
              <Badge key={l.id} variant="outline" className="max-w-32 truncate">{l.name}</Badge>
            ))}
            {issue.labels.length > 2 && <Badge variant="outline">+{issue.labels.length - 2}</Badge>}
          </span>
        )}
        {issue.project && (
          <Badge variant="outline" className="hidden max-w-40 truncate lg:inline-flex">
            <BoxIcon />
            {issue.project.name}
          </Badge>
        )}
        {issue.dueDate && (
          <Badge variant={overdue ? 'destructive' : 'outline'}>
            <CalendarIcon />
            {format(new Date(issue.dueDate), 'MMM d')}
          </Badge>
        )}
        {menu === 'labels' && picker('labels', <span aria-hidden className="size-0" />, 'end')}
        {menu === 'project' && picker('project', <span aria-hidden className="size-0" />, 'end')}
        {picker(
          'assignee',
          <Button size="icon-xs" variant="ghost" aria-label="Assignee" onClick={stop}>
            <UserAvatar user={issue.assignee} />
          </Button>,
          'end'
        )}
        <span className="hidden w-12 text-right text-xs text-muted-foreground tabular-nums sm:inline">{format(new Date(issue.updatedAt), 'MMM d')}</span>
      </ItemActions>
    </Item>
  )
}
