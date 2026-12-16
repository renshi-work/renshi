import { useState } from 'react'
import { APP_PLACES, appPlaces, projectProblem, viewProjects, type AppInstallation, type AppPlace, type AppView } from '../../shared'
import { AppLogo } from '../AppLogo'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { useApp } from '../use-apps'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { useProjects } from '@/hooks/use-projects'
import { applySettings } from '@/hooks/use-settings'
import { markJustAdded, pageTitle, type ViewDraft } from './app-views'
import { PlaceField, type Where } from './PlaceField'

const LAST_PLACE = 'renshi:add-view-place'

function lastPlace(): Where | null {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_PLACE) ?? 'null') as Pick<AppView, 'place' | 'project' | 'projects'> | null
    return saved && APP_PLACES.includes(saved.place) ? { place: saved.place, projects: viewProjects(saved) } : null
  } catch {
    return null
  }
}

function rememberPlace(where: Where) {
  try {
    localStorage.setItem(LAST_PLACE, JSON.stringify(where))
  } catch {
    // Only a convenience: the next dialog starts on Sidebar.
  }
}

/**
 * "Add view": the page on screen becomes a view of the installation. Name (the page's title, or the
 * name of a view already on this page, else the installation's), then where it shows (`PlaceField`): what the app allows.
 * Places already showing this page are ticked and cannot be chosen. Nothing is saved before Add view; the new row then lights up where it shows. Scoped to the app's pane (`container`).
 */
export function AddViewDialog({
  open,
  onOpenChange,
  installation,
  slot,
  path,
  draft,
  project,
  name,
  onAdded,
  container
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  installation: AppInstallation
  /** The host's slot: the page's title (setTitle) names the view. */
  slot: string
  /** The page on screen (pathname + search). */
  path: string
  /** The view an app asks for, instead of the page on screen. */
  draft?: ViewDraft
  /** The session's project, when the app shows in a session: Sessions of that project comes first. */
  project?: string
  /** The view's name while the page gave no title; the installation's without. */
  name?: string
  /** The view was saved (before the dialog closes). */
  onAdded?: (view: AppView) => void
  /** The app's pane: the dialog and its scrim stay inside it. */
  container: HTMLElement | null
}) {
  useOverlayHold(open)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent container={container} showCloseButton={false} aria-describedby={undefined} className="sm:max-w-sm">
        {open && (
          <AddViewForm
            installation={installation}
            slot={slot}
            path={draft?.path ?? path}
            draft={draft}
            project={project}
            called={name}
            onAdded={onAdded}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function AddViewForm({
  installation,
  slot,
  path,
  draft,
  project,
  called,
  onAdded,
  onDone
}: {
  installation: AppInstallation
  slot: string
  path: string
  draft?: ViewDraft
  project?: string
  called?: string
  onAdded?: (view: AppView) => void
  onDone: () => void
}) {
  const projects = useProjects()
  const app = useApp(installation.app)
  const manifest = app?.manifest
  const places = appPlaces(manifest)
  const here = installation.views.filter((v) => v.path === path)
  const inSessions = here.filter((v) => v.place === 'sessions')
  const shownIn = (project: string) => inSessions.some((v) => viewProjects(v)?.includes(project) ?? true)
  // Taken once it shows this page (Sessions: in every session).
  const placeTaken = (place: AppPlace) => (place === 'sidebar' ? here.some((v) => v.place === 'sidebar') : inSessions.some((v) => !viewProjects(v)))
  const taken = ({ place, projects: of }: Where) => placeTaken(place) || (place === 'sessions' && !!of && of.every(shownIn))
  // The projects given that exist, that the app can be in and that do not show the page yet, else every one.
  const choose = (place: AppPlace, prefer?: string[]): Where => {
    if (place !== 'sessions') return { place }
    const of = prefer?.filter((path) => {
      const known = projects.find((p) => p.path === path)
      return known && !projectProblem(manifest, known) && !shownIn(path)
    })
    return { place, ...(of?.length && { projects: of }) }
  }

  const [name, setName] = useState(() => draft?.name.trim() || here[0]?.name || pageTitle(slot) || called || installation.name)
  const [where, setWhere] = useState<Where>(() => {
    // Where the app asks for it; from a session: its project's sessions; else the place chosen last time; else the first free one.
    const start: Where = draft?.place ? { place: draft.place } : project ? { place: 'sessions', projects: [project] } : (lastPlace() ?? { place: 'sidebar' })
    const free = [start.place, ...places].find((p) => places.includes(p) && !placeTaken(p))
    return choose(free ?? places[0], start.projects ?? (project ? [project] : undefined))
  })
  const [busy, setBusy] = useState(false)
  const canAdd = !!name.trim() && !taken(where) && !busy

  const add = async () => {
    if (!canAdd) return
    setBusy(true)
    const view: AppView = { id: crypto.randomUUID(), name: name.trim(), ...where, path }
    try {
      await applySettings({ type: 'app.view.save', installation: installation.id, view })
    } catch {
      setBusy(false)
      return
    }
    rememberPlace(where)
    onAdded?.(view)
    onDone()
    markJustAdded(view.id)
  }

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault()
        void add()
      }}
    >
      <DialogHeader className="flex-row items-center gap-2.5">
        <AppLogo icon={app?.icon} name={installation.name} size="md" />
        <DialogTitle>Add view</DialogTitle>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="add-view-name">Name</FieldLabel>
          <Input id="add-view-name" autoFocus value={name} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.target.value)} />
        </Field>
        <PlaceField
          manifest={manifest}
          where={where}
          taken={placeTaken}
          // Sessions starts on the session's own project.
          onChange={(next) => setWhere(next.place !== where.place ? choose(next.place, project ? [project] : undefined) : next)}
        />
      </FieldGroup>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button type="submit" disabled={!canAdd}>
          Add view
        </Button>
      </DialogFooter>
    </form>
  )
}
