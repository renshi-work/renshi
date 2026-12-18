import { Fragment, useEffect, useRef } from 'react'
import { appFields, writingDefaultLabel, type AppManifest, type AppSettingDef } from '../../shared'
import { useProviders } from '../../../agents/renderer'
import { providerUsable, writingAgents } from '../../../agents/shared'
import { useSettings } from '@/hooks/use-settings'
import { Card } from '@renshi/design/components/card'
import { FieldDescription, FieldTitle } from '@renshi/design/components/field'
import { Separator } from '@renshi/design/components/separator'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { useProjects } from '@/hooks/use-projects'
import { cn } from '@/lib/utils'
import { AppSettingControl, type AppSettingOf } from './AppSettingControl'

/** The target of an app's page that shows one of its settings (Settings' search, the agent's link). */
export const settingTarget = (id: string) => `setting:${id}`

/** The agent that writes for an app whose "Writing help" is unset: the first ready of `writingAgents`, named. */
function useWritingDefault(): string {
  const providers = useProviders()
  const { loadout } = useSettings()
  return writingDefaultLabel(writingAgents(loadout).find((id) => providerUsable(providers, id)))
}

/**
 * The settings Renshi draws for an app, on its page and in its preview: its own (manifest `settings` as a list), then
 * Renshi's for it (`appFields`: "Writing help" for an app with `write`, also beside an app's own settings page), one card
 * each, with the projects one under the other where a setting is kept per project. `target`: the one to bring into
 * view, lit for a moment.
 */
export function AppSettingsCards({ manifest, of, target }: { manifest: Pick<AppManifest, 'fields' | 'write' | 'repository' | 'places'>; of: AppSettingOf; target?: { id: string; nonce: number } }) {
  const writingDefault = useWritingDefault()
  return (
    <div className="flex flex-col gap-4">
      {appFields(manifest, writingDefault).map((field) => (
        <SettingCard key={field.id} manifest={manifest} of={of} field={field} asked={target?.id === settingTarget(field.id) ? target.nonce : undefined} />
      ))}
    </div>
  )
}

const LIT = ['bg-accent']

function SettingCard({ manifest, of, field, asked }: { manifest: Pick<AppManifest, 'repository' | 'places'>; of: AppSettingOf; field: AppSettingDef; asked: number | undefined }) {
  const projects = useProjects()
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = card.current
    if (asked === undefined || !el) return
    el.scrollIntoView({ block: 'center' })
    el.classList.add(...LIT)
    const timer = setTimeout(() => el.classList.remove(...LIT), 1200)
    return () => {
      clearTimeout(timer)
      el.classList.remove(...LIT)
    }
  }, [asked])
  const about = (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <FieldTitle>{field.label}</FieldTitle>
      {field.description && <FieldDescription>{field.description}</FieldDescription>}
    </div>
  )
  if (field.per !== 'project') {
    return (
      <Card ref={card} className="transition-colors duration-700">
        <div className="flex items-center gap-4 px-4">
          {about}
          <div className={cn('flex min-w-0 justify-end', field.type === 'switch' ? 'shrink-0' : 'w-72')}>
            <AppSettingControl of={of} field={field} label={field.label} />
          </div>
        </div>
      </Card>
    )
  }
  return (
    <Card ref={card} padding="none" className="transition-colors duration-700">
      <div className="p-4">{about}</div>
      {projects.map((project) => (
        <Fragment key={project.path}>
          <Separator />
          <div className="flex items-center gap-2 px-4 py-2.5">
            <ProjectAvatar path={project.path} />
            <span className="min-w-0 flex-1 truncate text-sm">{project.name}</span>
            <div className={cn('flex min-w-0 justify-end', field.type === 'switch' ? 'shrink-0' : 'w-72')}>
              <AppSettingControl of={of} field={field} project={project.path} label={`${field.label}, ${project.name}`} />
            </div>
          </div>
        </Fragment>
      ))}
      {projects.length === 0 && (
        <>
          <Separator />
          <p className="px-4 py-3 text-sm text-muted-foreground">{manifest.repository ? 'No project that is a Git repository yet' : 'No project yet'}</p>
        </>
      )}
    </Card>
  )
}
