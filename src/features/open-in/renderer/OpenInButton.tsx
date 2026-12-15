import { Fragment } from 'react'
import { ChevronDownIcon, CodeIcon, CopyIcon, FolderIcon, GlobeIcon, SquareTerminalIcon } from 'lucide-react'
import { preferredOpenInApp, type OpenInApp } from '../shared'
import { Button } from '@renshi/design/components/button'
import { ButtonGroup } from '@renshi/design/components/button-group'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { FILE_MANAGER } from '@/lib/platform'
import { useSettings } from '@/hooks/use-settings'
import { openInClient } from './client'
import { useOpenInApps } from './use-open-in-apps'

const FALLBACK_ICON = { files: FolderIcon, terminal: SquareTerminalIcon, editor: CodeIcon, browser: GlobeIcon }

/** An app's own icon, or its kind's. */
export function AppIcon({ app }: { app?: OpenInApp }) {
  if (app?.icon) return <img src={app.icon} alt="" className="size-4 shrink-0" draggable={false} />
  const Icon = FALLBACK_ICON[app?.kind ?? 'files']
  return <Icon />
}

/**
 * Split button at the end of the session bar: the preferred app's icon opens the session's folder (its worktree) in
 * that app; the chevron lists every installed one, plus "Copy path". `aria-label`s, no tooltips.
 */
export function OpenInButton({ sessionId, cwd }: { sessionId: string; cwd: string }) {
  const apps = useOpenInApps()
  const settings = useSettings()
  const preferred = preferredOpenInApp(apps, settings.openInApp)
  const open = (appId?: string) => void openInClient.open(sessionId, appId).catch(() => undefined)
  const groups = [
    apps.filter((a) => a.kind !== 'editor'),
    apps.filter((a) => a.kind === 'editor')
  ].filter((g) => g.length > 0)

  return (
    <ButtonGroup className="shrink-0 app-no-drag">
      <Button variant="outline" size="icon-xs" aria-label={`Open in ${preferred?.name ?? FILE_MANAGER}`} onClick={() => open(preferred?.id)}>
        <AppIcon app={preferred} />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon-xs" aria-label="Open in…">
            <ChevronDownIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          {groups.map((group) => (
            <Fragment key={group[0].kind}>
              <DropdownMenuGroup>
                {group.map((app) => (
                  <DropdownMenuItem key={app.id} onSelect={() => open(app.id)}>
                    <AppIcon app={app} />
                    {app.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </Fragment>
          ))}
          <DropdownMenuItem onSelect={() => void navigator.clipboard.writeText(cwd)}>
            <CopyIcon />
            Copy path
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  )
}
