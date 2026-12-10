import { useState } from 'react'
import type { AppListing } from '../../shared'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { FieldGroup } from '@renshi/design/components/field'
import { Spinner } from '@renshi/design/components/spinner'
import { AppKeyFields } from '../install/AppKeyFields'
import { AppLogo } from '../AppLogo'
import { useAnnounceConnectors } from '../connector/use-announce-connectors'
import { useAppKeys } from '../install/use-app-keys'
import { secretWord } from '../apps'
import { errorMessage } from '@/lib/errors'
import { appsClient } from '../client'

/** Update, only for a version that needs a key the installed one did not: what is new, then a field per key. */
export function UpdateAppDialog({ app, open, onOpenChange }: { app: AppListing; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        {/* Mounted per opening: the fields start blank. */}
        <UpdateForm app={app} busy={busy} onBusy={setBusy} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

/** The lines of every version published since the installed one, newest first. */
function newsSince({ history, version, update }: AppListing): string[] {
  const installed = history.findIndex((v) => v.version === version)
  return (installed > 0 ? history.slice(0, installed) : history.filter((v) => v.version === update?.version)).flatMap((v) => v.news)
}

function UpdateForm({ app, busy, onBusy, onDone }: { app: AppListing; busy: boolean; onBusy: (busy: boolean) => void; onDone: () => void }) {
  // As it was when the dialog opened: the listing loses its update while it is applied.
  const [{ keys, news }] = useState(() => ({ keys: app.update?.keys ?? [], news: newsSince(app) }))
  const form = useAppKeys(keys)
  const [error, setError] = useState('')
  const announce = useAnnounceConnectors()

  const update = async () => {
    if (!form.ready || busy) return
    onBusy(true)
    setError('')
    try {
      const result = await appsClient.update(app.id, form.typed)
      if (!result.ok && 'refused' in result) return form.refuse(result.refused, result.lines)
      // A version that does not work here changed nothing: the app's card and page say so.
      onDone()
      if (result.ok) void announce(app.id, result.connectorAdded)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      onBusy(false)
    }
  }

  return (
    <form
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void update()
      }}
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <AppLogo icon={app.icon} name={app.manifest.name} size="md" />
          Update {app.manifest.name}
        </DialogTitle>
      </DialogHeader>
      {news.length > 0 && (
        <ul className="flex max-h-48 list-disc flex-col gap-1 overflow-y-auto pl-4">
          {news.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
      <FieldGroup>
        <AppKeyFields form={form} placeholder={(key) => `Paste the ${secretWord(key)}`} autoFocus />
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onDone}>
          Not now
        </Button>
        <Button type="submit" disabled={!form.ready || busy}>
          {busy && <Spinner data-icon="inline-start" />}
          Update
        </Button>
      </DialogFooter>
    </form>
  )
}
