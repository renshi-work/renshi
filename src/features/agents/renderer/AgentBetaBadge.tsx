import type { ProviderId } from '../../../shared/core/agents'
import { Badge } from '@renshi/design/components/badge'
import { BETA_AGENTS } from '../shared'

/** "Beta" after the name of an agent still in beta (`BETA_AGENTS`); nothing for the others. */
export function AgentBetaBadge({ provider }: { provider: ProviderId }) {
  if (!BETA_AGENTS[provider]) return null
  return <Badge variant="secondary">Beta</Badge>
}
