import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { Skeleton } from '@renshi/design/components/skeleton'
import { Switch } from '@renshi/design/components/switch'
import { TRACING_TOOLS, TRACING_TOOL_IDS, type TracingToolId } from '../shared'
import { SettingRow } from '@/settings/SettingRow'
import { SettingsPage } from '@/settings/SettingsPage'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { TracingConnection } from './TracingConnection'
import { TracingProjects } from './TracingProjects'
import { useTracingState } from './use-tracing-state'

/**
 * Settings → Tracing, top to bottom in the order of the setup: the switch, the tool, its connection and status, what is
 * sent, from which projects. Nothing is disabled: the connection can be filled and tested with the switch off.
 */
export function TracingSettingsPage() {
  const { tracing } = useSettings()
  const state = useTracingState()
  return (
    <SettingsPage title="Tracing" description="See what the agents did, step by step, in your own tracing tool.">
      <SettingRow id="tracing-enabled" label="Send traces" description="Each turn, model call and tool call of your chats, sent to the tool below.">
        <Switch aria-label="Send traces" checked={tracing.enabled} onCheckedChange={(enabled) => saveSettings({ type: 'tracing.set', patch: { enabled } })} />
      </SettingRow>
      <SettingRow id="tracing-tool" label="Tracing tool">
        <Select value={tracing.tool} onValueChange={(tool) => saveSettings({ type: 'tracing.set', patch: { tool: tool as TracingToolId } })}>
          <SelectTrigger className="w-56" aria-label="Tracing tool">
            <SelectValue>{TRACING_TOOLS[tracing.tool].name}</SelectValue>
          </SelectTrigger>
          <SelectContent align="end">
            {TRACING_TOOL_IDS.map((id) => (
              <SelectItem key={id} value={id}>
                <span className="flex flex-col">
                  <span>{TRACING_TOOLS[id].name}</span>
                  {TRACING_TOOLS[id].note && <span className="text-xs text-muted-foreground">{TRACING_TOOLS[id].note}</span>}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>
      <SettingRow id="tracing-connection" stacked label="Connection">
        {state ? <TracingConnection tracing={tracing} state={state} /> : <Skeleton className="h-32 w-full" />}
      </SettingRow>
      <SettingRow
        id="tracing-contents"
        label="Include prompts and tool contents"
        description="Your messages, the agent’s answers, tool inputs and outputs. Off: only names, timings, models and token counts."
      >
        <Switch
          aria-label="Include prompts and tool contents"
          checked={tracing.includeContents}
          onCheckedChange={(includeContents) => saveSettings({ type: 'tracing.set', patch: { includeContents } })}
        />
      </SettingRow>
      <SettingRow id="tracing-projects" stacked label="Projects" description="All projects also covers sessions with no project.">
        <TracingProjects tracing={tracing} />
      </SettingRow>
    </SettingsPage>
  )
}
