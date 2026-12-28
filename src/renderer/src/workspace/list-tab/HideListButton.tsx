import { PanelLeftCloseIcon, PanelLeftIcon } from 'lucide-react'
import type { MouseEvent } from 'react'
import { Button } from '@renshi/design/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { LIST_TOGGLE_LABELS, type ListTarget } from './list-layout'
import { focusList, focusListPlace, workspaceOf } from './focus-list'
import { changeList } from './use-list-layout'

/**
 * The last button of the list's own header: hides the list; `ShowListButton` in the open file's header brings it back.
 * Left out where the list cannot hide: under 500 px, and for a lone document, which has no list.
 */
export function HideListButton({ list }: { list: ListTarget }) {
  const hide = (e: MouseEvent) => {
    const workspace = workspaceOf(e.currentTarget)
    changeList(list, 'hide')
    // The button went with the list: the keyboard goes to the one that brings it back, once it is drawn.
    requestAnimationFrame(() => focusListPlace(workspace))
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="quiet" size="icon-sm" className="w-6.5" aria-label={LIST_TOGGLE_LABELS.hide} data-list-place="" onClick={hide}>
          <PanelLeftCloseIcon className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{LIST_TOGGLE_LABELS.hide}</TooltipContent>
    </Tooltip>
  )
}

/** In the open file's header, before its path, while its list is hidden: brings the list back where it was. `named`: where there is no file. */
export function ShowListButton({ list, named = false }: { list: ListTarget; named?: boolean }) {
  const show = (e: MouseEvent) => {
    const workspace = workspaceOf(e.currentTarget)
    changeList(list, 'show')
    focusList(workspace)
  }
  if (named) {
    return (
      <Button variant="outline" size="sm" data-list-place="" onClick={show}>
        <PanelLeftIcon data-icon="inline-start" />
        {LIST_TOGGLE_LABELS.show}
      </Button>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="quiet" size="icon-sm" className="-ml-1" aria-label={LIST_TOGGLE_LABELS.show} data-list-place="" onClick={show}>
          <PanelLeftIcon className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start">{LIST_TOGGLE_LABELS.show}</TooltipContent>
    </Tooltip>
  )
}
