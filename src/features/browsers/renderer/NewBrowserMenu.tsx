import { useRef, useState, type ReactNode } from 'react'
import type { BrowserKind } from '../shared'
import { isNoProject } from '../../../shared/core/no-project'
import { BrowserKindMark } from './BrowserKindMark'
import { NewIdentityForm } from './NewIdentityForm'
import { ChromeImportDialog } from './chrome-import/ChromeImportDialog'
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
 * "New identity…" picked in a menu: `onNewIdentity` only notes it, and the name popover opens (`naming`) once the menu
 * is gone, in the root `DropdownMenuContent`'s `onCloseAutoFocus`, which also keeps the focus from going back to the
 * trigger. Opened at once, the popover could land over the menu still fading out, whose item, left by the pointer, took
 * the focus back and so closed the popover.
 */
export function useNewIdentityNaming() {
  const [naming, setNaming] = useState(false)
  const picked = useRef(false)
  return {
    naming,
    setNaming,
    onNewIdentity: () => {
      picked.current = true
    },
    onCloseAutoFocus: (e: Event) => {
      if (!picked.current) return
      picked.current = false
      e.preventDefault()
      setNaming(true)
    }
  }
}

/**
 * The choice of a new browser, as menu items (a `DropdownMenuContent` or `DropdownMenuSubContent`): the identities the
 * project uses ("n open"), then Private, then "New identity…" (`onNewIdentity`: the caller asks for a name with
 * `NewIdentityPopover`, whose `PopoverAnchor` wraps the menu's trigger, through `useNewIdentityNaming`).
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

/**
 * "New identity…"'s name field, in a popover on `children` (what opened the menu); a name opens a browser on it. Its
 * last row, Import from Chrome…, opens the import dialog over the session (1d): the identity it makes is given to the
 * project, and once started `onIdentityPage` opens its page (else a browser opens on it).
 */
export function NewIdentityPopover({
  project,
  open,
  onOpenChange,
  onOpen,
  onIdentityPage,
  children
}: Pick<NewBrowserProps, 'project' | 'onOpen'> & {
  open: boolean
  onOpenChange: (open: boolean) => void
  onIdentityPage?: (identity: string) => void
  children: ReactNode
}) {
  const [importing, setImporting] = useState(false)
  return (
    <>
      <Popover open={open} onOpenChange={onOpenChange}>
        {children}
        <PopoverContent align="start" padding="none" className="w-64">
          <NewIdentityForm
            project={project}
            onDone={(identity) => {
              onOpenChange(false)
              onOpen({ kind: 'identity', identity })
            }}
            onImport={() => {
              onOpenChange(false)
              setImporting(true)
            }}
          />
        </PopoverContent>
      </Popover>
      <ChromeImportDialog
        open={importing}
        onOpenChange={setImporting}
        project={project}
        onStarted={(identity) => {
          setImporting(false)
          if (onIdentityPage) onIdentityPage(identity)
          else onOpen({ kind: 'identity', identity })
        }}
      />
    </>
  )
}

/**
 * New browser on `children` (its trigger, e.g. the launcher's row): a menu of `NewBrowserItems`, and "New identity…"'s
 * name field in a popover on the same trigger.
 */
export function NewBrowserMenu({
  children,
  side,
  onIdentityPage,
  ...props
}: NewBrowserProps & { children: ReactNode; side?: 'bottom' | 'left'; onIdentityPage?: (identity: string) => void }) {
  const { naming, setNaming, onNewIdentity, onCloseAutoFocus } = useNewIdentityNaming()
  return (
    <NewIdentityPopover project={props.project} open={naming} onOpenChange={setNaming} onOpen={props.onOpen} onIdentityPage={onIdentityPage}>
      <DropdownMenu>
        <PopoverAnchor asChild>
          <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        </PopoverAnchor>
        {/* After "New identity…", the menu closed opens the name field, and the focus goes there, not back to the trigger. */}
        <DropdownMenuContent side={side} align="start" className="w-52" onCloseAutoFocus={onCloseAutoFocus}>
          <NewBrowserItems {...props} onNewIdentity={onNewIdentity} />
        </DropdownMenuContent>
      </DropdownMenu>
    </NewIdentityPopover>
  )
}
