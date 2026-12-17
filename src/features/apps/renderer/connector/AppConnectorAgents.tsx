import { useState } from 'react'
import { ChevronDownIcon } from 'lucide-react'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renshi/design/components/tooltip'
import { saveSettings } from '@/hooks/use-settings'
import { cn } from '@/lib/utils'
import type { ProviderId } from '../../../../shared/core/agents'
import { AgentMark } from '../../../agents/renderer'
import { AGENT_NAMES } from '../../../agents/shared'
import type { AgentConnectors, AppConnectorState, ConnectorUse } from '../../shared'
import { agentsLine, connectorUseOf } from '../apps'

/**
 * The last line of a vendor's card: which server to the service each agent uses ("Claude Code uses its own · Codex and
 * Copilot use this one"). Unfolded, a row per agent set up: its own or this one, for an agent that has its own.
 */
export function AppConnectorAgents({
  installationId,
  server,
  state,
  service,
  agents,
  own
}: {
  installationId: string
  server: string
  state: AppConnectorState | undefined
  service: string
  agents: ProviderId[]
  own: AgentConnectors[string]
}) {
  const [open, setOpen] = useState(false)
  const choiceOf = (provider: ProviderId) => connectorUseOf(state, provider, !!own[provider])
  const pick = (provider: ProviderId, use: ConnectorUse) => saveSettings({ type: 'app.connector.agent', installation: installationId, server, provider, use })
  return (
    <div className="flex flex-col border-t">
      <button type="button" aria-expanded={open} className="flex h-11 items-center gap-2 px-4 text-left text-sm text-muted-foreground" onClick={() => setOpen(!open)}>
        <span className="min-w-0 flex-1 truncate">{agentsLine(agents, (p) => choiceOf(p) === 'own')}</span>
        <ChevronDownIcon className={cn('size-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="flex flex-col px-4 pb-3">
          {agents.map((provider) => {
            const theirs = own[provider]
            return (
              <div key={provider} className="flex h-9 items-center gap-2 text-sm">
                <AgentMark provider={provider} className="size-4" />
                <span className="flex-1">{AGENT_NAMES[provider]}</span>
                {theirs ? (
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={choiceOf(provider)}
                    aria-label={`${service} tools ${AGENT_NAMES[provider]} uses`}
                    onValueChange={(use) => use && use !== choiceOf(provider) && pick(provider, use as ConnectorUse)}
                  >
                    <Tooltip>
                      <TooltipTrigger asChild>
                        {/* On a wrapper: the tooltip's state would take the place of the item's. */}
                        <span className="inline-flex">
                          <ToggleGroupItem value="own">Its own</ToggleGroupItem>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>
                        {theirs.name}, from {theirs.from}
                      </TooltipContent>
                    </Tooltip>
                    <ToggleGroupItem value="ours">This one</ToggleGroupItem>
                  </ToggleGroup>
                ) : (
                  <span className="text-xs text-muted-foreground">This one</span>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
