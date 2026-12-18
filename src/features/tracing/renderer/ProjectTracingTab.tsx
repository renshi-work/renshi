import { Button } from '@renshi/design/components/button'
import { Switch } from '@renshi/design/components/switch'
import { TRACING_TOOLS } from '../shared'
import { StatusDot, type DotStatus } from '@/components/StatusDot'
import { SettingRow } from '@/settings/SettingRow'
import { SettingRows } from '@/settings/SettingsPage'
import { saveSettings, useSettings } from '@/hooks/use-settings'
import { useTracingState } from './use-tracing-state'

/**
 * A project's Tracing tab: is this project traced, and where to. Its switch is the project's line on Settings →
 * Tracing (`ProjectSettings.traced`); under All projects it is on and locked, the line says why.
 */
export function ProjectTracingTab({ cwd, onOpenTracing }: { cwd: string; onOpenTracing: () => void }) {
  const { tracing, projects } = useSettings()
  const state = useTracingState()
  const all = tracing.scope === 'all'
  const configured = !!state?.configured
  const sending = tracing.enabled && configured
  const dot: DotStatus = !state?.status ? 'off' : state.status.ok ? 'ok' : 'error'
  return (
    <SettingRows>
      <SettingRow
        id="project-tracing"
        label="Trace this project"
        description={
          all ? 'All projects are traced. To decide for this one, choose Selected projects in the tracing settings.' : 'Each turn, model call and tool call of this project’s chats, in every environment.'
        }
      >
        <Switch
          aria-label="Trace this project"
          checked={all || projects[cwd]?.traced === true}
          disabled={all}
          onCheckedChange={(traced) => saveSettings({ type: 'tracing.project', project: cwd, traced })}
        />
      </SettingRow>
      <SettingRow id="project-tracing-sent" label="Sent to">
        <span className="flex items-center gap-2 text-sm">
          {sending ? (
            <>
              <StatusDot status={dot} />
              {TRACING_TOOLS[tracing.tool].name}
            </>
          ) : (
            <span className="text-muted-foreground">Tracing is off</span>
          )}
        </span>
        <Button variant="outline" size="sm" onClick={onOpenTracing}>
          {configured ? 'Tracing settings…' : 'Set up tracing…'}
        </Button>
      </SettingRow>
    </SettingRows>
  )
}
