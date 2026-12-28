import { useEffect, useState } from 'react'
import { BanIcon, BotIcon, GlobeIcon, PowerIcon } from 'lucide-react'
import { BrowserKindMark } from './BrowserKindMark'
import { identityLastUsed, projectIdentities, unusedIdentities } from './identities'
import { Button } from '@renshi/design/components/button'
import { Switch } from '@renshi/design/components/switch'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { ignore } from '@/lib/report'
import { cn } from '@/lib/utils'
import type { BrowserIdentity } from '../shared'
import { projectExtensions, type extensionAgentWords } from '../shared/extension-copy'
import { browserExtensionsClient } from './client'
import { ExtensionIcon } from './extensions/ExtensionIcon'

/** The list's columns: name, last used, switch. */
const ROW = 'grid h-12 grid-cols-[minmax(0,1fr)_8rem_auto] items-center gap-4 px-4 text-sm'

const WORD_ICONS = { 'Agents can use it': BotIcon, 'Hidden from agents': BanIcon, Off: PowerIcon } satisfies Record<ReturnType<typeof extensionAgentWords>, unknown>

/**
 * Every browser identity on a project's Browser tab, with a switch for this project: the given ones first, in the
 * project's order, with their extensions by name and what this project's agents meet of each ("Agents can use it",
 * "Hidden from agents", "Off": 6c); then the others, dimmed. On gives it (last), off takes it away. A name opens the
 * identity's page in Settings → Browser; "Manage identities…" opens that page's list.
 */
export function ProjectBrowserIdentities({ cwd, onOpen }: { cwd: string; onOpen: (identity?: string) => void }) {
  const settings = useSettings()
  const rows = [...projectIdentities(settings, cwd).map(({ identity }) => ({ identity, given: true })), ...unusedIdentities(settings, cwd).map((identity) => ({ identity, given: false }))]
  const give = (identity: BrowserIdentity, on: boolean) => saveSettings({ type: on ? 'identity.use' : 'identity.remove', project: cwd, id: identity.id })
  return (
    <>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No identities</p>
      ) : (
        <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
          {rows.map(({ identity, given }) => (
            <div key={identity.id} className="flex flex-col">
              <div className={cn(ROW, !given && 'opacity-60')}>
                <button
                  type="button"
                  className="flex min-w-0 items-center gap-2.5 rounded-md text-left font-medium outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                  onClick={() => onOpen(identity.id)}
                >
                  <BrowserKindMark kind="identity" />
                  <span className="truncate">{identity.name}</span>
                </button>
                <span className="truncate text-muted-foreground">{identityLastUsed(identity)}</span>
                <Switch aria-label={`${identity.name} in this project`} checked={given} onCheckedChange={(on) => give(identity, on)} />
              </div>
              {given && <IdentityExtensionList identity={identity} />}
            </div>
          ))}
        </div>
      )}
      <div>
        <Button variant="outline" size="sm" onClick={() => onOpen()}>
          <GlobeIcon data-icon="inline-start" />
          Manage identities…
        </Button>
      </div>
    </>
  )
}

/** An identity's extensions under its row (6c): by name, with what agents meet of each; "No extensions". */
function IdentityExtensionList({ identity }: { identity: BrowserIdentity }) {
  const extensions = identity.extensions ?? []
  const icons = useExtensionIcons(identity.id, extensions.length > 0)
  if (!extensions.length) return <p className="flex h-9 items-center border-t pr-4 pl-9.5 text-sm text-muted-foreground">No extensions</p>
  return (
    <ul aria-label={`${identity.name}’s extensions`}>
      {projectExtensions(extensions).map(({ extension, words }) => {
        const Icon = WORD_ICONS[words]
        const off = words === 'Off'
        return (
          <li key={extension.id} className="flex h-9 items-center gap-2.5 border-t pr-4 pl-9.5 text-sm">
            <ExtensionIcon icon={icons.get(extension.id)} off={off} />
            <span className={cn('min-w-0 flex-1 truncate', off && 'text-muted-foreground')}>{extension.name}</span>
            <span className={cn('flex w-42 shrink-0 items-center gap-1.5 text-xs', off || words === 'Hidden from agents' ? 'text-muted-foreground' : 'font-medium')}>
              <Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              {words}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** The icons of an identity's extensions (main reads them from their files), by id; read again when they change. */
function useExtensionIcons(identity: string, any: boolean): Map<string, string> {
  const [icons, setIcons] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    if (!any) return
    let cancelled = false
    const read = () =>
      void browserExtensionsClient
        .list(identity)
        .then((list) => !cancelled && setIcons(new Map(list.flatMap((e) => (e.icon ? [[e.id, e.icon] as const] : [])))), ignore)
    read()
    const off = browserExtensionsClient.on('changed', (e) => e.identity === identity && read())
    return () => {
      cancelled = true
      off()
    }
  }, [identity, any])
  return icons
}
