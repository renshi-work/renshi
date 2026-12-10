import { PROVIDER_IDS, providerUsable } from '../../../agents/shared'
import { useProviders } from '../../../agents/renderer'
import { announceInstalled } from '../apps'
import { appsClient } from '../client'
import { settingsClient } from '@/lib/clients'

/** After an update that brought a connector: the install toast's twin for each installation it reached. */
export function useAnnounceConnectors() {
  const providers = useProviders()
  return async (appId: string, installations: string[]) => {
    if (!installations.length) return
    const [manifest, { apps }] = await Promise.all([appsClient.manifest(appId), settingsClient.get()])
    const agents = PROVIDER_IDS.filter((p) => providerUsable(providers, p))
    for (const id of installations) {
      const found = apps.find((a) => a.id === id)
      if (found) void announceInstalled(found, manifest, agents, true)
    }
  }
}
