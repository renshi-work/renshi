import type { PermissionMode } from '../../../shared/core/agents'
import { DEFAULT_SETTINGS } from '../../../shared/settings'
import { Switch } from '@renshi/design/components/switch'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { AgentModelColumns } from './AgentModelColumns'
import { ModelLoadout } from './ModelLoadout'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { PERMISSIONS } from './pickers'
import type { SettingsPageId } from '@/settings/page-ids'

/**
 * Default models: the loadout (the models the pickers offer first, the first one being what
 * new sessions start with), every agent's models to fill it from, and the other defaults new
 * sessions and chats start with.
 */
export function DefaultModelsSettings({ onNavigate }: { onNavigate: (page: SettingsPageId, target?: string) => void }) {
  const settings = useSettings()

  return (
    <SettingsPage title="Default models" description="What new sessions start with. The model, effort and permissions can still be changed per session.">
      <SettingRow
        id="loadout"
        stacked
        label="Loadout"
        description="The models the model picker offers first; the first one is the default. Drag models in from the lists below, or click one to add or remove it. Click a slot to change its effort."
      >
        <ModelLoadout />
        {/* "Configure ‹agent›" opens that agent's tab on Agents, at its sign-in. */}
        <AgentModelColumns onConfigure={(provider) => onNavigate('agents', `agent:${provider}`)} />
      </SettingRow>
      <SettingRow
        id="default-permissions"
        label="Default permissions"
        description="How much the agent may do in the project folder without asking. Browser actions never need approval. Auto is Claude Code only; other agents run it as Auto-accept edits."
      >
        <Select value={settings.defaultPermissionMode} onValueChange={(v) => saveSettings({ type: 'default-permissions', mode: (v || DEFAULT_SETTINGS.defaultPermissionMode) as PermissionMode })}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {PERMISSIONS.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingRow
        id="claude-fast"
        label="Claude Code fast mode"
        description="Faster output from the same model for new Claude Code sessions. Can also be switched per session from the model picker."
      >
        <Switch
          checked={!!settings.agents.claude.fast}
          onCheckedChange={(enabled) => saveSettings({ type: 'fast-mode', enabled })}
        />
      </SettingRow>
    </SettingsPage>
  )
}
