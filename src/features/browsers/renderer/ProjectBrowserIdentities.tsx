import { useEffect, useState } from 'react'
import { BanIcon, BotIcon, ChevronRightIcon, GlobeIcon, PowerIcon } from 'lucide-react'
import { BrowserKindMark } from './BrowserKindMark'
import { identityLastUsed, projectIdentities } from './identities'
import { Button } from '@renshi/design/components/button'
import { useSettings } from '@/hooks/use-settings'
import { ignore } from '@/lib/report'
import { cn } from '@/lib/utils'
import type { BrowserIdentity } from '../shared'
import { projectExtensions, type extensionAgentWords } from '../shared/extension-copy'
import { browserExtensionsClient } from './client'
import { ExtensionIcon } from './extensions/ExtensionIcon'

/** The list's columns: name, last used, chevron. */
const ROW = 'grid h-12 grid-cols-[minmax(0,1fr)_8rem_1rem] items-center gap-4 px-4 text-sm'

const WORD_ICONS = { 'Agents can use it': BotIcon, 'Hidden from agents': BanIcon, Off: PowerIcon } satisfies Record<ReturnType<typeof extensionAgentWords>, unknown>

/**
 * The browser identities given to a project (its Browser tab), read only: each identity with its extensions by name
 * and what this project's agents meet of each ("Agents can use it", "Hidden from agents", "Off": 6c). A row opens the
 * identity's page in Settings → Browser, where all of it is changed; "Manage identities…" opens that page's list.
 */
export function ProjectBrowserIdentities({ cwd, onOpen }: { cwd: string; onOpen: (identity?: string) => void }) {
  const rows = projectIdentities(useSettings(), cwd)
  return (
    <>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No identities</p>
      ) : (
        <div className="flex flex-col gap-3">
          {rows.map(({ identity }) => (
            <div key={identity.id} className="flex flex-col overflow-hidden rounded-lg border bg-card">
              <button type="button" className={`${ROW} text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/50`} onClick={() => onOpen(identity.id)}>
                <span className="flex min-w-0 items-center gap-2.5 font-medium">
                  <BrowserKindMark kind="identity" />
                  <span className="truncate">{identity.name}</span>
                </span>
                <span className="truncate text-muted-foreground">{identityLastUsed(identity)}</span>
                <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
              </button>
              <IdentityExtensionList identity={identity} />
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
