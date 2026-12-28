import { useCallback, useEffect, useState } from 'react'
import { Button } from '@renshi/design/components/button'
import { Card } from '@renshi/design/components/card'
import { Switch } from '@renshi/design/components/switch'
import { saveSettings } from '@/hooks/use-settings'
import { ignore, report } from '@/lib/report'
import { useProviders } from '../../../agents/renderer'
import { PROVIDER_IDS, providerUsable } from '../../../agents/shared'
import {
  connectorOf,
  isRemoteServer,
  isSecretKey,
  refusedKeys,
  runningServers,
  serverKeys,
  serverLabel,
  serverService,
  standingAside,
  type AgentConnectors,
  type AppHolder,
  type AppManifest,
  type AppServerDef
} from '../../shared'
import { keyWithArticle, serverPlace } from '../apps'
import { appsClient } from '../client'
import { AppConnectorAgents } from './AppConnectorAgents'
import { AppConnectorTools } from './AppConnectorTools'

/** A vendor's server by its service, the one of the keys it names ("Odoo's MCP server"), else the app's. */
function vendorServer(manifest: AppManifest, name: string, def = manifest.mcp?.[name]): string {
  const service = (def && serverKeys(def, manifest.keys).find((key) => key.service)?.service) ?? serverService(manifest, name)
  return `${service}'s MCP server`
}

/**
 * The Tools tab of an installation, or of an app being built: a card per server of its app, what the agents may do with
 * its tools. With several, each under its name and where it runs, with a switch that turns it off for the agents.
 * `agents`: each vendor's card also says which server to the service each agent uses (an installation's).
 */
export function AppToolsTab({ holder, manifest, agents = false, onAddKey }: { holder: AppHolder; manifest: AppManifest; agents?: boolean; onAddKey: () => void }) {
  const [own, setOwn] = useState<AgentConnectors | null>(null)
  useEffect(() => {
    if (!agents) return
    let live = true
    void appsClient.agentConnectors(holder.id).then((found) => live && setOwn(found)).catch(ignore)
    return () => {
      live = false
    }
  }, [agents, holder.id])
  return (
    <div className="flex flex-col gap-6">
      {runningServers(manifest).map(({ name, def }) => (
        <ServerTools key={name} name={name} def={def} holder={holder} manifest={manifest} own={own && (own[name] ?? {})} onAddKey={onAddKey} />
      ))}
    </div>
  )
}

function ServerTools({
  name,
  def,
  holder,
  manifest,
  own,
  onAddKey
}: {
  name: string
  def: AppServerDef
  holder: AppHolder
  manifest: AppManifest
  /** The agents' own servers to the service; null until read, or where they are not shown. */
  own: AgentConnectors[string] | null
  onAddKey: () => void
}) {
  const providers = useProviders()
  const state = connectorOf(holder, name)
  const [refreshing, setRefreshing] = useState(false)
  // Read once: the tools added since the tab was last opened stay New while it shows.
  const [seenAt] = useState(() => state?.seenAt ?? 0)
  const several = runningServers(manifest).length > 1
  const service = serverService(manifest, name)
  const keys = serverKeys(def, manifest.keys)
  const lacking = keys.filter((key) => !holder.keys?.includes(key.name))
  // A server found not to be there (one waiting for an optional key is asked anyway) says so instead of asking for its key.
  const missing = lacking.find(isSecretKey) ?? lacking[0]
  const refused = refusedKeys(holder.keyChecks)
  const off = !!state?.off
  const listed = !!state?.tools || !!state?.error

  useEffect(() => saveSettings({ type: 'app.connector.seen', installation: holder.id, server: name }), [holder.id, name])

  const refresh = useCallback(() => {
    setRefreshing(true)
    report(appsClient.refreshConnector(holder.id, name).finally(() => setRefreshing(false)), 'Could not list the tools')
  }, [holder.id, name])

  // Nothing listed yet though it could be (a key just entered, an app being built that no check_app ran): now.
  const toList = !off && !missing && !listed
  useEffect(() => {
    if (toList) void appsClient.refreshConnector(holder.id, name).catch(ignore)
  }, [toList, holder.id, name])

  const turn = (on: boolean) => {
    saveSettings({ type: 'app.connector.off', installation: holder.id, server: name, off: !on })
    if (on && !missing) refresh()
  }

  // Tools standing in for a vendor's server that is given: the agents get that one's, these wait.
  const aside = standingAside(manifest, holder, name)
  // A vendor's server and the app's tools standing in for it read as such: "Odoo's MCP server", "Odoo Project's tools".
  const standsIn = !isRemoteServer(def) && 'insteadOf' in def && !!def.insteadOf
  const stoodFor = runningServers(manifest).some(({ def: other }) => 'insteadOf' in other && other.insteadOf === name)
  const label = standsIn ? `${manifest.name}'s tools` : stoodFor ? vendorServer(manifest, name, def) : (serverLabel(manifest, name) ?? manifest.name)
  const place = serverPlace(def, holder.keyValues)
  const agents = PROVIDER_IDS.filter((p) => providerUsable(providers, p))
  return (
    <section className="flex flex-col gap-2">
      {/* The only one left off (its app had several before) can be turned on again too. */}
      {(several || off) && (
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-medium">{label}</h2>
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{place}</span>
          <Switch checked={!off} aria-label={`${label} for your agents`} onCheckedChange={turn} />
        </div>
      )}
      {off ? (
        <Card size="sm">
          <p className="px-4 text-muted-foreground">Off for your agents</p>
        </Card>
      ) : missing && state?.error !== 'missing' ? (
        <Card size="sm">
          <div className="flex items-center gap-2 px-4">
            <span>Add {keyWithArticle(missing)} to connect</span>
            <Button variant="outline" size="xs" onClick={onAddKey}>
              Add key
            </Button>
          </div>
        </Card>
      ) : (
        <AppConnectorTools
          holderId={holder.id}
          server={name}
          state={state}
          service={service}
          keyRefused={several ? keys.some((key) => refused.includes(key.name)) : refused.length > 0}
          refreshing={refreshing || !listed}
          seenAt={seenAt}
          local={!isRemoteServer(def)}
          aside={aside && vendorServer(manifest, aside)}
          onRetry={refresh}
        >
          {own && agents.length > 0 && isRemoteServer(def) && (
            <AppConnectorAgents installationId={holder.id} server={name} state={state} service={service} agents={agents} own={own} />
          )}
        </AppConnectorTools>
      )}
    </section>
  )
}
