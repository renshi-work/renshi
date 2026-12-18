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
import { chatsClient } from '@/lib/clients'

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

function problemLine(problem: Exclude<Problem, { problem: 'refused' }>, name: string): string {
  switch (problem.problem) {
    case 'behind':
      return `${problem.by} ${problem.version ? `published version ${problem.version}` : `changed ${name}`} ${timeAgo(problem.at)}. Yours has to include it first.`
    case 'access':
      return `You cannot publish to ${problem.name}. Nothing was changed.`
    case 'offline':
      return 'You are offline. Nothing was changed.'
  }
}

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
  const message = error || (problem?.problem === 'refused' ? problem.message : '')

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
          <p className={blocked.problem === 'behind' ? undefined : 'text-destructive'}>{problemLine(blocked, app.manifest.name)}</p>
          {error && <FieldError>{error}</FieldError>}
        </>
      ) : (
        <Field data-invalid={!!message || undefined}>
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
          {message && <FieldError>{message}</FieldError>}
        </Field>
      )}
      <DialogFooter>
        {!blocked && draft && <span className="mr-auto self-center text-muted-foreground">Version {draft.version}</span>}
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        {!blocked ? (
          <Button type="submit" disabled={!canPublish}>
            {busy && <Spinner data-icon="inline-start" />}
            Publish <Kbd>{shortcutLabel('mod+enter')}</Kbd>
          </Button>
        ) : blocked.problem === 'behind' ? (
          <Button type="button" autoFocus disabled={busy} onClick={() => void include()}>
            {busy && <Spinner data-icon="inline-start" />}
            Include it with the agent
          </Button>
        ) : blocked.problem === 'access' ? (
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
        ) : (
          <Button type="button" autoFocus disabled={busy} onClick={() => void publish()}>
            {busy && <Spinner data-icon="inline-start" />}
            Try again
          </Button>
        )}
      </DialogFooter>
    </form>
  )
}
