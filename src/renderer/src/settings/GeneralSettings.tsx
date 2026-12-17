import { useState } from 'react'
import { ExternalLinkIcon } from 'lucide-react'
import type { Settings } from '../../../shared/app-settings'
import { PRIVACY_POLICY_URL, telemetryNotice } from '../../../shared/core/telemetry'
import { Button } from '@renshi/design/components/button'
import { Input } from '@renshi/design/components/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { Switch } from '@renshi/design/components/switch'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import { DraftInput } from '@/settings/DraftInput'
import { applySettings, saveSettings, useSettings } from '@/hooks/use-settings'
import { useTelemetryScope } from '@/hooks/use-telemetry-scope'
import { systemClient } from '@/lib/clients'
import { isMac } from '@/lib/platform'
import { report, showError } from '@/lib/report'
import { shortcutLabel } from '@/lib/shortcuts'
import type { SettingsPageProps } from '@/settings/page-entry'

/** Settings → General, then the rows features add to it (Updates). */
export function GeneralSettings({ rows }: SettingsPageProps) {
  const settings = useSettings()
  const scope = useTelemetryScope()
  const notice = scope && telemetryNotice(scope)
  return (
    <SettingsPage title="General">
      <SettingRow id="your-name" label="Your name" description="The agent calls you by this name.">
        <UserNameInput key={settings.userName} name={settings.userName ?? ''} onSave={(name) => saveSettings({ type: 'user.name', name })} />
      </SettingRow>
      <SettingRow id="feedback-email" label="Email for feedback" description="Optional. Sent only with the feedback you send, so the Renshi team can reply.">
        <DraftInput
          key={settings.feedbackEmail}
          className="w-56"
          mono={false}
          type="email"
          autoComplete="email"
          aria-label="Email for feedback"
          placeholder="you@example.com"
          value={settings.feedbackEmail ?? ''}
          onCommit={(email) => applySettings({ type: 'feedback.email', email }).catch((err: unknown) => showError('Could not save the email', err))}
        />
      </SettingRow>
      <SettingRow
        id="send-with"
        label="Send messages with"
        description={
          settings.sendWith === 'enter'
            ? `Enter sends. ${shortcutLabel('shift+enter')} adds a new line.`
            : `${shortcutLabel('mod+enter')} sends. Enter adds a new line.`
        }
      >
        <Select value={settings.sendWith} onValueChange={(v) => saveSettings({ type: 'preference', key: 'sendWith', value: v as Settings['sendWith'] })}>
          <SelectTrigger className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="enter">Enter</SelectItem>
              <SelectItem value="mod-enter">{shortcutLabel('mod+enter')}</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingRow id="open-at-login" label="Open Renshi when you log in" description="It starts without its window, so routines run from the moment your computer is on.">
        <Switch checked={settings.openAtLogin} onCheckedChange={(openAtLogin) => saveSettings({ type: 'preference', key: 'openAtLogin', value: openAtLogin })} />
      </SettingRow>
      {!isMac && (
        <SettingRow id="keep-running" label="Keep running when the window is closed" description="Renshi stays in the system tray, so routines still run.">
          <Switch checked={settings.keepRunning} onCheckedChange={(keepRunning) => saveSettings({ type: 'preference', key: 'keepRunning', value: keepRunning })} />
        </SettingRow>
      )}
      <SettingRow
        id="keep-awake"
        label="Keep the computer awake while agents run"
        description="Long test runs keep going when you step away. Released as soon as no agent is running."
      >
        <Switch checked={settings.keepAwake} onCheckedChange={(keepAwake) => saveSettings({ type: 'preference', key: 'keepAwake', value: keepAwake })} />
      </SettingRow>
      <SettingRow
        id="expand-tools"
        label="Expand tool calls"
        description="Show each turn's work in full, while the agent works too, and each tool call's input and output, instead of collapsed lines."
      >
        <Switch checked={settings.expandToolCalls} onCheckedChange={(expandToolCalls) => saveSettings({ type: 'preference', key: 'expandToolCalls', value: expandToolCalls })} />
      </SettingRow>
      {notice && (
        <SettingRow id="data-sent" label="Data sent to the Renshi team" description={notice.row}>
          <Button variant="outline" size="sm" onClick={() => report(systemClient.openExternal(PRIVACY_POLICY_URL), 'Could not open the link')}>
            Privacy policy
            <ExternalLinkIcon data-icon="inline-end" />
          </Button>
        </SettingRow>
      )}
      {rows}
    </SettingsPage>
  )
}

/** Saved on Enter or when it loses focus; emptied, it puts the saved name back. */
function UserNameInput({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [value, setValue] = useState(name)
  const save = () => {
    const trimmed = value.trim()
    if (!trimmed) setValue(name)
    else if (trimmed !== name) onSave(trimmed)
  }
  return (
    <Input
      className="w-56"
      value={value}
      aria-label="Your name"
      autoComplete="given-name"
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}
