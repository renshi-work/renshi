import { useEffect, useState } from 'react'
import { PROVIDER_IDS, providerUsable } from '../../../agents/shared'
import type { AgentConnectors, AppInstallation } from '../../shared'
import { AppConnectorAgents } from './AppConnectorAgents'
import { AppConnectorTools } from './AppConnectorTools'
import { useProviders } from '../../../agents/renderer'
import { saveSettings } from '@/hooks/use-settings'
import { connectorUseOf } from '../apps'
import { appsClient } from '../client'
import { ignore, report } from '@/lib/report'

/**
 * An installation's Connector tab: which connector each agent uses for the service, then what the agent may do
 * with this app's. With every agent on its own, the tools give way to one quiet line (their settings are kept).
 * Opening the tab marks the tools Linear added as seen (they stay "New" while it shows).
 */
export function AppConnectorTab({ installation, service, keyRefused }: { installation: AppInstallation; service: string; keyRefused: boolean }) {
  const providers = useProviders()
  const [own, setOwn] = useState<AgentConnectors | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  // Read once: the tools added since the tab was last opened stay New while it shows.
  const [seenAt] = useState(() => installation.connector?.seenAt ?? 0)

  useEffect(() => {
    let live = true
    void appsClient.agentConnectors(installation.id).then((found) => live && setOwn(found)).catch(ignore)
    saveSettings({ type: 'app.connector.seen', installation: installation.id })
    return () => {
      live = false
    }
  }, [installation.id])

  const retry = () => {
    setRefreshing(true)
    report(appsClient.refreshConnector(installation.id).finally(() => setRefreshing(false)), 'Could not refresh the connector')
  }

  if (!own) return null
  const agents = PROVIDER_IDS.filter((p) => providerUsable(providers, p))
  const used = agents.some((p) => connectorUseOf(installation, p, !!own[p]) === 'ours')

  return (
    <div className="flex flex-col gap-6">
      <AppConnectorAgents installation={installation} service={service} own={own} />
      {used ? (
        <AppConnectorTools
          installation={installation}
          service={service}
          keyRefused={keyRefused}
          refreshing={refreshing}
          seenAt={seenAt}
          onRetry={retry}
        />
      ) : (
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-medium text-muted-foreground">This app's connector</h2>
          <p className="text-sm text-muted-foreground">No agent uses this app's connector. Its tools appear here when one does.</p>
        </section>
      )}
    </div>
  )
}
