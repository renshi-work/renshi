import { FolderIcon, LayersIcon } from 'lucide-react'
import { Switch } from '@renshi/design/components/switch'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import type { TracingSettings } from '../shared'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { useProjects } from '@/hooks/use-projects'
import { saveSettings, useSettings } from '@/hooks/use-settings'

/**
 * All projects / Selected projects, then, for Selected, one switch per project in the sidebar's order: the same switch
 * as the project's Tracing tab (`ProjectSettings.traced`).
 */
export function TracingProjects({ tracing }: { tracing: TracingSettings }) {
  const settings = useSettings()
  const projects = useProjects()
  return (
    <>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={tracing.scope}
        onValueChange={(v) => v && saveSettings({ type: 'tracing.set', patch: { scope: v as TracingSettings['scope'] } })}
      >
        <ToggleGroupItem value="all">
          <LayersIcon data-icon="inline-start" />
          All projects
        </ToggleGroupItem>
        <ToggleGroupItem value="selected">
          <FolderIcon data-icon="inline-start" />
          Selected projects
        </ToggleGroupItem>
      </ToggleGroup>
      {tracing.scope === 'selected' && projects.length > 0 && (
        <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
          {projects.map((p) => (
            <label key={p.path} className="flex h-12 items-center gap-2.5 px-4 text-sm">
              <ProjectAvatar path={p.path} size="md" />
              <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
              <Switch
                aria-label={`Trace ${p.name}`}
                checked={settings.projects[p.path]?.traced === true}
                onCheckedChange={(traced) => saveSettings({ type: 'tracing.project', project: p.path, traced })}
              />
            </label>
          ))}
        </div>
      )}
    </>
  )
}
