import { useEffect } from 'react'
import { CheckIcon, GripVerticalIcon } from 'lucide-react'
import { LOADOUT_SIZE, PROVIDER_IDS, connectionModels, modelChoices, providerName, providerUsable } from '../shared'
import type { ProviderId } from '../../../shared/core/agents'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { AgentBetaBadge } from './AgentBetaBadge'
import { StatusDot } from '@/components/StatusDot'
import { useProviders } from './use-providers'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { CatalogError, CatalogLoading, CatalogSpinner } from './CatalogState'
import { CutText } from '@/components/CutText'
import { MODEL_DRAG_TYPE, newSlot, type ModelDrag } from './pickers'
import { refreshCatalog, useCatalogs } from './use-catalogs'
import { cn } from '@/lib/utils'

/**
 * Every model of each agent, as its connection offers them, to drag into the loadout (or
 * click to add or remove). An agent that is not connected links to its setup instead. Opening the page reads the
 * connected agents' lists again when they are stale; a column shows its models only once the agent said them, a
 * loading line until then, and why it could not.
 */
export function AgentModelColumns({ onConfigure }: { onConfigure: (provider: ProviderId) => void }) {
  const settings = useSettings()
  const providers = useProviders()
  const catalogs = useCatalogs()
  const { loadout } = settings
  const choices = modelChoices(catalogs, settings.connections)
  const full = loadout.length >= LOADOUT_SIZE

  const toggle = (provider: ProviderId, model: string) => {
    const inLoadout = loadout.some((m) => m.provider === provider && m.model === model)
    if (inLoadout) return saveSettings({ type: 'loadout', loadout: loadout.filter((m) => !(m.provider === provider && m.model === model)) })
    if (!full) saveSettings({ type: 'loadout', loadout: [...loadout, newSlot(catalogs, settings, provider, model)] })
  }

  // The statuses may come after the page opened.
  const connected = PROVIDER_IDS.filter((id) => providerUsable(providers, id)).join(' ')
  useEffect(() => {
    for (const id of PROVIDER_IDS) if (connected.split(' ').includes(id)) refreshCatalog(id)
  }, [connected])

  return (
    <div className="grid grid-cols-3 divide-x overflow-hidden rounded-lg border">
      {PROVIDER_IDS.map((provider) => {
        const usable = providerUsable(providers, provider)
        const listed = connectionModels(settings.connections, provider).catalog
        // Read in this run, or not yet, or the agent could not say: on the user's own list, always read.
        const state = usable && listed ? catalogs[provider].state : 'live'
        return (
          <div key={provider} className="flex min-w-0 flex-col">
            <div className="flex h-10 items-center gap-2 border-b bg-muted/50 px-3 text-sm text-muted-foreground">
              <StatusDot status={usable ? 'ok' : 'off'} />
              {providerName(provider)}
              <AgentBetaBadge provider={provider} />
              {usable && listed && <CatalogSpinner provider={provider} catalog={catalogs[provider]} />}
            </div>
            {state === 'loading' ? (
              <CatalogLoading className="h-10 px-3" />
            ) : state === 'failed' ? (
              <CatalogError provider={provider} catalog={catalogs[provider]} onConfigure={() => onConfigure(provider)} className="p-3" />
            ) : usable || !providers.length ? (
              <div className="flex flex-col divide-y">
                {choices
                  .filter((c) => c.provider === provider)
                  .map((c) => {
                    const inLoadout = loadout.some((m) => m.provider === provider && m.model === c.id)
                    return (
                      <button
                        key={c.id}
                        type="button"
                        draggable
                        title={inLoadout ? 'In the loadout: click to remove' : full ? 'The loadout is full: drop it on a slot to replace it' : 'Add to the loadout'}
                        onDragStart={(e) => {
                          e.dataTransfer.setData(MODEL_DRAG_TYPE, JSON.stringify({ provider, model: c.id } satisfies ModelDrag))
                          e.dataTransfer.effectAllowed = 'move'
                        }}
                        onClick={() => toggle(provider, c.id)}
                        className={cn(
                          'group flex h-10 items-center gap-2 px-3 text-left text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted/50',
                          full && !inLoadout && 'cursor-grab'
                        )}
                      >
                        <CutText text={c.label} />
                        {c.isNew && <Badge variant="secondary">New</Badge>}
                        {inLoadout && <CheckIcon className="size-3.5 shrink-0 text-muted-foreground" />}
                        <GripVerticalIcon className="ml-auto size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                      </button>
                    )
                  })}
              </div>
            ) : (
              <Button variant="quiet" className="m-1" onClick={() => onConfigure(provider)}>
                Configure {providerName(provider)}
              </Button>
            )}
          </div>
        )
      })}
    </div>
  )
}
