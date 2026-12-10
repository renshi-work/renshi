import { ChevronDownIcon, PlusIcon } from 'lucide-react'
import { PROVIDER_IDS } from '../shared'
import type { ProviderId } from '../../../shared/core/agents'
import { Button } from '@renshi/design/components/button'
import { AgentBetaBadge } from './AgentBetaBadge'
import { AgentMark } from './AgentMark'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { useProviders } from './use-providers'
import { providerName, providerUsable } from '../shared'

/**
 * The agent a session or chat runs on, shown as its mark before the model picker (which only lists this agent's
 * models). Lists the connected agents, plus the one in use when it is not connected any more,
 * then "Add agent…" while some agent is not set up. Once the conversation has started the agent is fixed: the mark
 * alone, in the same place, without a menu.
 */
export function AgentPicker({
  value,
  onChange,
  disabled,
  fixed,
  onAddAgent
}: {
  value: ProviderId
  onChange: (provider: ProviderId) => void
  disabled?: boolean
  /** The conversation has started: no menu. */
  fixed?: boolean
  /** Opens Settings → Agents. */
  onAddAgent?: () => void
}) {
  const providers = useProviders()
  const label = `Agent: ${providerName(value)}`
  if (fixed) {
    return (
      <span role="img" aria-label={label} className="flex h-6 shrink-0 items-center px-2 text-muted-foreground">
        <AgentMark provider={value} />
      </span>
    )
  }
  const shown = PROVIDER_IDS.filter((p) => p === value || providerUsable(providers, p))
  // Not known until the agents have been checked.
  const missing = providers.length > 0 && PROVIDER_IDS.some((p) => !providerUsable(providers, p))
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="quiet" size="xs" disabled={disabled} aria-label={label}>
          <AgentMark provider={value} />
          <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Agent</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={value} onValueChange={(p) => p !== value && onChange(p as ProviderId)}>
            {shown.map((p) => (
              <DropdownMenuRadioItem key={p} value={p}>
                {providerName(p)}
                <AgentBetaBadge provider={p} />
                {providers.length > 0 && !providerUsable(providers, p) && (
                  <span className="text-xs text-muted-foreground">Not connected</span>
                )}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        {missing && onAddAgent && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onAddAgent}>
              <PlusIcon />
              Add agent…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
