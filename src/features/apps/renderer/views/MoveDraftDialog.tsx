import { useState } from 'react'
import { CheckIcon } from 'lucide-react'
import { errorMessage } from '../../../../shared/core/errors'
import { projectProblem, toggledProjects, viewProjects } from '../../shared'
import type { Project } from '../../../../shared/core/projects'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Spinner } from '@renshi/design/components/spinner'
import { useProjects } from '@/hooks/use-projects'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { placeName } from '@/lib/sessions'
import { viewPill } from '../pages/app-pages'
import { appManifest } from '../use-apps'
import { AppViewMark } from './AppViewPill'
import { leavingViews, moveWords, type LeavingView } from './draft-move'

/** The new session page about to move to `project`, with the open views that project's sessions do not show. */
export interface DraftMoveAsked {
  project: Project
  views: LeavingView[]
}

/**
 * Asked before the new session page moves to another project whose sessions do not show some of its open views (question
 * 2 of docs/architecture/views-before-first-message-plan.md): each one with why, and "Add to ‹project›", which places it
 * there too (it then stays open); the browsers stay either way. Cancel keeps the old project. The rows stay as asked,
 * an added one saying so once saved; what still closes is read from the settings as they are now. While one saves its
 * row shows it and Move waits; a refusal says why in the row.
 */
export function MoveDraftDialog({ asked, browsers, onAnswer }: { asked: DraftMoveAsked | null; browsers: readonly string[]; onAnswer: (move: boolean) => void }) {
  const settings = useSettings()
  const projects = useProjects()
  // The question stays while the dialog fades out.
  const [shown, setShown] = useState(asked)
  /** The views whose "Add to ‹project›" is saving, and why one could not be added, by view id. */
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set())
  const [failed, setFailed] = useState<Readonly<Record<string, string>>>({})
  if (asked && asked !== shown) {
    setShown(asked)
    setSaving(new Set())
    setFailed({})
  }
  if (!shown) return null
  const { project, views } = shown
  const name = placeName(project.path, projects)
  const still = new Set(leavingViews(settings, views.map(({ view }) => viewPill(view.id)), { project: project.path, known: project, manifest: appManifest }, projects).map(({ view }) => view.id))
  const words = moveWords({ project: name, views: views.map(({ view }) => view.name), closing: views.filter(({ view }) => still.has(view.id)).map(({ view }) => view.name), browsers })
  const add = async ({ installation, view }: LeavingView) => {
    const now = settings.apps.find((a) => a.id === installation.id)?.views.find((v) => v.id === view.id) ?? view
    const manifest = appManifest(installation.app)
    const allowed = projects.filter((p) => !projectProblem(manifest, p)).map((p) => p.path)
    const placed = { ...now, project: undefined, projects: toggledProjects(viewProjects(now), project.path, allowed) }
    setSaving((ids) => new Set([...ids, view.id]))
    setFailed(({ [view.id]: _, ...rest }) => rest)
    try {
      await applySettings({ type: 'app.view.save', installation: installation.id, view: placed })
    } catch (err) {
      setFailed((all) => ({ ...all, [view.id]: `Could not add it: ${errorMessage(err)}` }))
    } finally {
      setSaving((ids) => new Set([...ids].filter((id) => id !== view.id)))
    }
  }
  return (
    <Dialog open={!!asked} onOpenChange={(open) => !open && onAnswer(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-6">{words.title}</DialogTitle>
          <DialogDescription>{words.description}</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col divide-y border-y">
          {views.map((row) => (
            <li key={row.view.id} className="flex items-center gap-3 py-2.5">
              <span className="flex size-4 shrink-0 items-center justify-center">
                <AppViewMark installation={row.installation} view={row.view} shown />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate">{row.view.name}</span>
                {failed[row.view.id] ? (
                  <span role="alert" className="text-xs text-destructive">
                    {failed[row.view.id]}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">{row.why}</span>
                )}
              </span>
              {saving.has(row.view.id) ? (
                <Button variant="outline" size="xs" className="max-w-1/2 shrink-0" disabled>
                  <Spinner data-icon="inline-start" />
                  <span className="truncate">Adding to {name}…</span>
                </Button>
              ) : still.has(row.view.id) ? (
                <Button variant="outline" size="xs" className="max-w-1/2 shrink-0" onClick={() => void add(row)}>
                  <span className="truncate">Add to {name}</span>
                </Button>
              ) : (
                <Badge variant="success" className="max-w-1/2">
                  <CheckIcon data-icon="inline-start" />
                  <span className="truncate">Added to {name}</span>
                </Badge>
              )}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={() => onAnswer(false)}>
            Cancel
          </Button>
          <Button disabled={saving.size > 0} onClick={() => onAnswer(true)}>
            {words.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
