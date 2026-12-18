import { useState } from 'react'
import { holderOrAccount, isOptionalKey, isSecretKey, type AppKeyDef, type AppSource } from '../../shared'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { FieldError, FieldGroup } from '@renshi/design/components/field'
import { Spinner } from '@renshi/design/components/spinner'
import { AppKeyFields } from './AppKeyFields'
import { useAppKeys } from './use-app-keys'
import { useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { appsClient } from '../client'

/**
 * Change key (the installation's or the preview's ⋯, or the button beside a refused key's line), or Add key (a
 * preview's keys not entered yet): all the app's keys together, "Get a key" when the app gives a link. Change key asks
 * for the secret alone when every plain key it needs is saved, with a quiet "Change ‹address›" showing the others as
 * saved. The new ones are tried with the app's own check first; the old ones stay until it passes. Mounted per
 * opening, so each starts afresh.
 */
export function ChangeAppKeyDialog({
  of,
  holderId,
  defs,
  container,
  open,
  onOpenChange,
  onSaved,
  title
}: {
  /** Whose check runs: an installed app's id, or the preview's source (its files being built). */
  of: string | AppSource
  /** Where the keys are saved: an installation's id, or a preview's holder id. */
  holderId: string
  defs: AppKeyDef[]
  /** Scoped to a pane (the workspace) instead of the window. */
  container?: HTMLElement | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The keys were checked and saved (then the dialog closes). */
  onSaved?: () => void
  /** Another title than Add key / Change key (an account's: "Change ‹address›"). */
  title?: string
}) {
  const settings = useSettings()
  const holder = holderOrAccount(settings, holderId)
  const adding = !defs.some((def) => holder?.keys?.includes(def.name))
  const plain = defs.filter((def) => !isSecretKey(def))
  const secrets = defs.filter(isSecretKey)
  const [all, setAll] = useState(() => adding || !plain.length || !secrets.length || plain.some((def) => !isOptionalKey(def) && holder?.keyValues?.[def.name] === undefined))
  const form = useAppKeys(defs, holder, { of, ...(!all && { only: secrets.map((def) => def.name) }) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const address = plain.find((def) => def.format === 'site') ?? plain[0]

  const save = async () => {
    if (!form.ready || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await appsClient.changeKeys(of, holderId, form.typed)
      if (!result.ok) {
        // A refusal of a field not shown brings them all back, to be corrected.
        if (result.refused.some((name) => !form.shown.some((def) => def.name === name))) setAll(true)
        return form.refuse(result.refused, result.lines)
      }
      onSaved?.()
      onOpenChange(false)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" container={container} aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{title ?? (adding ? 'Add key' : 'Change key')}</DialogTitle>
        </DialogHeader>
        <form
          id="change-app-key"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <FieldGroup>
            <AppKeyFields form={form} placeholder={() => (adding ? 'Paste it here' : 'Paste the new key')} autoFocus />
            {!all && address && (
              <Button type="button" variant="link" size="inline-xs" className="self-start" onClick={() => setAll(true)}>
                Change {(address.label ?? address.name).toLowerCase()}
              </Button>
            )}
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="change-app-key" disabled={!form.ready || busy}>
            {busy && <Spinner data-icon="inline-start" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
