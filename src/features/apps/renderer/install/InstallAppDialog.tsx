import { useEffect, useRef, useState } from 'react'
import { appPlaces, freeName, keysComplete, nameProblem, refusedKeys, refusedLines, previewHolderId, type AppManifest, type AppInstallation } from '../../shared'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Spinner } from '@renshi/design/components/spinner'
import { AppKeyFields } from './AppKeyFields'
import { AppLogo } from '../AppLogo'
import { useAppIcon } from '../use-app-icons'
import { useApps } from '../use-apps'
import { NotReviewed } from '../marketplace/AppFacts'
import { installListing } from '../marketplace/app-facts'
import { PlaceField, type Where } from '../views/PlaceField'
import { useAppKeys } from './use-app-keys'
import { useSettings } from '@/hooks/use-settings'
import { PROVIDER_IDS, providerUsable } from '../../../agents/shared'
import { useProviders } from '../../../agents/renderer'
import { announceInstalled, appKeyState, keyConnectedLine } from '../apps'
import { errorMessage } from '@/lib/errors'
import { appsClient } from '../client'
import { ignore } from '@/lib/report'

/**
 * Install (and Add another): always this small dialog, the first time too. The name ("Linear", then
 * "Linear 2", selected to type over; refused when another's short name would be the same), then one field per key the
 * app asks for, in its words, with "Get a key" when it gives a link, then where its first view shows (Add view's
 * control). The keys are this installation's own: nothing here knows about keys entered elsewhere in Renshi, except the first Install of an app being built, where a key entered in its
 * preview shows as its line ("Connected to globex as Ada") with "Use another", and goes with it. Install tries
 * what is typed with the app's own check first; a refusal shows under its field, as does a name that would mix up its skills with others'. Mounted with a `key` per
 * app opened, so each opening starts blank. The first Install says the app's source, publisher and license above the name. A shared app is downloaded at the first press, apart from the apps
 * (`staged`): the installation takes it, and closing without one drops it, so a refused or cancelled Install leaves nothing.
 */
export function InstallAppDialog({
  appId,
  builtIn,
  open,
  onOpenChange,
  onInstalled
}: {
  appId: string | null
  builtIn?: { sessionId: string; artifactId: string }
  open: boolean
  onOpenChange: (open: boolean) => void
  onInstalled: (installation: AppInstallation, manifest: AppManifest) => void
}) {
  const settings = useSettings()
  const providers = useProviders()
  const icon = useAppIcon(appId ?? undefined)
  const apps = useApps()
  const [manifest, setManifest] = useState<AppManifest | null>(null)
  const [name, setName] = useState<string | null>(null)
  const [where, setWhere] = useState<Where | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [nameError, setNameError] = useState('')
  const others = (settings.apps ?? []).filter((a) => a.app === appId)
  // The first Install of an app being built: the keys its preview holds (checked when entered).
  const previewId = builtIn && !others.length ? previewHolderId(builtIn.sessionId, builtIn.artifactId) : undefined
  const preview = previewId ? settings.appPreviews?.[previewId] : undefined
  const keys = manifest?.keys ?? []
  const form = useAppKeys(keys, preview, { ...(appId && { of: appId }) })
  const [replacing, setReplacing] = useState(false)
  const held = !replacing && keys.length > 0 && keysComplete(keys, preview?.keys)
  const { connected } = appKeyState(keys, preview ?? {})
  // A shared app's download, kept between presses (a refused key is typed again) until an installation takes it.
  const staged = useRef<string | undefined>(undefined)
  const discard = () => {
    const token = staged.current
    staged.current = undefined
    if (token) void appsClient.discardDownload(token).catch(ignore)
  }
  useEffect(() => {
    if (!open) discard()
  }, [open])
  useEffect(() => discard, [])

  useEffect(() => {
    if (!open || !appId) return
    let live = true
    appsClient.manifest(appId).then(
      (m) => live && setManifest(m),
      (err) => live && setError(errorMessage(err))
    )
    return () => {
      live = false
    }
  }, [open, appId])

  const another = others.length > 0
  // Where it comes from, who publishes it, its license: before the first installation, whatever its source.
  const listing = !another && appId ? installListing(appId, apps ?? [], manifest) : undefined
  const shownName = name ?? (manifest && appId ? freeName(manifest.name, appId, settings.apps) : '')
  // Its short form would be another's: the skills and tools of both would have the same names. Not said while it installs
  // or closes: the name is then this one's own.
  const taken = appId && open && !busy ? nameProblem(shownName, settings.apps) : undefined
  const show: Where = where ?? { place: appPlaces(manifest ?? undefined)[0] }
  const ready = !!manifest && !!shownName.trim() && !taken && (held || form.ready)

  const install = async () => {
    if (!appId || !manifest || !ready) return
    setBusy(true)
    setError('')
    setNameError('')
    try {
      // A shared app's code comes only now, staged apart; its own check tries the keys there.
      if (!another && !staged.current) staged.current = await appsClient.download(appId)
      const download = staged.current
      const problem = await appsClient.nameProblem(appId, shownName.trim(), download)
      if (problem) return setNameError(problem)
      const typed = held ? {} : form.typed
      const checks = held || !keys.length ? {} : await appsClient.checkKeys(appId, typed, previewId, download)
      const refused = refusedKeys(checks)
      form.refuse(refused, refusedLines(checks))
      if (refused.length) return
      const installation = await appsClient.createInstallation(appId, { name: shownName.trim(), keys: typed, checks, show, ...(builtIn && { builtIn }), ...(download && { staged: download }) })
      // The installation took the download: nothing to drop when the dialog closes.
      staged.current = undefined
      onOpenChange(false)
      onInstalled(installation, manifest)
      void announceInstalled(installation, manifest, PROVIDER_IDS.filter((p) => providerUsable(providers, p)))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {manifest && <AppLogo icon={icon} name={manifest.name} size="md" />}
            {manifest ? `${another ? 'Add another' : 'Install'} ${manifest.name}` : 'Install'}
          </DialogTitle>
          {manifest?.description && <DialogDescription>{manifest.description}</DialogDescription>}
        </DialogHeader>
        {!manifest ? (
          error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : (
            <Spinner className="mx-auto" />
          )
        ) : (
          <form
            id="install-app"
            onSubmit={(e) => {
              e.preventDefault()
              void install()
            }}
          >
            {/* Locked while the keys are checked and the tools listed. */}
            <fieldset disabled={busy} className="contents">
            <FieldGroup>
              {/* Source, publisher and license are on the app's page; only a warning stays. */}
              {listing?.unreviewed && <NotReviewed />}
              <Field data-invalid={!!nameError || undefined}>
                <FieldLabel htmlFor="install-app-name">Name</FieldLabel>
                <Input
                  id="install-app-name"
                  // A second one: the name is what to type first ("Linear · Globex"); the first: the key (unless the preview holds them all).
                  autoFocus={another || held || !keys.length}
                  aria-invalid={!!(taken ?? nameError)}
                  value={shownName}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    setName(e.target.value)
                    setNameError('')
                  }}
                />
                {(taken ?? nameError) && <FieldError>{taken ?? nameError}</FieldError>}
              </Field>
              {held ? (
                <Field>
                  {keys.length === 1 && <FieldLabel>{keys[0].label ?? keys[0].name}</FieldLabel>}
                  <div className="flex items-center gap-1.5 text-sm">
                    <span aria-hidden className="size-2 shrink-0 rounded-full bg-success" />
                    <span className="min-w-0 truncate">{connected ? keyConnectedLine(connected) : 'Key saved'}</span>
                    <Button type="button" variant="link" size="inline-xs" className="ml-auto" onClick={() => setReplacing(true)}>
                      Use another
                    </Button>
                  </div>
                </Field>
              ) : (
                <AppKeyFields form={form} placeholder={() => 'Paste it here'} autoFocus={!another} />
              )}
              <PlaceField manifest={manifest} where={show} onChange={setWhere} />
              {error && (
                <Alert variant="destructive">
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
            </FieldGroup>
            </fieldset>
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="install-app" disabled={!ready || busy}>
            {busy && <Spinner data-icon="inline-start" />}
            {busy ? 'Connecting…' : another ? 'Add' : 'Install'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
