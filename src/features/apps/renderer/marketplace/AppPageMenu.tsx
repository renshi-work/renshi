import { useState } from 'react'
import { CopyPlusIcon, KeyRoundIcon, MoreHorizontalIcon, PlusIcon, Share2Icon, Trash2Icon } from 'lucide-react'
import type { AppListing, AppInstallation } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { CopyAppDialog } from '../sharing/CopyAppDialog'
import { ShareAppDialog } from '../sharing/ShareAppDialog'
import { UninstallAppDialog } from './UninstallAppDialog'
import { appViewActions } from '../views/app-views'

/** ⋯ of an installed app's page. `app` is undefined when its files are gone: it can still be uninstalled. */
export function AppPageMenu({
  app,
  installation,
  skills,
  others,
  onChangeKey,
  onAddAnother
}: {
  app?: AppListing
  installation: AppInstallation
  /** How many skills it brings. */
  skills: number
  /** The app has other installations. */
  others: boolean
  onChangeKey: () => void
  onAddAnother: () => void
}) {
  const [dialog, setDialog] = useState<'share' | 'copy' | 'uninstall' | null>(null)
  // Kept as it was when shared: sharing gives the app another id, and its page has no app for a moment.
  const [shared, setShared] = useState<AppListing | null>(null)
  const dialogProps = (name: typeof dialog) => ({ open: dialog === name, onOpenChange: (open: boolean) => setDialog(open ? name : null) })
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="More">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {!!app?.manifest.keys?.length && (
            <DropdownMenuItem onSelect={onChangeKey}>
              <KeyRoundIcon />
              Change key…
            </DropdownMenuItem>
          )}
          {app && (
            <>
              {!app.manifest.single && (
                <DropdownMenuItem onSelect={onAddAnother}>
                  <PlusIcon />
                  Add another
                </DropdownMenuItem>
              )}
              {!app.owner ? (
                <DropdownMenuItem onSelect={() => setDialog('copy')}>
                  <CopyPlusIcon />
                  Make my own copy…
                </DropdownMenuItem>
              ) : (
                !app.repository &&
                !app.included && (
                  <DropdownMenuItem
                    onSelect={() => {
                      setShared(app)
                      setDialog('share')
                    }}
                  >
                    <Share2Icon />
                    Share…
                  </DropdownMenuItem>
                )
              )}
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog('uninstall')}>
            <Trash2Icon />
            Uninstall…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {shared && <ShareAppDialog app={shared} name={installation.name} {...dialogProps('share')} onFix={(prompt) => appViewActions()?.edit(installation, prompt)} />}
      {/* The copy has this installation now: its edit session opens on it. */}
      {app && <CopyAppDialog app={app} {...dialogProps('copy')} onCopied={() => appViewActions()?.edit(installation)} />}
      <UninstallAppDialog installation={installation} manifest={app?.manifest} skills={skills} others={others} {...dialogProps('uninstall')} />
    </>
  )
}
