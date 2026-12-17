import { useEffect, useRef, useState, type ReactNode } from 'react'
import { openAppSettings, useQuery } from '@renshi/app'
import { Button, Field, FieldGroup, FieldLabel, FieldTitle, Input, Skeleton, Textarea, ToggleGroup, ToggleGroupItem } from '@renshi/ui'
import { mail } from './calls'
import type { Account, Prefs } from './types'

/** Typing pauses this long before what was typed is saved (and as the page goes). */
const SAVE_MS = 400

/**
 * Mail's settings, shown by Renshi in Settings, Apps (the manifest's `"settings": true`): the name shown to others, the
 * signature, remote images, all saved as typed (`setPrefs`), then where the mailbox is, as Renshi names the servers it
 * signed in to (`account`), and Change key, which opens Renshi's key dialog (`openAppSettings`).
 */
export function MailSettings() {
  const saved = useQuery(() => mail.prefs())
  const account = useQuery(() => mail.account())
  return (
    <div className="p-6">
      <FieldGroup className="max-w-md">
        {saved.data ? <PrefsFields saved={saved.data} /> : saved.error ? <p className="text-sm text-destructive">{saved.error}</p> : <PrefsSkeleton />}
        <Servers account={account.data} loading={account.loading && !account.data} />
      </FieldGroup>
    </div>
  )
}

/** The fields, as saved when the page opened; each change goes to server.ts as typed. */
function PrefsFields({ saved }: { saved: Prefs }) {
  const [prefs, setPrefs] = useState(saved)
  const save = useSaveAsTyped()
  const change = (patch: Partial<Prefs>) => {
    setPrefs((now) => ({ ...now, ...patch }))
    save(patch)
  }
  return (
    <>
      <Field>
        <FieldLabel htmlFor="mail-name">Name shown to others</FieldLabel>
        <Input id="mail-name" value={prefs.name} autoComplete="name" onChange={(e) => change({ name: e.target.value })} />
      </Field>
      <Field>
        <FieldLabel htmlFor="mail-signature">Signature</FieldLabel>
        <Textarea id="mail-signature" rows={3} className="min-h-20" value={prefs.signature} onChange={(e) => change({ signature: e.target.value })} />
      </Field>
      <Field>
        <FieldLabel id="mail-images">Remote images</FieldLabel>
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={0}
          aria-labelledby="mail-images"
          value={prefs.images}
          // A press on the one chosen leaves it chosen.
          onValueChange={(value) => value && change({ images: value as Prefs['images'] })}
        >
          <ToggleGroupItem value="ask">Ask each time</ToggleGroupItem>
          <ToggleGroupItem value="always">Always show</ToggleGroupItem>
        </ToggleGroup>
      </Field>
    </>
  )
}

/**
 * Saves a change after typing pauses, the changes since the last save together; what is waiting is saved as the page
 * goes (Settings closed, another tab).
 */
function useSaveAsTyped() {
  const waiting = useRef<Partial<Prefs> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const flush = () => {
    clearTimeout(timer.current)
    const change = waiting.current
    waiting.current = null
    if (change) void mail.setPrefs(change)
  }
  useEffect(() => flush, [])
  return (patch: Partial<Prefs>) => {
    waiting.current = { ...waiting.current, ...patch }
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_MS)
  }
}

function PrefsSkeleton() {
  return (
    <>
      {[9, 20, 8].map((height, i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className={height === 20 ? 'h-20 w-full' : height === 9 ? 'h-9 w-full' : 'h-8 w-56'} />
        </div>
      ))}
    </>
  )
}

/** Where the mailbox is; Change key opens Renshi's dialog with the servers and the password. */
function Servers({ account, loading }: { account?: Account; loading: boolean }) {
  return (
    <Field>
      <FieldTitle>Servers</FieldTitle>
      <dl className="flex flex-col gap-1 text-sm">
        <Server name="Incoming" value={account?.imap} loading={loading} />
        <Server name="Outgoing" value={account?.smtp} loading={loading} />
        <Server name="Address" value={account?.address} loading={loading} />
      </dl>
      <Button variant="outline" size="sm" className="self-start" onClick={() => openAppSettings()}>
        Change key
      </Button>
    </Field>
  )
}

function Server({ name, value, loading }: { name: string; value?: string; loading: boolean }) {
  let shown: ReactNode = value
  if (loading) shown = <Skeleton className="h-4 w-48" />
  else if (!value) shown = <span className="text-muted-foreground">Not reached</span>
  return (
    <div className="flex items-center gap-3">
      <dt className="w-18 shrink-0 text-muted-foreground">{name}</dt>
      <dd className="min-w-0 break-all">{shown}</dd>
    </div>
  )
}
