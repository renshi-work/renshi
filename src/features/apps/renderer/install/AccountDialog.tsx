import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@renshi/design/components/alert-dialog'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { FieldError, FieldGroup } from '@renshi/design/components/field'
import { Spinner } from '@renshi/design/components/spinner'
import { accountHolderId, accountKeyDefs, accountsOf, type AppInstallation, type AppManifest } from '../../shared'
import { useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { appsClient } from '../client'
import { useApp } from '../use-apps'
import { AppKeyFields } from './AppKeyFields'
import { ChangeAppKeyDialog } from './ChangeAppKeyDialog'
import { useAppKeys } from './use-app-keys'

/**
 * Renshi's dialog for one account of an installation (SDK 1.6, manifest `accounts`: Mail's mailboxes): Add ‹noun› (the
 * set's keys, checked by the app before they are kept), Change (`ChangeAppKeyDialog` on the account's holder), Remove
 * (an AlertDialog). Opened by the app's page (`openAccountDialog`, only on the user's press: `host/frame-host.ts`) or
 * the installation's page in Settings; mounted once, by App (`AccountDialogs`).
 */

/** What the dialog is asked for: an account to add (none named), one's keys to change, or its removal. */
export interface AccountRequest {
  installationId: string
  account?: string
  remove?: boolean
}

interface Asked extends AccountRequest {
  nonce: number
  done: (account: string | null) => void
}

let asked: Asked | null = null
let nonce = 0
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
function show(next: Asked | null) {
  asked = next
  for (const listener of [...listeners]) listener()
}

/** Opens the dialog; resolves to the account's id once added, changed or removed, null when the user cancels. One at a time. */
export function openAccountDialog(request: AccountRequest): Promise<string | null> {
  asked?.done(null)
  return new Promise((resolve) => {
    const made: Asked = {
      ...request,
      nonce: ++nonce,
      done: (account) => {
        if (asked === made) show(null)
        resolve(account)
      }
    }
    show(made)
  })
}

/** The dialog asked last, while it is open. Mounted once, by App. */
export function AccountDialogs() {
  const now = useSyncExternalStore(subscribe, () => asked)
  return now && <AccountDialog key={now.nonce} asked={now} />
}

/** What one account is called: "mailbox" (manifest `accounts.noun`), else "account". */
export const accountNoun = (manifest: Pick<AppManifest, 'accounts'> | undefined) => manifest?.accounts?.noun ?? 'account'

function AccountDialog({ asked: { installationId, account, remove, done } }: { asked: Asked }) {
  const settings = useSettings()
  const installation = settings.apps.find((a) => a.id === installationId)
  const manifest = useApp(installation?.app)?.manifest
  const found = installation && account !== undefined ? accountsOf(installation).find((a) => a.id === account) : undefined
  // The account as the dialog opened on it: one it just removed stays until the dialog closes.
  const [opened] = useState(found)
  const known = found ?? opened
  // An installation or account that is not there, or an app without accounts once read: nothing to open.
  const gone = !installation || (account !== undefined && !known) || (!!manifest && !manifest.accounts)
  useEffect(() => {
    if (gone) done(null)
  }, [gone, done])
  if (gone || !manifest?.accounts) return null
  const label = known?.keyValues?.[manifest.accounts.label]
  if (known && remove) return <RemoveAccount installation={installation} manifest={manifest} account={known.id} label={label} done={done} />
  if (known) return <EditAccount installation={installation} manifest={manifest} account={known.id} label={label} done={done} />
  return <AddAccount installation={installation} manifest={manifest} done={done} />
}

interface PartProps {
  installation: AppInstallation
  manifest: AppManifest
  done: (account: string | null) => void
}

/** Add ‹noun›: the set's keys, as the install dialog asks them; the app's check first, a label already there refused. */
function AddAccount({ installation, manifest, done }: PartProps) {
  const defs = accountKeyDefs(manifest)
  const form = useAppKeys(defs, undefined, { of: installation.app })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const noun = accountNoun(manifest)

  const save = async () => {
    if (!form.ready || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await appsClient.addAccount(installation.id, form.typed)
      if (!result.ok) return form.refuse(result.refused, result.lines)
      done(result.account)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && done(null)}>
      <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>Add {noun}</DialogTitle>
        </DialogHeader>
        <form
          id="add-app-account"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <FieldGroup>
            <AppKeyFields form={form} placeholder={() => 'Paste it here'} autoFocus />
            {error && <FieldError>{error}</FieldError>}
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => done(null)}>
            Cancel
          </Button>
          <Button type="submit" form="add-app-account" disabled={!form.ready || busy}>
            {busy && <Spinner data-icon="inline-start" />}
            Add {noun}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** One account's keys changed, on its own holder: the secret alone while its plain keys are saved. */
function EditAccount({ installation, manifest, account, label, done }: PartProps & { account: string; label?: string }) {
  // Read as the dialog closes, in the same press as Save: a ref, not state.
  const saved = useRef(false)
  return (
    <ChangeAppKeyDialog
      of={installation.app}
      holderId={accountHolderId(installation.id, account)}
      defs={accountKeyDefs(manifest)}
      title={label ? `Change ${label}` : `Change ${accountNoun(manifest)}`}
      open
      onSaved={() => (saved.current = true)}
      onOpenChange={(open) => !open && done(saved.current ? account : null)}
    />
  )
}

/** Remove ‹label›?: its keys leave this computer, the app drops what it kept of it (`onAccountRemoved`). */
function RemoveAccount({ installation, manifest, account, label, done }: PartProps & { account: string; label?: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const noun = accountNoun(manifest)
  const remove = async () => {
    setBusy(true)
    setError('')
    try {
      await appsClient.removeAccount(installation.id, account)
      done(account)
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }
  return (
    <AlertDialog open onOpenChange={(open) => !open && !busy && done(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {label ?? `this ${noun}`}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its keys leave this computer, and {installation.name} forgets what it kept of this {noun}. You can add it again later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FieldError>{error}</FieldError>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(e) => {
              // Closed once it is done, not before.
              e.preventDefault()
              void remove()
            }}
          >
            {busy && <Spinner data-icon="inline-start" />}
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
