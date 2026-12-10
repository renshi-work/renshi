import type { ReactNode } from 'react'
import type { ProviderId } from '../../../shared/core/agents'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { providerName } from '../shared'
import { AgentBetaBadge } from './AgentBetaBadge'

/** Settings → Agents' + (and its empty state's button): the agents without a tab; a pick gives it one. */
export function AddAgentMenu({ agents, onAdd, children }: { agents: ProviderId[]; onAdd: (id: ProviderId) => void; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuGroup>
          {agents.map((id) => (
            <DropdownMenuItem key={id} onSelect={() => onAdd(id)}>
              {providerName(id)}
              <AgentBetaBadge provider={id} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
