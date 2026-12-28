import { useEffect, useState } from 'react'
import type { AppListing, AppPublishDraft, AppPublishResult } from '../../shared'
import type { ChatId } from '../../../../shared/core/ids'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldError, FieldLabel } from '@renshi/design/components/field'
import { Kbd } from '@renshi/design/components/kbd'
import { Spinner } from '@renshi/design/components/spinner'
import { Textarea } from '@renshi/design/components/textarea'
import { AppLogo } from '../AppLogo'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { errorMessage } from '@/lib/errors'
import { shortcutLabel } from '@/lib/shortcuts'
import { appsClient } from '../client'
import { chatsClient, projectsClient, settingsClient, systemClient } from '@/lib/clients'
import { report } from '@/lib/report'
import { ShareProblem } from './ShareProblem'
import { afterRecheck, fixPrompt, problemView, type ShareAction } from './share-lines'

interface PublishProps {
  app: AppListing
  sessionId: string
  artifactId: string
  /** The chat whose agent brings in what another owner published. */
  chatId: ChatId
  onPublished: () => void
  /** No right to publish: the user wants a copy of their own. */
  onCopy: () => void
}

/** Publish a shared app's changes: its "What's new", which the agent wrote; Renshi numbers the version. Nothing changes when it fails. */
export function PublishAppDialog({
  container,
  open,
  onOpenChange,
  ...publish
}: PublishProps & {
  /** The workspace: the dialog and its scrim stay inside it. */
  container: HTMLElement | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  useOverlayHold(open)
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent container={container} showCloseButton={false} aria-describedby={undefined} className="sm:max-w-md">
        {/* Mounted per opening: each starts from the agent's latest lines. */}
        <PublishForm {...publish} busy={busy} onBusy={setBusy} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

type Problem = Exclude<AppPublishResult, { ok: true }>

const timeFormat = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

/** "5 minutes ago", "2 hours ago", "yesterday". */
function timeAgo(at: number): string {
  const minutes = Math.round((at - Date.now()) / 60_000)
  if (minutes > -60) return timeFormat.format(Math.min(minutes, -1), 'minute')
  const hours = Math.round(minutes / 60)
  return hours > -24 ? timeFormat.format(hours, 'hour') : timeFormat.format(Math.round(hours / 24), 'day')
}

const behindLine = (problem: Extract<Problem, { problem: 'behind' }>, name: string) =>
  `${problem.by} ${problem.version ? `published version ${problem.version}` : `changed ${name}`} ${timeAgo(problem.at)}. Yours has to include it first.`

function PublishForm({
  app,
  sessionId,
  artifactId,
  chatId,
  busy,
  onBusy,
  onPublished,
  onCopy,
  onClose
}: PublishProps & { busy: boolean; onBusy: (busy: boolean) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<AppPublishDraft | null>(null)
  const [news, setNews] = useState<string | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [error, setError] = useState('')
  const text = news ?? draft?.news ?? ''
  const blocked = problem && problem.problem !== 'refused' ? problem : null
  const refusedView = problem?.problem === 'refused' ? problemView(problem, 'publish') : null
  const blockedView = blocked && blocked.problem !== 'behind' ? problemView(blocked, 'publish') : null
  const signingIn = blockedView?.main === 'sign-in' || blockedView?.main === 'install-gh' || blockedView?.main === 'install-page'

  // Back from GitHub's sign-in: "What's new" again. Back from the GitHub CLI's install, still signed out: the sign-in.
  useEffect(() => {
    if (!signingIn || blocked?.problem !== 'access') return
    const error = blocked
    const again = () =>
      void appsClient.shareOwners().then(
        (found) => {
          const after = afterRecheck(undefined, found, error)
          if (after.clear) return setProblem(null)
          if (!after.cause) return
          const { page: _page, ...rest } = error
          setProblem({ ...rest, cause: after.cause })
        },
        () => {}
      )
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [signingIn, blocked])

  useEffect(() => {
    let live = true
    appsClient.publishDraft(sessionId, artifactId).then(
      (d) => live && setDraft(d),
      (err) => live && setError(errorMessage(err))
    )
    return () => {
      live = false
    }
  }, [sessionId, artifactId])

  const run = async (action: () => Promise<void>) => {
    onBusy(true)
    setError('')
    try {
      await action()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      onBusy(false)
    }
  }
  const publish = () =>
    run(async () => {
      const result = await appsClient.publish(sessionId, artifactId, text.trim())
      if (!result.ok) return setProblem(result)
      onClose()
      onPublished()
    })
  const include = () =>
    run(async () => {
      await chatsClient.send(chatId, await appsClient.includePublished(sessionId, artifactId), 'share_dialog')
      onClose()
    })
  const canPublish = !!text.trim() && !busy
  const agentPrompt = problem?.problem === 'refused' && problem.fix ? fixPrompt('publish', app.manifest.name, problem.fix) : ''
  const act = (action: Exclude<ShareAction, 'copy'>) => {
    switch (action) {
      case 'fix':
        return run(async () => {
          await chatsClient.send(chatId, agentPrompt, 'share_dialog')
          onClose()
        })
      case 'install-git':
        return run(async () => {
          await settingsClient.installTool('git')
          setProblem(null)
        })
      case 'sign-in':
      case 'other-account':
        return report(projectsClient.signInGithub(), 'Could not start the GitHub sign-in')
      case 'install-gh':
        return report(settingsClient.installTool('gh'), 'Could not install the GitHub CLI')
      case 'install-page':
        return report(systemClient.openExternal(blockedView?.page ?? 'https://cli.github.com'), 'Could not open the link')
      case 'create':
      case 'use':
        return
    }
  }
  /** The main button while blocked: what helps, never a silent "Try again". */
  const blockedButton = () => {
    if (!blocked) return null
    if (blocked.problem === 'behind') {
      return (
        <Button type="button" autoFocus disabled={busy} onClick={() => void include()}>
          {busy && <Spinner data-icon="inline-start" />}
          Include it with the agent
        </Button>
      )
    }
    switch (blockedView!.main) {
      case 'sign-in':
        return (
          <Button type="button" autoFocus onClick={() => act('sign-in')}>
            Sign in to GitHub
          </Button>
        )
      case 'install-gh':
        return (
          <Button type="button" autoFocus onClick={() => act('install-gh')}>
            Install GitHub CLI
          </Button>
        )
      case 'install-page':
        return (
          <Button type="button" autoFocus onClick={() => act('install-page')}>
            Open the install page
          </Button>
        )
      case 'own-copy':
        return (
          <Button
            type="button"
            autoFocus
            onClick={() => {
              onClose()
              onCopy()
            }}
          >
            Make my own copy
          </Button>
        )
      case 'again':
      case undefined:
        return (
          <Button type="button" autoFocus disabled={busy} onClick={() => void publish()}>
            {busy && <Spinner data-icon="inline-start" />}
            Try again
          </Button>
        )
    }
  }

  return (
    <form
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (canPublish && !blocked) void publish()
      }}
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <AppLogo icon={app.icon} name={app.manifest.name} size="md" />
          Publish {app.manifest.name}
        </DialogTitle>
      </DialogHeader>
      {blocked ? (
        <>
          {blocked.problem === 'behind' ? <p>{behindLine(blocked, app.manifest.name)}</p> : <ShareProblem view={blockedView!} disabled={busy} onAction={act} />}
          {error && <FieldError>{error}</FieldError>}
        </>
      ) : (
        <Field data-invalid={!!error || undefined}>
          <FieldLabel htmlFor="publish-news">What's new</FieldLabel>
          <Textarea
            id="publish-news"
            autoFocus
            className="max-h-60"
            readOnly={busy || (!draft && !error)}
            value={text}
            onChange={(e) => setNews(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }}
          />
          {error && <FieldError>{error}</FieldError>}
        </Field>
      )}
      {/* Under the text box, outside the field: its buttons keep their own colours. */}
      {!blocked && !error && refusedView && <ShareProblem view={refusedView} disabled={busy} onAction={act} />}
      <DialogFooter>
        {!blocked && draft && <span className="mr-auto self-center text-muted-foreground">Version {draft.version}</span>}
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        {!blocked ? (
          <Button type="submit" disabled={!canPublish}>
            {busy && <Spinner data-icon="inline-start" />}
            {refusedView?.main === 'again' ? 'Try again' : 'Publish'} <Kbd>{shortcutLabel('mod+enter')}</Kbd>
          </Button>
        ) : (
          blockedButton()
        )}
      </DialogFooter>
    </form>
  )
}
