import { type ComponentType, type ReactNode } from 'react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  toast
} from '@renshi/ui'
import { attachToChat, openUrl, startSession, useChatOnScreen } from '@renshi/app'
import { ArrowDownToLineIcon, ArrowRightIcon, ArrowUpToLineIcon, CheckIcon, CopyIcon, ExternalLinkIcon, LinkIcon, PaperclipIcon, PlayIcon, RotateCwIcon, Undo2Icon, UserIcon, UserXIcon } from 'lucide-react'
import { ado } from './data'
import { workItemItem } from './items'
import { sprintLeft } from './listing'
import { sayRefused } from './parts'
import { useApp } from './shared'
import { remember, UNDO_KEY, undoLast, useUndoable } from './undo'
import { StateItems, useLoaded, useSetState, useStates } from './states'
import type { ItemDetail, Planning, Sprint, WorkItem } from './types'

/** What a list that ranks its work items (the backlog) does with Move to sprint, Move to top and Move to bottom. */
export interface Ranked {
  toSprint: (sprint: Sprint | null) => void
  top: () => void
  bottom: () => void
}

/** A work item's page in Azure DevOps. */
export function useItemUrl() {
  const { me } = useApp()
  return (item: WorkItem) => ('url' in item ? (item as ItemDetail).url : me?.org ? `https://dev.azure.com/${encodeURIComponent(me.org)}/${encodeURIComponent(item.project)}/_workitems/edit/${item.id}` : undefined)
}

/** The work item's menu on a right-click, the menu key or Shift+F10 over `children`. `ranked`: the backlog's rows. */
export function ItemContextMenu({ item, ranked, children }: { item: WorkItem; ranked?: Ranked; children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <Items kit={CONTEXT} item={item} ranked={ranked} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** The same items in a DropdownMenuContent, for a ⋯. `shortcuts`: the work item's page, where S and A work. */
export function ItemMenuItems({ item, shortcuts }: { item: WorkItem; shortcuts?: boolean }) {
  return <Items kit={DROPDOWN} item={item} shortcuts={shortcuts} />
}

// ---- the items, for a context menu or a dropdown ----

type ItemProps = { onSelect?: (e: Event) => void; disabled?: boolean; className?: string; children?: ReactNode }
export interface Kit {
  Item: ComponentType<ItemProps>
  Separator: ComponentType
  Sub: ComponentType<{ children?: ReactNode }>
  SubTrigger: ComponentType<{ children?: ReactNode }>
  SubContent: ComponentType<{ className?: string; children?: ReactNode }>
  Shortcut: ComponentType<{ children?: ReactNode }>
}
const CONTEXT: Kit = { Item: ContextMenuItem, Separator: ContextMenuSeparator, Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent, Shortcut: ContextMenuShortcut }
const DROPDOWN: Kit = { Item: DropdownMenuItem, Separator: DropdownMenuSeparator, Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent, Shortcut: DropdownMenuShortcut }

function Items({ kit: K, item, ranked, shortcuts }: { kit: Kit; item: WorkItem; ranked?: Ranked; shortcuts?: boolean }) {
  const { me, patch, scope = [] } = useApp()
  const chat = useChatOnScreen()
  const urlOf = useItemUrl()
  const states = useStates(item)
  const setState = useSetState()
  const undoable = useUndoable(item.id)
  const team = scope.find((s) => s.project === item.project)
  const planning = useLoaded(() => ado.planning(team!), `${team?.project}:${team?.team}`, !!team)?.value
  // From the work item's page it carries all the page has.
  const shared = workItemItem(item, 'url' in item ? (item as ItemDetail) : undefined)
  const url = urlOf(item)

  const assign = (to: WorkItem['assignee']) => {
    const was = item.assignee
    patch(item.id, { assignee: to })
    ado.assign(item, to).then(
      () =>
        remember({
          item: item.id,
          label: to ? 'assign' : 'unassign',
          undo: async () => {
            patch(item.id, { assignee: was })
            await ado.assign(item, was)
          }
        }),
      (error: unknown) => {
        patch(item.id, { assignee: was })
        const said = sayRefused(error)
        toast.error(said.message, { description: said.description })
      }
    )
  }

  const copy = (text: string) => void navigator.clipboard.writeText(text).catch(() => toast.error('Could not copy'))

  return (
    <>
      <K.Item onSelect={() => void startSession(shared)}>
        <PlayIcon />
        Start session
        {shortcuts && <K.Shortcut>S</K.Shortcut>}
      </K.Item>
      {chat && (
        <K.Item onSelect={() => attachToChat(shared)}>
          <PaperclipIcon />
          Attach to chat
          {shortcuts && <K.Shortcut>A</K.Shortcut>}
        </K.Item>
      )}
      <K.Separator />
      <K.Sub>
        <K.SubTrigger>
          <ArrowRightIcon />
          Change state
        </K.SubTrigger>
        <K.SubContent className="w-56">
          <StateItems item={item} states={states} onPick={(s) => void setState(item, s)} Item={K.Item} />
        </K.SubContent>
      </K.Sub>
      {planning && planning.sprints.length > 0 && <SprintItems kit={K} item={item} planning={planning} onPick={(to) => (ranked ? ranked.toSprint(to) : toSprint(to, planning))} />}
      {me && item.assignee?.id !== me.id && (
        <K.Item onSelect={() => assign(me)}>
          <UserIcon />
          Assign to me
        </K.Item>
      )}
      {item.assignee && (
        <K.Item onSelect={() => assign(null)}>
          <UserXIcon />
          Unassign
        </K.Item>
      )}
      {ranked && (
        <>
          <K.Separator />
          <K.Item onSelect={ranked.top}>
            <ArrowUpToLineIcon />
            Move to top
          </K.Item>
          <K.Item onSelect={ranked.bottom}>
            <ArrowDownToLineIcon />
            Move to bottom
          </K.Item>
        </>
      )}
      {undoable && (
        <K.Item onSelect={undoLast}>
          <Undo2Icon />
          <span className="truncate">Undo {undoable.label}</span>
          <K.Shortcut>{UNDO_KEY}</K.Shortcut>
        </K.Item>
      )}
      <K.Separator />
      <K.Item onSelect={() => copy(`#${item.id}`)}>
        <CopyIcon />
        Copy ID
      </K.Item>
      {url && (
        <>
          <K.Item onSelect={() => copy(url)}>
            <LinkIcon />
            Copy link
          </K.Item>
          <K.Item onSelect={() => openUrl(url)}>
            <ExternalLinkIcon />
            Open in Azure DevOps
          </K.Item>
        </>
      )}
    </>
  )

  /** Out of a list that ranks: the sprint changes, the order stays the team's. */
  function toSprint(to: Sprint | null, plan: Planning) {
    const path = to?.path ?? plan.backlog
    if (path === item.iteration) return
    const was = item.iteration
    patch(item.id, { iteration: path })
    ado.toSprint(item, plan, to).then(
      () =>
        remember({
          item: item.id,
          label: `move to ${to?.name ?? 'the backlog'}`,
          undo: async () => {
            patch(item.id, { iteration: was })
            await ado.toSprint({ ...item, iteration: path }, { ...plan, backlog: was }, null)
          }
        }),
      (error: unknown) => {
        patch(item.id, { iteration: was })
        const said = sayRefused(error)
        toast.error(`Azure DevOps refused to move #${item.id} to ${to?.name ?? 'the backlog'}.`, { description: said.description })
      }
    )
  }
}

/** The team's current and coming sprints, then Backlog; the work item's own ticked. */
function SprintItems({ kit: K, item, planning, onPick }: { kit: Kit; item: WorkItem; planning: Planning; onPick: (sprint: Sprint | null) => void }) {
  const current = planning.sprints.find((s) => s.path === item.iteration)
  const mark = (on: boolean, hint?: string) => (on ? <CheckIcon className="ml-auto" /> : <span className="ml-auto pl-3 text-muted-foreground">{hint}</span>)
  return (
    <K.Sub>
      <K.SubTrigger>
        <RotateCwIcon />
        Move to sprint
      </K.SubTrigger>
      <K.SubContent className="w-60">
        {planning.sprints.map((s) => (
          <K.Item key={s.id} onSelect={() => s.id !== current?.id && onPick(s)}>
            <span className="truncate">{s.name}</span>
            {mark(s.id === current?.id, sprintLeft(s))}
          </K.Item>
        ))}
        <K.Separator />
        <K.Item onSelect={() => current && onPick(null)}>
          Backlog
          {mark(!current)}
        </K.Item>
      </K.SubContent>
    </K.Sub>
  )
}
