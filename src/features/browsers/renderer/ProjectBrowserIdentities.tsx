import { useState } from 'react'
import { ChevronDownIcon, EllipsisIcon, EraserIcon, XIcon } from 'lucide-react'
import type { BrowserIdentity, IdentityAccess } from '../shared'
import { BrowserKindMark } from './BrowserKindMark'
import { ClearIdentityDialog } from './ClearIdentityDialog'
import { NewIdentityForm } from './NewIdentityForm'
import { identityLastUsed, projectIdentities, unusedIdentities } from './identities'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { DraftInput } from '@/settings/DraftInput'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'

/** A settings change, as `applySettings` takes it. */
type SettingsAction = Parameters<typeof applySettings>[0]

const ACCESS: { value: IdentityAccess; label: string }[] = [
  { value: 'allow', label: 'Allow' },
  { value: 'ask', label: 'Ask' },
  { value: 'never', label: 'Never' }
]

/**
 * The browser identities a project uses (its Browser tab): what each is in this project (the agent reads it), what
 * the agent may do with it, when it was last used; then the app's other identities to use and a new one. Every row
 * has the same fixed columns, so the fields line up.
 */
export function ProjectBrowserIdentities({ cwd }: { cwd: string }) {
  const settings = useSettings()
  const rows = projectIdentities(settings, cwd)
  const others = unusedIdentities(settings, cwd)
  const [clearing, setClearing] = useState<BrowserIdentity | null>(null)
  const [naming, setNaming] = useState(false)
  const [error, setError] = useState('')
  const apply = (action: SettingsAction) => {
    setError('')
    applySettings(action).catch((err) => setError(errorMessage(err)))
  }

  return (
    <>
      {rows.length > 0 && (
        <div className="flex flex-col gap-2">
          {rows.map(({ identity, use }) => (
            <div key={identity.id} className="flex items-center gap-3 text-sm">
              <span className="flex w-36 shrink-0 items-center gap-2">
                <BrowserKindMark kind="identity" className="text-muted-foreground" />
                <span className="truncate font-medium">{identity.name}</span>
              </span>
              <DraftInput
                key={use.description ?? ''}
                mono={false}
                className="w-auto min-w-0 flex-1"
                aria-label={`What ${identity.name} is in this project`}
                value={use.description ?? ''}
                placeholder="What it is in this project"
                onCommit={(description) => apply({ type: 'identity.describe', project: cwd, id: identity.id, description })}
              />
              <Select
                value={use.agentAccess}
                onValueChange={(access) => apply({ type: 'identity.access', project: cwd, id: identity.id, access: access as IdentityAccess })}
              >
                <SelectTrigger className="w-24 shrink-0" aria-label={`What the agent may do with ${identity.name}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {ACCESS.map((a) => (
                      <SelectItem key={a.value} value={a.value}>
                        {a.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <span className="w-28 shrink-0 truncate text-muted-foreground">{identityLastUsed(identity)}</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label={`${identity.name} actions`}>
                    <EllipsisIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuGroup>
                    <DropdownMenuItem onSelect={() => setClearing(identity)}>
                      <EraserIcon />
                      Clear sign-ins
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => apply({ type: 'identity.remove', project: cwd, id: identity.id })}>
                      <XIcon />
                      Remove from project
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ))}
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-2">
        {others.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                Use identity
                <ChevronDownIcon data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              <DropdownMenuGroup>
                {others.map((identity) => (
                  <DropdownMenuItem key={identity.id} onSelect={() => apply({ type: 'identity.use', project: cwd, id: identity.id })}>
                    <BrowserKindMark kind="identity" />
                    <span className="truncate">{identity.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Popover open={naming} onOpenChange={setNaming}>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm">
              New identity…
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-56">
            <NewIdentityForm project={cwd} onDone={() => setNaming(false)} />
          </PopoverContent>
        </Popover>
      </div>
      <ClearIdentityDialog identity={clearing} onClose={() => setClearing(null)} />
    </>
  )
}
