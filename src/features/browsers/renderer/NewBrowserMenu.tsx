import { useState, type ReactNode } from 'react'
import type { BrowserKind } from '../shared'
import { isNoProject } from '../../../shared/core/no-project'
import { BrowserKindMark } from './BrowserKindMark'
import { NewIdentityForm } from './NewIdentityForm'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@renshi/design/components/popover'
import { useSettings } from '@/hooks/use-settings'
import type { WorkspaceBrowser } from './browsers'
import { projectIdentities } from './identities'

interface NewBrowserProps {
  project: string
  /** The session's open browsers: each identity says how many are open on it. */
  browsers: WorkspaceBrowser[]
  /** Opens a browser of that kind and shows it. */
  onOpen: (options: { kind: BrowserKind; identity?: string }) => void
}

/**
 * The choice of a new browser, as menu items (a `DropdownMenuContent` or `DropdownMenuSubContent`): the identities the
 * project uses ("n open"), then Private, then "New identity…" (`onNewIdentity`: the caller asks for a name with
 * `NewIdentityPopover`, whose `PopoverAnchor` wraps the menu's trigger).
 */
export function NewBrowserItems({ project, browsers, onOpen, onNewIdentity }: NewBrowserProps & { onNewIdentity: () => void }) {
  const settings = useSettings()
  const identities = projectIdentities(settings, project)
  return (
    <>
      <DropdownMenuGroup>
        {identities.map(({ identity }) => {
          const open = browsers.filter((b) => b.meta.identity === identity.id).length
          return (
            <DropdownMenuItem key={identity.id} onSelect={() => onOpen({ kind: 'identity', identity: identity.id })}>
              <BrowserKindMark kind="identity" />
              <span className="truncate">{identity.name}</span>
              {open > 0 && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{open} open</span>}
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuItem onSelect={() => onOpen({ kind: 'private' })}>
          <BrowserKindMark kind="private" />
          Private
        </DropdownMenuItem>
      </DropdownMenuGroup>
      {/* Identities are a project's: No project has none to add. */}
      {!isNoProject(project) && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={onNewIdentity}>New identity…</DropdownMenuItem>
          </DropdownMenuGroup>
        </>
      )}
    </>
  )
}

/** "New identity…"'s name field, in a popover on `children` (what opened the menu); a name opens a browser on it. */
export function NewIdentityPopover({
  project,
  open,
  onOpenChange,
  onOpen,
  children
}: Pick<NewBrowserProps, 'project' | 'onOpen'> & { open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {children}
      <PopoverContent align="start" padding="none" className="w-64">
        <NewIdentityForm
          project={project}
          onDone={(identity) => {
            onOpenChange(false)
            onOpen({ kind: 'identity', identity })
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

/**
 * New browser on `children` (its trigger, e.g. the launcher's row): a menu of `NewBrowserItems`, and "New identity…"'s
 * name field in a popover on the same trigger.
 */
export function NewBrowserMenu({ children, side, ...props }: NewBrowserProps & { children: ReactNode; side?: 'bottom' | 'left' }) {
  const [naming, setNaming] = useState(false)
  return (
    <NewIdentityPopover project={props.project} open={naming} onOpenChange={setNaming} onOpen={props.onOpen}>
      <DropdownMenu>
        <PopoverAnchor asChild>
          <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        </PopoverAnchor>
        {/* Focus goes to the name field, not back to the trigger, when "New identity…" closes the menu. */}
        <DropdownMenuContent side={side} align="start" className="w-52" onCloseAutoFocus={(e) => naming && e.preventDefault()}>
          <NewBrowserItems {...props} onNewIdentity={() => setNaming(true)} />
        </DropdownMenuContent>
      </DropdownMenu>
    </NewIdentityPopover>
  )
}
