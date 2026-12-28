import { useEffect, useState } from 'react'
import { TriangleAlertIcon } from 'lucide-react'
import { appSlug, type AppListing, type AppShareOwners, type AppShareResult, type AppShareTarget } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Kbd } from '@renshi/design/components/kbd'
import { Spinner } from '@renshi/design/components/spinner'
import { AppLogo } from '../AppLogo'
import { AppRepositorySelect } from './AppRepositorySelect'
import { NewAppRepositoryFields, type NewAppRepository } from './NewAppRepositoryFields'
import { SharedAppLink, type SharedApp } from './SharedAppLink'
import { ShareProblem } from './ShareProblem'
import { problemView, type ShareAction } from './share-lines'
import { useAppRepositories, useApps } from '../use-apps'
import { useProjects } from '@/hooks/use-projects'
import { renshiSessions } from '../runtime/app-runtime'
import { errorMessage } from '@/lib/errors'
import { projectsClient, settingsClient } from '@/lib/clients'
import { report } from '@/lib/report'
import { recentProjects } from '@/lib/sessions'
import { appsClient } from '../client'

/** The repository shared to last (its id), chosen for the next app. */
const LAST = 'renshi:share-repository'

/**
 * Share an app through a Git repository: the one used last; the first time a new private one on GitHub, all filled in;
 * or any other by its address. Then the link to send. Nothing is shared when it fails, and the choices stay.
 * `name`: the name the user sees the app under (its installation's on its page), shared as the app's. `onFix`: hands
 * a refusal about the app itself to the agent ("Fix with the agent"); none, no button.
 */
export function ShareAppDialog({
  app,
  name,
  open,
  onOpenChange,
  onFix
}: {
  app: AppListing
  name?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onFix?: (prompt: string) => void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent
        className="sm:max-w-lg"
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          // Opened from a menu, which takes the focus back from `autoFocus` as it closes: Enter shares.
          const submit = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('[type=submit]:enabled')
          if (!submit) return
          e.preventDefault()
          submit.focus()
        }}
      >
        {/* Mounted per opening. */}
        <ShareContent app={app} name={name || app.manifest.name} busy={busy} onBusy={setBusy} onClose={() => onOpenChange(false)} onFix={onFix} />
      </DialogContent>
    </Dialog>
  )
}

function ShareContent({
  app,
  name,
  busy,
  onBusy,
  onClose,
  onFix
}: {
  app: AppListing
  name: string
  busy: boolean
  onBusy: (busy: boolean) => void
  onClose: () => void
  onFix?: (prompt: string) => void
}) {
  const projects = useProjects()
  const loaded = useApps() !== null
  // One app at a repository's root leaves no room for another.
  const repositories = useAppRepositories().filter((r) => r.canPublish !== false && !r.lost && !r.oneApp)
  // undefined: not read yet; null: not signed in to GitHub, the only place Renshi creates repositories.
  const [owners, setOwners] = useState<AppShareOwners | null | undefined>()
  const [picked, setPicked] = useState<'known' | 'new' | 'address' | null>(null)
  const [repositoryId, setRepositoryId] = useState(() => localStorage.getItem(LAST))
  const [fresh, setFresh] = useState<NewAppRepository>({ kind: 'new', owner: '', name: `renshi-app-${appSlug(name)}`, visibility: 'private' })
  const [address, setAddress] = useState('')
  const [problem, setProblem] = useState<Exclude<AppShareResult, { ok: true }> | null>(null)
  const [shared, setShared] = useState<SharedApp | null>(null)
  const [project] = useState(() => recentProjects(renshiSessions.get(), projects)[0])

  useEffect(() => {
    let live = true
    appsClient.shareOwners(project).then(
      (found) => {
        if (!live) return
        if ('problem' in found) return setOwners(null)
        setOwners(found)
        setFresh((f) => ({ ...f, owner: found.owner }))
      },
      () => live && setOwners(null)
    )
    return () => {
      live = false
    }
  }, [project])

  const title = (text: string) => (
    <DialogHeader>
      <DialogTitle className="flex items-center gap-2">
        <AppLogo icon={app.icon} name={name} size="md" />
        {text}
      </DialogTitle>
    </DialogHeader>
  )

  if (shared) {
    return (
      <>
        {title(`${name} is shared`)}
        <SharedAppLink shared={shared} />
        <DialogFooter>
          <Button autoFocus onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </>
    )
  }

  const known = repositories.find((r) => r.id === repositoryId) ?? repositories[0]
  const first = !loaded ? null : known ? 'known' : owners === undefined ? null : owners ? 'new' : 'address'
  const mode = picked ?? first
  const warned = problem?.problem === 'public'
  const target: AppShareTarget | null =
    mode === 'known' && known
      ? { kind: 'existing', address: known.url, public: warned || known.public }
      : mode === 'new' && fresh.owner && fresh.name
        ? fresh
        : mode === 'address' && address.trim()
          ? { kind: 'existing', address: address.trim(), public: warned }
          : null
  const isPublic = warned || (mode === 'new' ? fresh.visibility === 'public' : mode === 'known' && !!known?.public)
  const show = (next: 'known' | 'new' | 'address') => {
    setProblem(null)
    setPicked(next)
  }

  const share = async () => {
    if (!target || busy) return
    onBusy(true)
    if (!warned) setProblem(null)
    try {
      const result = await appsClient.share(app.id, target, name)
      if (!result.ok) return setProblem(result)
      // A shared app's publisher is its repository; one made for it holds this app alone.
      if (target.kind === 'existing') localStorage.setItem(LAST, result.app.split('/')[0])
      setShared(result)
    } catch (err) {
      setProblem({ ok: false, problem: 'refused', message: errorMessage(err) })
    } finally {
      onBusy(false)
    }
  }

  const view = problem && problem.problem !== 'public' ? problemView(problem, 'share', owners) : null
  const actions = view?.actions.filter((a) => a !== 'fix' || onFix) ?? []
  const act = (action: Exclude<ShareAction, 'copy'>) => {
    if (!problem || problem.problem === 'public') return
    switch (action) {
      case 'use':
        if (problem.problem === 'exists') setAddress(problem.name)
        return show('address')
      case 'sign-in':
      case 'other-account':
        return report(projectsClient.signInGithub(), 'Could not start the GitHub sign-in')
      case 'create':
        if (!view?.create) return
        setFresh({ kind: 'new', owner: view.create.owner, name: view.create.name, visibility: 'private' })
        return show('new')
      case 'install-git':
        return void settingsClient.installTool('git').then(
          () => setProblem(null),
          (err) => setProblem({ ok: false, problem: 'refused', message: errorMessage(err), details: errorMessage(err) })
        )
      case 'fix':
        if (problem.problem !== 'refused' || !problem.fix || !onFix) return
        onClose()
        return onFix(`Sharing ${name} was refused: ${problem.fix} Fix it so the app can be shared.`)
    }
  }

  return (
    <form
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void share()
      }}
    >
      {title(`Share ${name}`)}
      {/* Locked while it is shared. */}
      <fieldset disabled={busy} className="contents">
        {!mode && <Spinner className="mx-auto" />}
        {mode === 'known' && known && (
          <AppRepositorySelect
            repositories={repositories}
            value={known}
            canCreate={!!owners}
            onChange={(id) => {
              setProblem(null)
              setRepositoryId(id)
            }}
            onNew={() => show('new')}
            onAnother={() => show('address')}
          />
        )}
        {mode === 'new' && owners && (
          <NewAppRepositoryFields
            login={owners.login}
            owners={owners.owners}
            value={fresh}
            onChange={(value) => {
              setProblem(null)
              setFresh(value)
            }}
          />
        )}
        {mode === 'address' && (
          <Field>
            <FieldLabel htmlFor="share-address">Repository</FieldLabel>
            <Input
              id="share-address"
              autoFocus
              spellCheck={false}
              placeholder="owner/repo, or any Git address"
              aria-invalid={view?.invalid || undefined}
              value={address}
              onChange={(e) => {
                setProblem(null)
                setAddress(e.target.value)
              }}
            />
          </Field>
        )}
        {view ? (
          <ShareProblem view={{ ...view, actions }} disabled={busy} onAction={act} />
        ) : isPublic ? (
          <p className="flex items-start gap-2">
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
            Anyone on the internet can see this app's code and install it.
          </p>
        ) : (
          mode === 'new' && <p className="text-muted-foreground">Keys and data stay on this computer.</p>
        )}
      </fieldset>
      <DialogFooter>
        {mode === 'new' && (
          <Button type="button" variant="ghost" className="mr-auto" disabled={busy} onClick={() => show(known ? 'known' : 'address')}>
            Use an existing one
          </Button>
        )}
        {mode === 'address' && owners && (
          <Button type="button" variant="ghost" className="mr-auto" disabled={busy} onClick={() => show('new')}>
            New repository
          </Button>
        )}
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        {/* With a repository already chosen, Enter shares. */}
        <Button key={mode === 'known' ? 'known' : 'typed'} type="submit" autoFocus={mode === 'known'} disabled={!target || busy}>
          {busy && <Spinner data-icon="inline-start" />}
          {view?.main === 'again' ? 'Try again' : mode === 'new' ? (isPublic ? 'Create and share publicly' : 'Create and share') : isPublic ? 'Share publicly' : 'Share'}
          {!isPublic && target && <Kbd>↵</Kbd>}
        </Button>
      </DialogFooter>
    </form>
  )
}
