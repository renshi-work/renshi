import { useEffect, useState, type ComponentType, type MouseEvent, type ReactNode } from 'react'
import { cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Skeleton, toast } from '@renshi/ui'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { ado } from './data'
import { attempt, sayRefused, StateMark, type Loaded } from './parts'
import { useApp } from './shared'
import type { State, WorkItem } from './types'
import { Button, DropdownMenuLabel } from './ui'

/** Asked when a menu opens: what it may offer. */
export function useLoaded<T>(load: () => Promise<T>, key: string, wanted = true): Loaded<T> | undefined {
  const [loaded, setLoaded] = useState<{ key: string; value: Loaded<T> }>()
  useEffect(() => {
    if (!wanted) return
    let live = true
    void attempt(load).then((l) => live && setLoaded({ key, value: l }))
    return () => {
      live = false
    }
    // The key says what it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, wanted])
  return loaded?.key === key ? loaded.value : undefined
}

/** The states a work item's type may take. */
export const useStates = (item: WorkItem, wanted = true) => useLoaded(() => ado.states(item), `${item.project}:${item.type.name}`, wanted)

/** The states a work item may move to from its own, in words: "Active or New". */
const either = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`)

/** Why a move is not allowed, in a toast: the states the process does allow from here, when known. */
function sayNoMove(item: WorkItem, to: string, allowed: string[] | undefined) {
  const others = allowed?.filter((s) => s !== item.state.name)
  toast.error(`#${item.id} can't move from ${item.state.name} to ${to}`, {
    description:
      others === undefined
        ? `The project's process doesn't allow a ${item.type.name} to go from ${item.state.name} to ${to}.`
        : others.length
          ? `In this project's process, a ${item.type.name} in ${item.state.name} can only move to ${either(others)}.`
          : `In this project's process, a ${item.type.name} can't leave ${item.state.name}.`,
    duration: 12_000
  })
}

/** Azure DevOps' words for a state the process does not allow from the work item's. */
const NOT_ALLOWED = /field 'State' contains the value '.*' that is not in the list of supported values/i

/**
 * Changes a work item's state: at once on every page, then in Azure DevOps, quietly (the new state shows where it was
 * picked). Every state of its type is offered; a move the process does not allow from its state (its transitions) is
 * said in a toast, the states it does allow named, and never sent. Any other refusal (a field it needs) puts it back
 * and is said in Azure DevOps' words.
 */
export function useSetState() {
  const { patch } = useApp()
  return async (item: WorkItem, state: State) => {
    if (state.name === item.state.name) return
    const allowed = await ado.movesFrom(item).catch(() => undefined)
    if (allowed && !allowed.includes(state.name)) return sayNoMove(item, state.name, allowed)
    patch(item.id, { state })
    try {
      await ado.setState(item, state.name)
    } catch (error) {
      patch(item.id, { state: item.state })
      const said = sayRefused(error)
      if (said.description && NOT_ALLOWED.test(said.description)) return sayNoMove(item, state.name, allowed)
      toast.error(said.message === 'Azure DevOps refused' ? `Azure DevOps refused ${state.name} for #${item.id}` : said.message, { description: said.description, duration: 12_000 })
    }
  }
}

const stop = (e: MouseEvent) => e.stopPropagation()

/** The state, as a button: opens the states its type may take. `small`: on a card; `flat`: a value of the item page's sidebar. */
export function StateButton({ item, small, flat = false }: { item: WorkItem; small?: boolean; flat?: boolean }) {
  const [open, setOpen] = useState(false)
  const states = useStates(item, open)
  const set = useSetState()
  return (
    // What happens in the menu stays off the card around it (its click opens the work item).
    <span className="inline-flex max-w-full min-w-0" onClick={stop} onKeyDown={(e) => e.stopPropagation()}>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button size={small ? 'xs' : 'sm'} variant={flat ? 'ghost' : 'outline'} className={cn('max-w-full min-w-0', small && 'font-normal', flat && '-mx-2 justify-start font-normal')}>
            <StateMark state={item.state} />
            <span className="truncate">{item.state.name}</span>
            {!small && !flat && <ChevronDownIcon data-icon="inline-end" className="text-muted-foreground" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuLabel>Move to</DropdownMenuLabel>
          <StateItems item={item} states={states} onPick={(s) => void set(item, s)} Item={DropdownMenuItem} />
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}

/** The type's states, the current one ticked. `Item`: a dropdown's or a context menu's. */
export function StateItems({
  item,
  states,
  onPick,
  Item
}: {
  item: WorkItem
  states?: Loaded<State[]>
  onPick: (state: State) => void
  Item: ComponentType<{ onSelect?: (e: Event) => void; children?: ReactNode }>
}) {
  if (!states)
    return (
      <div className="flex flex-col gap-2 p-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-4 w-40" />
      </div>
    )
  if (states.error) return <p className="px-2 py-1 text-sm text-destructive">{states.error.message}</p>
  return states.value.map((s) => (
    <Item key={s.name} onSelect={() => onPick(s)}>
      <StateMark state={s} />
      <span className="truncate">{s.name}</span>
      {s.name === item.state.name && <CheckIcon className="ml-auto" />}
    </Item>
  ))
}
