import { useEffect, useState } from 'react'
import { FolderOpenIcon } from 'lucide-react'
import type { GithubRepo, Project } from '../../../shared/core/projects'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@renshi/design/components/command'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Kbd } from '@renshi/design/components/kbd'
import { Skeleton } from '@renshi/design/components/skeleton'
import { Spinner } from '@renshi/design/components/spinner'
import { errorMessage } from '@/lib/errors'
import { shortcutLabel } from '@/lib/shortcuts'
import { projectsClient, settingsClient, systemClient } from '@/lib/clients'
import { ignore } from '@/lib/report'

export function CloneRepoDialog({
  open,
  onOpenChange,
  onCloned
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCloned: (project: Project) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Mounted per opening so the form and the repository list start fresh. */}
        {open && <CloneForm onCloned={onCloned} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function CloneForm({ onCloned, onClose }: { onCloned: (project: Project) => void; onClose: () => void }) {
  const [repo, setRepo] = useState('')
  const [location, setLocation] = useState('')
  const [repos, setRepos] = useState<GithubRepo[] | null>(null)
  const [listError, setListError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void settingsClient.paths().then((p) => setLocation((l) => l || p.repos)).catch(ignore)
    void projectsClient.githubRepos().then((r) => {
      setRepos(r.repos)
      setListError(r.error ?? '')
    }).catch(ignore)
  }, [])

  const clone = async () => {
    if (busy) return
    setError('')
    if (!repo.trim()) return setError('Enter a repository URL or pick one of your repositories.')
    setBusy(true)
    try {
      onCloned(await projectsClient.clone(repo, location))
      onClose()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void clone()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          void clone()
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>Clone GitHub repository</DialogTitle>
        <DialogDescription>Cloned with the GitHub CLI, so private repositories work with your existing sign-in.</DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="clone-url">Repository</FieldLabel>
          <Input
            id="clone-url"
            autoFocus
            spellCheck={false}
            placeholder="https://github.com/owner/repo or owner/repo"
            value={repo}
            onChange={(e) => setRepo(e.target.value)}
          />
        </Field>

        <Field>
          <FieldLabel>Your repositories</FieldLabel>
          {listError ? (
            <Alert>
              <AlertDescription>{listError}</AlertDescription>
            </Alert>
          ) : (
            <Command className="rounded-lg! border bg-transparent">
              <CommandInput placeholder="Search repositories…" />
              <CommandList className="max-h-56">
                {repos === null ? (
                  <div className="flex flex-col gap-2 p-2">
                    <Skeleton className="h-8" />
                    <Skeleton className="h-8" />
                    <Skeleton className="h-8" />
                  </div>
                ) : (
                  <CommandEmpty>No repositories found.</CommandEmpty>
                )}
                {repos?.map((r) => (
                  <CommandItem
                    key={r.nameWithOwner}
                    value={r.nameWithOwner}
                    keywords={r.description ? [r.description] : undefined}
                    data-checked={repo === r.nameWithOwner}
                    onSelect={() => setRepo(r.nameWithOwner)}
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">{r.nameWithOwner}</span>
                      {r.description && <span className="truncate text-xs text-muted-foreground">{r.description}</span>}
                    </span>
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
          )}
        </Field>

        <Field>
          <FieldLabel htmlFor="clone-location">Location</FieldLabel>
          <div className="flex gap-2">
            <Input
              id="clone-location"
              spellCheck={false}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                const dir = await systemClient.pickFolder()
                if (dir) setLocation(dir)
              }}
            >
              <FolderOpenIcon data-icon="inline-start" />
              Browse…
            </Button>
          </div>
        </Field>

        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        {busy && (
          <p className="mr-auto self-center text-sm text-muted-foreground">Large repositories can take a minute.</p>
        )}
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !repo.trim()}>
          {busy && <Spinner data-icon="inline-start" />}
          {busy ? 'Cloning…' : 'Clone repository'}
          {!busy && <Kbd>{shortcutLabel('mod+enter')}</Kbd>}
        </Button>
      </DialogFooter>
    </form>
  )
}
