import { useState } from 'react'
import { CheckIcon } from 'lucide-react'
import { toast } from 'sonner'
import type { AppInstallation, AppPlace, AppView } from '../../shared'
import { AppLogo } from '../AppLogo'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { useAppIcon } from '../use-app-icons'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { useProjects } from '@/hooks/use-projects'
import { applySettings } from '@/hooks/use-settings'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { markJustAdded, pageTitle, placeIcon, placeLabel, viewRowOnScreen, type ViewDraft } from './app-views'

type Where = Pick<AppView, 'place' | 'project'>

const PLACES: AppPlace[] = ['sidebar', 'sessions']
const PLACE_NAMES: Record<AppPlace, string> = { sidebar: 'Sidebar', sessions: 'Sessions' }
/** The Select's value for every session (a Radix Select item cannot be ''). */
const ALL = '*'
const LAST_PLACE = 'renshi:add-view-place'

function lastPlace(): Where | null {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_PLACE) ?? 'null') as Where | null
    return saved && PLACES.includes(saved.place) ? saved : null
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
 * name of a view already on this page, else the installation's), then where it shows: Sidebar
 * or Sessions (every session or one project's). Places already showing this page are ticked and
 * cannot be chosen. Nothing is saved before Add view; the new row then lights up where it shows, or
 * a toast says where it went. Scoped to the app's pane (`container`).
 */
export function AddViewDialog({
  open,
  onOpenChange,
  installation,
  slot,
  path,
  draft,
  project,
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
  /** The app's pane: the dialog and its scrim stay inside it. */
  container: HTMLElement | null
}) {
  useOverlayHold(open)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent container={container} showCloseButton={false} aria-describedby={undefined} className="sm:max-w-sm">
        {open && (
          <AddViewForm installation={installation} slot={slot} path={draft?.path ?? path} draft={draft} project={project} onDone={() => onOpenChange(false)} />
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
  onDone
}: {
  installation: AppInstallation
  slot: string
  path: string
  draft?: ViewDraft
  project?: string
  onDone: () => void
}) {
  const projects = useProjects()
  const icon = useAppIcon(installation.app)
  const here = installation.views.filter((v) => v.path === path)
  const taken = (where: Where) => here.some((v) => v.place === where.place && (v.project ?? '') === (where.project ?? ''))
  // A place's segment is taken once it shows this page (Sessions: in every session).
  const placeTaken = (place: AppPlace) => taken({ place })
  // One project's sessions when it exists and does not show the page yet, else every session.
  const sessionsOf = (prefer?: string) =>
    prefer && projects.some((p) => p.path === prefer) && !taken({ place: 'sessions', project: prefer }) ? prefer : undefined
  const choose = (place: AppPlace, prefer?: string): Where => {
    if (place !== 'sessions') return { place }
    const of = sessionsOf(prefer)
    return { place, ...(of && { project: of }) }
  }

  const [name, setName] = useState(() => draft?.name.trim() || here[0]?.name || pageTitle(slot) || installation.name)
  const [where, setWhere] = useState<Where>(() => {
    // Where the app asks for it; from a session: its project's sessions; else the place chosen last time; else the first free one.
    const start: Where = draft?.place ? { place: draft.place } : project ? { place: 'sessions', project } : (lastPlace() ?? { place: 'sidebar' })
    const free = [start.place, ...PLACES].find((p) => !placeTaken(p))
    return free ? choose(free, start.project ?? project) : start
  })
  const [busy, setBusy] = useState(false)
  const canAdd = !!name.trim() && !taken(where) && !busy

  const add = async () => {
    if (!canAdd) return
    setBusy(true)
    const view: AppView = { id: crypto.randomUUID(), name: name.trim(), place: where.place, ...(where.project && { project: where.project }), path }
    try {
      await applySettings({ type: 'app.view.save', installation: installation.id, view })
    } catch {
      setBusy(false)
      return
    }
    rememberPlace(where)
    onDone()
    markJustAdded(view.id)
    // The new row or tab shows a frame or two after the settings arrive: lit if on screen, else a word of where it went.
    let frames = 0
    const look = () => {
      if (viewRowOnScreen(view.id)) return
      if (++frames < 20) return void requestAnimationFrame(look)
      toast(`Added to ${placeLabel(view, projects)}`, { toasterId: RENSHI_TOASTER })
    }
    requestAnimationFrame(look)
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
        <AppLogo icon={icon} name={installation.name} size="md" />
        <DialogTitle>Add view</DialogTitle>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="add-view-name">Name</FieldLabel>
          <Input id="add-view-name" autoFocus value={name} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field>
          <FieldLabel id="add-view-place">Show in</FieldLabel>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-labelledby="add-view-place"
            value={where.place}
            onValueChange={(v) => {
              if (!v) return
              setWhere(choose(v as AppPlace, project))
            }}
          >
            {PLACES.map((place) => {
              const done = placeTaken(place)
              const Icon = done ? CheckIcon : placeIcon({ place })
              return (
                <ToggleGroupItem key={place} value={place} disabled={done}>
                  <Icon />
                  {PLACE_NAMES[place]}
                </ToggleGroupItem>
              )
            })}
          </ToggleGroup>
          {where.place === 'sessions' && (
            <Select value={where.project ?? ALL} onValueChange={(v) => setWhere({ place: 'sessions', ...(v !== ALL && { project: v }) })}>
              <SelectTrigger size="sm" aria-label="Which sessions" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL} disabled={taken({ place: 'sessions' })}>
                  All sessions
                </SelectItem>
                {projects.length > 0 && <SelectSeparator />}
                {projects.map((p) => (
                  <SelectItem key={p.path} value={p.path} disabled={taken({ place: 'sessions', project: p.path })}>
                    {placeLabel({ place: 'sessions', project: p.path }, projects)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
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
