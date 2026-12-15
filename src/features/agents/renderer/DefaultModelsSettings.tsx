import type { PermissionMode } from '../../../shared/core/agents'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { AgentModelColumns } from './AgentModelColumns'
import { ModelLoadout } from './ModelLoadout'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { PROVIDER_IDS, permissionLabel, providerUsable } from '../shared'
import { DEFAULT_PERMISSION_CHOICES, defaultPermissionLine } from './pickers'
import { useCatalogs } from './use-catalogs'
import { useProviders } from './use-providers'
import type { SettingsPageId } from '@/settings/page-ids'

/**
 * Default models: the loadout (the models the pickers offer first, the first one being what
 * new sessions start with), every agent's models to fill it from, and the other defaults new
 * sessions and chats start with.
 */
export function DefaultModelsSettings({ onNavigate }: { onNavigate: (page: SettingsPageId, target?: string) => void }) {
  const settings = useSettings()
  const providers = useProviders()
  const connected = PROVIDER_IDS.filter((id) => providerUsable(providers, id))
  const runs = defaultPermissionLine(useCatalogs(), settings, settings.defaultPermissionMode, connected)

  return (
    <SettingsPage title="Default models" description="What new sessions start with. The model, effort and permissions can still be changed per session.">
      <SettingRow
        id="loadout"
        stacked
        label="Loadout"
        description="The models the model picker offers first; the first one is the default. Drag models in from the lists below, or click one to add or remove it. Click a slot to set its effort and Fast."
      >
        <ModelLoadout />
        {/* "Configure ‹agent›" opens that agent's tab on Agents, at its sign-in. */}
        <AgentModelColumns onConfigure={(provider) => onNavigate('agents', `agent:${provider}`)} />
      </SettingRow>
      <SettingRow
        id="default-permissions"
        label="Default permissions"
        description={
          <>
            How much the agent may do without asking in a new session or chat. An agent that does not have the mode you pick runs the closest one it has.
            {runs && <span className="mt-1 block text-foreground">{runs}</span>}
          </>
        }
      >
        <Select value={settings.defaultPermissionMode} onValueChange={(v) => saveSettings({ type: 'default-permissions', mode: (v || 'auto') as PermissionMode })}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {/* Claude Code has every mode, so they go by its names. */}
              {DEFAULT_PERMISSION_CHOICES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {permissionLabel('claude', mode)}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </SettingRow>
    </SettingsPage>
  )
}
