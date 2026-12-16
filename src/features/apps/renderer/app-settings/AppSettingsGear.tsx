import { useState } from 'react'
import { SettingsIcon } from 'lucide-react'
import { projectProblem, type AppInstallation, type AppSettingDef } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Field, FieldLabel } from '@renshi/design/components/field'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Separator } from '@renshi/design/components/separator'
import { ProjectAvatar } from '@/components/ProjectAvatar'
import { useProjects } from '@/hooks/use-projects'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { placeName } from '@/lib/sessions'
import { useAppLocation } from '../host/AppBar'
import { useApp } from '../use-apps'
import { appViewActions, viewHistory } from '../views/app-views'
import { AppSettingControl, type AppSettingOf } from './AppSettingControl'

const SETTINGS_PATH = '/settings'

/**
 * The gear in a view's row: the settings Renshi draws for the app, over the view, for the project on screen, each change
 * showing behind at once; or, for an app with a settings page of its own, that page in the view. None for an app without.
 */
export function AppSettingsGear({ installation, slot, project }: { installation: AppInstallation; /** The view's place (`viewSlot`). */ slot: string; /** The session's project. */ project?: string }) {
  const manifest = useApp(installation.app)?.manifest
  const { path, go } = useAppLocation()
  if (manifest?.settings) {
    const there = path.split('?')[0] === SETTINGS_PATH
    return (
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Settings"
        aria-pressed={there}
        className="aria-pressed:bg-muted"
        onClick={() => (there ? go(-1) : viewHistory(slot).goTo(SETTINGS_PATH))}
      >
        <SettingsIcon />
      </Button>
    )
  }
  const fields = manifest?.fields ?? []
  if (!fields.length) return null
  return <FieldsGear installation={installation} fields={fields} project={project} repository={manifest?.repository} />
}

function FieldsGear({ installation, fields, project, repository }: { installation: AppInstallation; fields: AppSettingDef[]; project?: string; repository?: boolean }) {
  const [open, setOpen] = useState(false)
  useOverlayHold(open)
  const projects = useProjects()
  const known = projects.find((p) => p.path === project)
  const perProject = known && !projectProblem({ repository }, known) ? fields.filter((f) => f.per === 'project') : []
  const appWide = fields.filter((f) => f.per !== 'project')
  const openInSettings = () => {
    setOpen(false)
    appViewActions()?.settings(installation.id, 'tab:settings')
  }
  const gear = (
    <Button variant="ghost" size="icon-xs" aria-label="Settings">
      <SettingsIcon />
    </Button>
  )
  // Nothing to set here (no project on screen): the app's page has every project's.
  if (!perProject.length && !appWide.length) {
    return (
      <Button variant="ghost" size="icon-xs" aria-label="Settings" onClick={openInSettings}>
        <SettingsIcon />
      </Button>
    )
  }
  const of: AppSettingOf = { source: { kind: 'installation', installationId: installation.id }, holderId: installation.id, values: installation.settings }
  return (
    // Modal: a press on the app's page, a frame of its own, would not be seen here and leave it open.
    <Popover modal open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{gear}</PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-3 p-3">
        {perProject.length > 0 && known && (
          <>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <ProjectAvatar path={known.path} />
              <span className="truncate">{placeName(known.path, projects)}</span>
            </div>
            {perProject.map((field) => (
              <GearField key={field.id} of={of} field={field} project={known.path} />
            ))}
          </>
        )}
        {perProject.length > 0 && appWide.length > 0 && <Separator />}
        {appWide.length > 0 && <div className="text-xs text-muted-foreground">Every project</div>}
        {appWide.map((field) => (
          <GearField key={field.id} of={of} field={field} />
        ))}
        <Separator />
        <Button variant="ghost" size="sm" className="-mx-1 -mb-1 justify-start font-normal" onClick={openInSettings}>
          Open in Settings
        </Button>
      </PopoverContent>
    </Popover>
  )
}

function GearField({ of, field, project }: { of: AppSettingOf; field: AppSettingDef; project?: string }) {
  const id = `gear-${field.id}`
  return (
    <Field orientation={field.type === 'switch' ? 'horizontal' : 'vertical'} className={field.type === 'switch' ? undefined : 'gap-1.5'}>
      <FieldLabel htmlFor={id} className="font-normal">
        {field.label}
      </FieldLabel>
      <AppSettingControl of={of} field={field} project={project} id={id} label={field.label} />
    </Field>
  )
}
