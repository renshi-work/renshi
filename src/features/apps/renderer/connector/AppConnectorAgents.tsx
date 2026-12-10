import { Fragment } from 'react'
import { InfoIcon } from 'lucide-react'
import { AGENT_NAMES, PROVIDER_IDS, providerUsable } from '../../../agents/shared'
import type { AgentConnectors, ConnectorUse, AppInstallation } from '../../shared'
import type { ProviderId } from '../../../../shared/core/agents'
import { Card } from '@renshi/design/components/card'
import { Item, ItemActions, ItemContent, ItemSeparator } from '@renshi/design/components/item'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { useProviders } from '../../../agents/renderer'
import { saveSettings } from '@/hooks/use-settings'
import { connectorUseOf } from '../apps'

const LABEL = 'text-xs font-medium text-muted-foreground'

/**
 * "Connector each agent uses": one row per agent set up in Settings → Agents, its name and the same toggle,
 * Its own | This app's; "Its own" is disabled for an agent with no connector of its own to the service. The
 * "i" beside the title compares the two (account, permissions) and says where each agent's own one comes from.
 */
export function AppConnectorAgents({ installation, service, own }: { installation: AppInstallation; service: string; own: AgentConnectors }) {
  const providers = useProviders()
  const agents = PROVIDER_IDS.filter((p) => providerUsable(providers, p))
  const account = installation.keyChecks ? Object.values(installation.keyChecks).find((c) => c.ok) : undefined
  const ours = account?.account ? `${account.account}${account.user ? `, as ${account.user}` : ''}` : installation.name
  const pick = (provider: ProviderId, use: ConnectorUse) =>
    saveSettings({ type: 'app.connector.agent', installation: installation.id, provider, use })

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <h2 className={LABEL}>Connector each agent uses</h2>
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-label="What the two connectors are" className="rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <InfoIcon className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="start" className="flex max-w-none flex-col p-3">
            <div className="grid grid-cols-[auto_auto_auto] gap-x-4 gap-y-1 text-xs">
              <span />
              <span className="font-medium">Its own</span>
              <span className="font-medium">This app's</span>
              <span className="opacity-70">Account</span>
              <span>The agent's</span>
              <span>{ours}</span>
              <span className="opacity-70">Permissions</span>
              <span>Set in the agent</span>
              <span>The tools below</span>
            </div>
            {agents.length > 0 && (
              <div className="mt-2 grid grid-cols-[auto_auto] gap-x-6 gap-y-1 self-stretch border-t border-current/15 pt-2 text-xs">
                {agents.map((p) => (
                  <Fragment key={p}>
                    <span>{AGENT_NAMES[p]}</span>
                    <span className="justify-self-end opacity-70">{own[p] ? `Its own from ${own[p].from}` : 'None of its own'}</span>
                  </Fragment>
                ))}
              </div>
            )}
          </TooltipContent>
        </Tooltip>
      </div>
      <Card className="gap-0 py-0">
        {agents.map((provider, i) => {
          const has = !!own[provider]
          const use = connectorUseOf(installation, provider, has)
          const ownItem = (
            <ToggleGroupItem value="own" disabled={!has}>
              Its own
            </ToggleGroupItem>
          )
          return (
            <Fragment key={provider}>
              {i > 0 && <ItemSeparator className="my-0" />}
              <Item size="sm" className="rounded-none">
                <ItemContent>
                  <span className="text-sm font-medium">{AGENT_NAMES[provider]}</span>
                </ItemContent>
                <ItemActions>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={use}
                    aria-label={`Connector ${AGENT_NAMES[provider]} uses`}
                    onValueChange={(v) => v && v !== use && pick(provider, v as ConnectorUse)}
                  >
                    {has ? (
                      ownItem
                    ) : (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          {/* A disabled button gets no pointer events: the tooltip hangs on its wrapper. */}
                          <span className="inline-flex">{ownItem}</span>
                        </TooltipTrigger>
                        <TooltipContent>
                          {AGENT_NAMES[provider]} has no {service} connector of its own.
                        </TooltipContent>
                      </Tooltip>
                    )}
                    <ToggleGroupItem value="ours">This app's</ToggleGroupItem>
                  </ToggleGroup>
                </ItemActions>
              </Item>
            </Fragment>
          )
        })}
      </Card>
    </section>
  )
}
