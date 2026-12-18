import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router'
import { openAccountDialog, useQuery } from '@renshi/app'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  cn,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
  Input,
  Skeleton,
  Spinner,
  toast
} from '@renshi/ui'
import { ChevronLeftIcon, CircleCheckIcon, KeyRoundIcon, SendIcon, Trash2Icon } from 'lucide-react'
import { mail } from './calls'
import { mailboxInitial, mailboxPatch, mailboxState, type MailboxNames } from './format'
import { MAILBOX_COLOR_NAMES, MailboxMark, mailboxTone, ProblemAlert } from './parts'
import { SectionHead, StateLine, useSaveAsTyped } from './settings-parts'
import { Signatures } from './settings-signatures'
import { useMailboxList } from './shell'
import { FIRST_ACCOUNT, MAILBOX_COLORS, mailboxLabel, type AccountView, type Prefs } from './types'

/**
 * One mailbox's page in Mail's settings (`/settings/m/<account>`): its header (‹ Mailboxes back to the list), then
 * its name in Mail, colour and the user's name there, its signatures, whether new messages start from it, its servers
 * and password, and Remove. Everything here is this mailbox's alone; names are saved as typed (`setPrefs`).
 */
export function MailboxSettings() {
  const { account: id } = useParams()
  const location = useLocation()
  const added = (location.state as { added?: boolean } | null)?.added === true
  const back = useBackToMailboxes()
  const { accounts, reload, loading } = useMailboxList()
  const saved = useQuery(() => mail.prefs())
  const account = accounts.find((a) => a.id === id)
  if (!account) {
    if (loading) return <MailboxLoading />
    return <Navigate to="/settings" replace />
  }
  const several = accounts.length > 1
  const state = mailboxState(account)
  return (
    <div className="box-content flex max-w-xl flex-col gap-7 p-6">
      <Head account={account} several={several} onBack={back} />
      {added && !state.trouble && (
        <Alert>
          <CircleCheckIcon className="text-success-text" />
          <AlertTitle>Mailbox added</AlertTitle>
          <AlertDescription>Its first sync has started. Name it and give it a signature meanwhile, or go back: both can wait.</AlertDescription>
        </Alert>
      )}
      <Trouble account={account} onRetried={reload} />
      <FieldGroup>
        {saved.data ? (
          <Names key={account.id} saved={saved.data} account={account} focus={added} />
        ) : saved.error ? (
          <p className="text-sm text-destructive">{saved.error}</p>
        ) : (
          <NamesLoading />
        )}
        <Colour account={account} onChanged={reload} />
        <Signatures key={`signatures:${account.id}`} account={account} onChanged={reload} />
        {several && <NewMessages account={account} accounts={accounts} onChanged={reload} />}
        <Servers account={account} />
      </FieldGroup>
      <Remove account={account} onRemoved={back} />
    </div>
  )
}

/** ‹ Mailboxes; the mailbox's mark, name (else its address), Default, its address and state. */
function Head({ account, several, onBack }: { account: AccountView; several: boolean; onBack: () => void }) {
  const state = mailboxState(account)
  return (
    <div className="flex flex-col gap-3.5">
      <div>
        <Button variant="ghost" size="sm" className="-ml-1.5 text-muted-foreground" onClick={onBack}>
          <ChevronLeftIcon data-icon="inline-start" />
          Mailboxes
        </Button>
      </div>
      <div className="flex items-center gap-3">
        <MailboxMark account={account} size="xl" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-base font-semibold">{mailboxLabel(account) || 'No address'}</h2>
            {several && account.default && <Badge variant="secondary">Default</Badge>}
          </div>
          <div className="flex min-w-0 items-center gap-2.5">
            {account.mailboxName && <span className="min-w-0 truncate text-sm text-muted-foreground">{account.address}</span>}
            {!state.trouble && <StateLine account={account} className="shrink-0" />}
          </div>
        </div>
      </div>
    </div>
  )
}

/** A problem leads the page: a refused password with Sign in again, else the server's with Try again. */
function Trouble({ account, onRetried }: { account: AccountView; onRetried: () => void }) {
  const state = mailboxState(account)
  const [retrying, setRetrying] = useState(false)
  if (!state.trouble) return null
  if (state.action === 'sign-in') {
    const why = account.line ?? (account.problem?.kind === 'password' ? account.problem.text : undefined)
    return (
      <ProblemAlert
        title={account.state === 'missing' ? 'Not signed in' : 'Password refused'}
        description={`${why ? `${why.trim().replace(/\.?$/, '.')} ` : ''}This mailbox cannot send until it signs in.`}
        action={
          <Button size="sm" onClick={() => void openAccountDialog({ account: account.id })}>
            <KeyRoundIcon data-icon="inline-start" />
            Sign in again
          </Button>
        }
      />
    )
  }
  const retry = async () => {
    setRetrying(true)
    try {
      await mail.sync({ box: 'inbox', account: account.id }).catch(() => undefined)
    } finally {
      setRetrying(false)
      onRetried()
    }
  }
  return (
    <ProblemAlert
      title={state.text}
      action={
        <Button variant="outline" size="sm" disabled={retrying} onClick={() => void retry()}>
          {retrying && <Spinner data-icon="inline-start" />}
          Try again
        </Button>
      }
    />
  )
}

/** Its name in Mail and the user's name shown to others, saved as typed (`mailboxPatch`). */
function Names({ saved, account, focus }: { saved: Prefs; account: AccountView; focus: boolean }) {
  const [prefs, setPrefs] = useState(saved)
  const save = useSaveAsTyped()
  const own = account.id === FIRST_ACCOUNT ? { name: prefs.name, mailboxName: prefs.mailboxName } : prefs.accounts?.[account.id]
  const change = (patch: MailboxNames) => {
    const next = mailboxPatch(prefs, account.id, patch)
    setPrefs((now) => ({ ...now, ...next }))
    save(next)
  }
  return (
    <>
      <Field>
        <FieldLabel htmlFor="mail-mailbox-name">Mailbox name</FieldLabel>
        <Input
          id="mail-mailbox-name"
          value={own?.mailboxName ?? ''}
          placeholder="Work, Personal…"
          autoComplete="off"
          autoFocus={focus}
          onChange={(e) => change({ mailboxName: e.target.value })}
        />
        <FieldDescription>Shown in Mail instead of the address. Only you see it.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="mail-name">Your name</FieldLabel>
        <Input id="mail-name" value={own?.name ?? account.name} autoComplete="name" onChange={(e) => change({ name: e.target.value })} />
        <FieldDescription>Shown to the people you write to.</FieldDescription>
      </Field>
    </>
  )
}

function NamesLoading() {
  return (
    <>
      {[0, 1].map((i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-9 w-full" />
        </div>
      ))}
    </>
  )
}

/** Its colour: one of the 8 (`setMailboxColor`), shown at once; its mark beside its emails, the sidebar and From. */
function Colour({ account, onChanged }: { account: AccountView; onChanged: () => void }) {
  const [shown, setShown] = useState(account.color)
  useEffect(() => setShown(account.color), [account.color])
  const pick = async (color: number) => {
    const was = shown
    setShown(color)
    try {
      await mail.setMailboxColor(account.id, color)
      onChanged()
    } catch (err) {
      setShown(was)
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }
  return (
    <Field>
      <FieldTitle id="mail-colour">Colour</FieldTitle>
      <div role="radiogroup" aria-labelledby="mail-colour" className="flex flex-wrap gap-2.5 p-0.5">
        {Array.from({ length: MAILBOX_COLORS }, (_, color) => {
          const on = color === shown
          return (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={MAILBOX_COLOR_NAMES[color]}
              className={cn(
                'flex size-7 items-center justify-center rounded-lg text-xs font-bold outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                mailboxTone(color),
                on && 'ring-2 ring-foreground ring-offset-2 ring-offset-background'
              )}
              onClick={() => !on && void pick(color)}
            >
              {on && mailboxInitial(account.address, account.mailboxName)}
            </button>
          )
        })}
      </div>
      <FieldDescription>The mark beside this mailbox’s emails in All inboxes, the sidebar and From.</FieldDescription>
    </Field>
  )
}

/** Whether new messages start from this mailbox (`setDefaultAccount`); several mailboxes only. */
function NewMessages({ account, accounts, onChanged }: { account: AccountView; accounts: AccountView[]; onChanged: () => void }) {
  const [making, setMaking] = useState(false)
  const current = accounts.find((a) => a.default)
  const make = async () => {
    setMaking(true)
    try {
      await mail.setDefaultAccount(account.id)
      onChanged()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setMaking(false)
    }
  }
  return (
    <Field>
      <FieldTitle>New messages</FieldTitle>
      {account.default ? (
        <div className="flex items-center gap-2 text-sm">
          <Badge variant="secondary">Default</Badge>
          <span>New messages start from this mailbox.</span>
        </div>
      ) : (
        // In a div: a Field stretches its children (`*:w-full`), the button keeps its size.
        <div>
          <Button variant="outline" size="sm" disabled={making} onClick={() => void make()}>
            {making ? <Spinner data-icon="inline-start" /> : <SendIcon data-icon="inline-start" />}
            Make this the default
          </Button>
        </div>
      )}
      <FieldDescription>
        {account.default
          ? 'To change it, open another mailbox and make it the default. A reply always goes from the mailbox the email came to.'
          : `New messages start from ${current ? mailboxLabel(current) : 'another mailbox'} now. A reply always goes from the mailbox the email came to.`}
      </FieldDescription>
    </Field>
  )
}

/** Where the mailbox is, and Renshi's dialog with its servers and password (Sign in again when refused). */
function Servers({ account }: { account: AccountView }) {
  // v1's call, for the first mailbox until server.ts's view of it names its servers.
  const first = useQuery(() => (account.id === FIRST_ACCOUNT && !account.imap ? mail.account() : Promise.resolve(undefined)), [account.id, account.imap])
  const loading = first.loading && !account.imap
  const refused = mailboxState(account).action === 'sign-in'
  return (
    <Field>
      <FieldTitle>Servers and password</FieldTitle>
      <dl className="flex flex-col gap-1 text-sm">
        <Server name="Incoming" value={account.imap ?? first.data?.imap} loading={loading} />
        <Server name="Outgoing" value={account.smtp ?? first.data?.smtp} loading={loading} />
        <Server name="Address" value={account.address || first.data?.address} loading={loading} />
      </dl>
      <div>
        <Button variant="outline" size="sm" onClick={() => void openAccountDialog({ account: account.id })}>
          <KeyRoundIcon data-icon="inline-start" />
          {refused ? 'Sign in again' : 'Change password'}
        </Button>
      </div>
    </Field>
  )
}

function Server({ name, value, loading }: { name: string; value?: string; loading: boolean }) {
  let shown: ReactNode = value
  if (loading) shown = <Skeleton className="h-4 w-48" />
  else if (!value) shown = <span className="text-muted-foreground">Not reached</span>
  return (
    <div className="flex items-center gap-3">
      <dt className="w-19 shrink-0 text-muted-foreground">{name}</dt>
      <dd className="min-w-0 break-all">{shown}</dd>
    </div>
  )
}

/** Remove from Mail: Renshi's dialog asks first; once removed, back to the list (its empty state after the last one). */
function Remove({ account, onRemoved }: { account: AccountView; onRemoved: () => void }) {
  const remove = async () => {
    const done = await openAccountDialog({ account: account.id, remove: true })
    if (done) onRemoved()
  }
  return (
    <div className="flex items-center gap-4 border-t pt-6">
      <div className="min-w-0 flex-1">
        <SectionHead title="Remove from Mail" description="Its copy, drafts and signatures leave this computer. The emails stay on the server." />
      </div>
      <Button variant="outline" size="sm" className="shrink-0 text-destructive hover:text-destructive" onClick={() => void remove()}>
        <Trash2Icon data-icon="inline-start" />
        Remove mailbox…
      </Button>
    </div>
  )
}

/**
 * ‹ Mailboxes: back in the history to the list it was opened from (in Settings, where the page follows its own paths in
 * place, as in Mail), else to the list in its place (opened from a message's Edit signatures…).
 */
function useBackToMailboxes() {
  const navigate = useNavigate()
  const fromList = (useLocation().state as { fromList?: boolean } | null)?.fromList === true
  return () => void (fromList ? navigate(-1) : navigate('/settings', { replace: true }))
}

/** Until the mailboxes are read: the way back, and skeletons. */
function MailboxLoading() {
  const back = useBackToMailboxes()
  return (
    <div className="box-content flex max-w-xl flex-col gap-7 p-6" aria-busy>
      <div>
        <Button variant="ghost" size="sm" className="-ml-1.5 text-muted-foreground" onClick={back}>
          <ChevronLeftIcon data-icon="inline-start" />
          Mailboxes
        </Button>
      </div>
      <div className="flex items-center gap-3">
        <Skeleton className="size-9 rounded-lg" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-56" />
        </div>
      </div>
      <NamesLoading />
    </div>
  )
}
