import { useEffect, useState } from 'react'
import type { AppLinkResult } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Input } from '@renshi/design/components/input'
import { Spinner } from '@renshi/design/components/spinner'
import { AppLogo } from '../AppLogo'
import { errorMessage } from '@/lib/errors'
import { appsClient } from '../client'
import { projectsClient } from '@/lib/clients'
import { report } from '@/lib/report'

/** Typing settles before the link is looked at. */
const SETTLE_MS = 300

/** "git.acme.dev" of any Git address. */
const gitHost = (address: string) =>
  address
    .replace(/^[a-z+]+:\/\//i, '')
    .replace(/^[^@/]*@/, '')
    .split(/[/:]/)[0] || address

/** Why a link gives no app; undefined when it gives some. */
function problemLine(result: AppLinkResult): string | undefined {
  if (!('problem' in result)) return undefined
  if (result.problem === 'none') return 'There is no Renshi app at this link.'
  if (result.problem === 'offline') return 'You are offline.'
  if (!result.github) return `Git could not sign in to ${gitHost(result.name)}.`
  return result.login
    ? `You do not have access to ${result.name} as ${result.login}. Ask for access, or sign in with another account.`
    : `You do not have access to ${result.name}. Sign in to GitHub to add it.`
}

/** Add from link: the apps a shared link holds, looked up as it is pasted; Add puts them in the Marketplace, not installed. */
export function AddFromLinkDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <AddFromLinkForm onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function AddFromLinkForm({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<{ link: string; result?: AppLinkResult; error?: string } | null>(null)
  const [tries, setTries] = useState(0)
  const [adding, setAdding] = useState(false)
  const link = text.trim()
  // Something like an address, not its first letters.
  const complete = /[^/:\s]+[/:]+\S+/.test(link)

  useEffect(() => {
    if (!complete) return
    let live = true
    const timer = setTimeout(() => {
      appsClient.findAt(link).then(
        (result) => live && setFound({ link, result }),
        (err) => live && setFound({ link, error: errorMessage(err) })
      )
    }, SETTLE_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [link, complete, tries])

  const current = complete && found?.link === link ? found : null
  const result = current?.result
  const apps = result && 'apps' in result ? result.apps : []
  const problem = current?.error ?? (result && problemLine(result))
  const signIn = !!result && 'problem' in result && result.problem === 'access' && result.github

  // Back from signing in (a terminal) or online again: the same link, once more.
  const retry = !!result && 'problem' in result && result.problem !== 'none'
  useEffect(() => {
    if (!retry) return
    const again = () => setTries((n) => n + 1)
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [retry])

  const add = async () => {
    setAdding(true)
    try {
      await appsClient.addRepository(link)
      onDone()
    } catch (err) {
      setFound({ link, error: errorMessage(err) })
    } finally {
      setAdding(false)
    }
  }

  return (
    <form
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (apps.length && !adding) void add()
      }}
    >
      <DialogHeader>
        <DialogTitle>Add from link</DialogTitle>
      </DialogHeader>
      <Input autoFocus aria-label="Link" placeholder="https://github.com/owner/repo" value={text} onChange={(e) => setText(e.target.value)} />
      {complete && !current && <Spinner className="mx-auto" />}
      {problem && <p className="text-sm">{problem}</p>}
      {apps.length > 0 && (
        <div className="flex max-h-72 flex-col gap-3 overflow-y-auto">
          {apps.map((app) => (
            <div key={app.id} className="flex items-center gap-3">
              <AppLogo icon={app.icon} name={app.manifest.name} size="lg" />
              <div className="flex min-w-0 flex-col text-sm">
                <span className="truncate font-medium">{app.manifest.name}</span>
                {app.manifest.description && <span className="truncate text-muted-foreground">{app.manifest.description}</span>}
              </div>
            </div>
          ))}
        </div>
      )}
      <DialogFooter>
        {signIn && (
          <Button type="button" variant="outline" className="sm:mr-auto" onClick={() => report(projectsClient.signInGithub(), 'Could not start the GitHub sign-in')}>
            Sign in to GitHub
          </Button>
        )}
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        {!problem && (
          <Button type="submit" disabled={!apps.length || adding}>
            {adding && <Spinner data-icon="inline-start" />}
            {apps.length ? `Add ${apps.length} ${apps.length === 1 ? 'app' : 'apps'}` : 'Add'}
          </Button>
        )}
      </DialogFooter>
    </form>
  )
}
