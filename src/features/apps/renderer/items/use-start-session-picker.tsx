import { useState } from 'react'
import type { Project } from '../../../../shared/core/projects'
import { StartSessionPicker } from './StartSessionPicker'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import type { AddProjectKind } from '@/lib/add-project'
import { lastPress } from './last-press'

type Choice = Project | AddProjectKind | null

interface Request {
  projects: Project[]
  from: HTMLElement
  anchor: { current: { getBoundingClientRect: () => DOMRect } }
  /** No button was pressed (a key, a page's own menu): across the anchor's middle. */
  centered?: boolean
  resolve: (choice: Choice) => void
  /** What the user chose; undefined while the list is up. */
  choice?: Choice
}

/** `ask(projects)` opens `StartSessionPicker` where the user just pressed; null when it is dismissed. */
export function useStartSessionPicker() {
  const [request, setRequest] = useState<Request | null>(null)
  const ask = (projects: Project[]) =>
    new Promise<Choice>((resolve) => {
      const { rect, element, centered } = lastPress()
      setRequest({ projects, from: element, anchor: { current: { getBoundingClientRect: () => rect } }, centered, resolve })
    })
  const answer = (choice: Choice) => {
    if (!request || request.choice !== undefined) return
    setRequest({ ...request, choice })
    request.resolve(choice)
  }
  const picker = request && (
    // Modal: a menu picked from gives the focus back to its button as it closes, after the list opened.
    <Popover modal open={request.choice === undefined} onOpenChange={(open) => !open && answer(null)}>
      <PopoverAnchor virtualRef={request.anchor} />
      <PopoverContent
        align={request.centered ? 'center' : 'start'}
        collisionPadding={8}
        className="w-64 gap-0 p-0"
        aria-label="Start session in"
        // Its keys are its own: the page under it may have letters as shortcuts.
        onKeyDown={(e) => e.stopPropagation()}
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          const list = e.currentTarget as HTMLElement
          (list.querySelector('input') ?? list.querySelector<HTMLElement>('[cmdk-root]'))?.focus()
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          if (request.choice === null) request.from.focus()
        }}
      >
        <StartSessionPicker projects={request.projects} onPick={answer} />
      </PopoverContent>
    </Popover>
  )
  return { ask, picker }
}
