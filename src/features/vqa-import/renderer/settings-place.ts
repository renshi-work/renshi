import type { LeftKey } from '../shared'
import { appPage, type SettingsPageId } from '@/settings/page-ids'

export type SettingsPlace = { page: SettingsPageId; target?: string }

/** Where Settings asks for a key again: the agent's tab on Settings → Agents, or the installed app's page. */
export function settingsPlace(key: LeftKey): SettingsPlace {
  if (key.kind === 'agent') return { page: 'agents', target: `agent:${key.provider}` }
  // A key entered while an app was built (a preview's) has no page of its own: the Marketplace lists the apps.
  return key.holderId.startsWith('artifact:') ? { page: 'apps' } : { page: appPage(key.holderId) }
}
