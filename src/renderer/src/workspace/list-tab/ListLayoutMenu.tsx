import { CheckIcon, PanelLeftCloseIcon, PanelLeftIcon, PanelTopIcon } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useRef, type MouseEvent } from 'react'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { LIST_TOGGLE_LABELS, type ListTarget, type ListToggle } from './list-layout'
import { focusList, focusListPlace, workspaceOf } from './focus-list'
import { changeList, useFilesListHidden, useListChoice } from './use-list-layout'

const ICONS: Record<Exclude<ListToggle, 'show'>, LucideIcon> = { side: PanelLeftIcon, top: PanelTopIcon, hide: PanelLeftCloseIcon }
const CHOICES: Record<ListTarget, Array<keyof typeof ICONS>> = { items: ['side', 'top', 'hide'], files: ['side', 'hide'] }

/**
 * Where the list sits: the last button of the list's own header. Its menu puts the list on the side, on top (Artifacts
 * and Uploads) or hides it; once hidden, `ShowListButton` in the open file's header brings it back. Left out where there
 * is no choice: under 500 px, and for a lone document, which has no list.
 */
export function ListLayoutMenu({ list }: { list: ListTarget }) {
  const choice = useListChoice()
  const filesHidden = useFilesListHidden()
  const current = (list === 'files' ? filesHidden : choice.hidden) ? 'hide' : list === 'files' || choice.layout === 'tree' ? 'side' : 'top'
  const Current = ICONS[current]
  const workspace = useRef<Element | null>(null)
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={(el) => void (el && (workspace.current = workspaceOf(el)))}
              variant="ghost"
              size="icon-sm"
              className="w-6.5 text-muted-foreground"
              aria-label="Where the list sits"
              data-list-place=""
            >
              <Current className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">Where the list sits</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        className="w-50"
        // The button went with the list: the keyboard goes to the one that brings it back, or to the list's new place.
        onCloseAutoFocus={(e) => focusListPlace(workspace.current) && e.preventDefault()}
      >
        {CHOICES[list].map((value) => {
          const Icon = ICONS[value]
          return (
            <DropdownMenuItem key={value} onSelect={() => changeList(list, value)}>
              <Icon />
              <span className="min-w-0 flex-1 truncate">{LIST_TOGGLE_LABELS[value]}</span>
              {value === current && <CheckIcon aria-label="Selected" />}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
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
        <Button variant="ghost" size="icon-sm" className="-ml-1 text-muted-foreground" aria-label={LIST_TOGGLE_LABELS.show} data-list-place="" onClick={show}>
          <PanelLeftIcon className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start">{LIST_TOGGLE_LABELS.show}</TooltipContent>
    </Tooltip>
  )
}
