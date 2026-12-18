import { useState } from 'react'
import { useNavigate } from 'react-router'
import { openAccountDialog, useQuery } from '@renshi/app'
import {
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldDescription,
  FieldLabel,
  Skeleton,
  Spinner,
  ToggleGroup,
  ToggleGroupItem
} from '@renshi/ui'
import { ChevronRightIcon, InboxIcon, PlusIcon } from 'lucide-react'
import { mail } from './calls'
import { mailboxPatch, mailboxState } from './format'
import { MailboxMark } from './parts'
import { SectionHead, StateLine, useSaveAsTyped } from './settings-parts'
import { useMailboxList } from './shell'
import { DEFAULT_UNDO_SEND, UNDO_SEND_SECONDS, mailboxLabel, type AccountId, type AccountView, type Prefs } from './types'

/** A mailbox's page in Mail's settings. Opened from the list, with `fromList`: its ‹ Mailboxes goes back. */
export const mailboxSettingsPath = (account: AccountId) => `/settings/m/${encodeURIComponent(account)}`

/**
 * Mail's settings, shown by Renshi in Settings, Apps (the manifest's `"settings": true`), level one: the mailboxes (a
 * row opens its page, `/settings/m/<account>`: `settings-mailbox.tsx`), Add mailbox, and General, what applies to all
 * of them (remote images, Undo send). No mailbox: an empty state with one Add button. Renshi's Writing help card is
 * above the page: Mail says nothing of it.
 */
export function MailSettings() {
  const saved = useQuery(() => mail.prefs())
  const { accounts, reload, loading } = useMailboxList()
  const add = useAddMailbox(accounts)
  const several = accounts.length > 1
  return (
    <div className="box-content flex max-w-xl flex-col gap-7 p-6">
      {loading ? (
        <MailboxesLoading onAdd={add} />
      ) : accounts.length ? (
        <Mailboxes accounts={accounts} onAdd={add} onRetried={reload} />
      ) : (
        <NoMailbox onAdd={add} />
      )}
      <div className="flex flex-col gap-5 border-t pt-6">
        <SectionHead
          title="General"
          description={several || loading ? 'These apply to every mailbox.' : 'These apply to the whole of Mail, however many mailboxes it holds.'}
        />
        {saved.data ? <General saved={saved.data} /> : saved.error ? <p className="text-sm text-destructive">{saved.error}</p> : <GeneralLoading />}
      </div>
    </div>
  )
}

/**
 * Add mailbox: Renshi's dialog (the address and its password), then the new mailbox's page, its name field focused,
 * "your name" copied from the first mailbox.
 */
export function useAddMailbox(accounts: AccountView[]) {
  const navigate = useNavigate()
  return async () => {
    const before = new Set(accounts.map((a) => a.id))
    const id = await openAccountDialog()
    if (!id || before.has(id)) return
    const name = accounts[0]?.name.trim()
    if (name) {
      const prefs = await mail.prefs().catch(() => undefined)
      if (prefs) await mail.setPrefs(mailboxPatch(prefs, id, { name })).catch(() => undefined)
    }
    navigate(mailboxSettingsPath(id), { state: { added: true, fromList: true } })
  }
}

function AddButton({ onAdd }: { onAdd: () => Promise<void> }) {
  return (
    <Button variant="outline" size="sm" onClick={() => void onAdd()}>
      <PlusIcon data-icon="inline-start" />
      Add mailbox
    </Button>
  )
}

/** Settings → Mailboxes: each one, its state and the one action that helps, a chevron to its page; Add mailbox. */
function Mailboxes({ accounts, onAdd, onRetried }: { accounts: AccountView[]; onAdd: () => Promise<void>; onRetried: () => void }) {
  const navigate = useNavigate()
  const several = accounts.length > 1
  const [retrying, setRetrying] = useState<AccountId>()
  const retry = async (account: AccountId) => {
    setRetrying(account)
    try {
      await mail.sync({ box: 'inbox', account }).catch(() => undefined)
    } finally {
      setRetrying(undefined)
      onRetried()
    }
  }
  return (
    <section className="flex flex-col gap-3">
      <SectionHead
        title="Mailboxes"
        description={`Open a mailbox for its name, signatures, servers and password.${several ? ' All inboxes shows them together.' : ''}`}
        action={<AddButton onAdd={onAdd} />}
      />
      <div className="flex flex-col overflow-hidden rounded-xl border">
        {accounts.map((a) => {
          const state = mailboxState(a)
          const open = () => navigate(mailboxSettingsPath(a.id), { state: { fromList: true } })
          return (
            <div key={a.id} className="flex items-center gap-2 border-t pr-2 first:border-t-0 hover:bg-muted/50">
              <button
                type="button"
                aria-label={`Open ${mailboxLabel(a)}’s settings`}
                className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                onClick={open}
              >
                <MailboxMark account={a} size="lg" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="max-w-3/5 flex-none truncate text-sm font-medium">{mailboxLabel(a) || 'No address'}</span>
                    {a.mailboxName && a.address && <span className="min-w-0 truncate text-sm text-muted-foreground">{a.address}</span>}
                    {several && a.default && <Badge variant="secondary">Default</Badge>}
                  </span>
                  <StateLine account={a} />
                </span>
              </button>
              {state.action === 'sign-in' && (
                <Button variant="outline" size="sm" onClick={() => void openAccountDialog({ account: a.id })}>
                  Sign in again
                </Button>
              )}
              {state.action === 'retry' && (
                <Button variant="outline" size="sm" disabled={retrying === a.id} onClick={() => void retry(a.id)}>
                  {retrying === a.id && <Spinner data-icon="inline-start" />}
                  Try again
                </Button>
              )}
              <ChevronRightIcon aria-hidden className="size-4 shrink-0 cursor-pointer text-muted-foreground" onClick={open} />
            </div>
          )
        })}
      </div>
      {several && <FieldDescription>A reply always goes from the mailbox the email came to. New messages start from the default.</FieldDescription>}
    </section>
  )
}

/** No mailbox (first use, or the last one removed): one Add button. */
function NoMailbox({ onAdd }: { onAdd: () => Promise<void> }) {
  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="Mailboxes" />
      <Empty variant="outline">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon />
          </EmptyMedia>
          <EmptyTitle>No mailbox yet</EmptyTitle>
          <EmptyDescription>Add your email address and its password. Mail finds the servers, then opens the mailbox for its name and signature.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => void onAdd()}>
            <PlusIcon data-icon="inline-start" />
            Add mailbox
          </Button>
        </EmptyContent>
      </Empty>
    </section>
  )
}

/** The heading and Add mailbox at once; the rows as skeletons until the mailboxes are read. */
function MailboxesLoading({ onAdd }: { onAdd: () => Promise<void> }) {
  return (
    <section className="flex flex-col gap-3" aria-busy>
      <SectionHead title="Mailboxes" description="Open a mailbox for its name, signatures, servers and password." action={<AddButton onAdd={onAdd} />} />
      <div className="flex flex-col overflow-hidden rounded-xl border">
        {[0, 1].map((i) => (
          <div key={i} className="flex items-center gap-3 border-t px-3.5 py-3 first:border-t-0">
            <Skeleton className="size-7 rounded-md" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-3.5 w-56" />
              <Skeleton className="h-2.5 w-24" />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

/** Remote images and Undo send, saved as chosen. */
function General({ saved }: { saved: Prefs }) {
  const [prefs, setPrefs] = useState(saved)
  const save = useSaveAsTyped()
  const change = (patch: Partial<Prefs>) => {
    setPrefs((now) => ({ ...now, ...patch }))
    save(patch)
  }
  return (
    <>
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
        <FieldDescription>Pictures an email loads from the web when you read it.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel id="mail-undo-send">Undo send</FieldLabel>
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={0}
          aria-labelledby="mail-undo-send"
          value={String(prefs.undoSend ?? DEFAULT_UNDO_SEND)}
          onValueChange={(value) => value && change({ undoSend: Number(value) as Prefs['undoSend'] })}
        >
          {UNDO_SEND_SECONDS.map((n) => (
            <ToggleGroupItem key={n} value={String(n)}>
              {n} s
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <FieldDescription>How long a message waits after Send, for Undo.</FieldDescription>
      </Field>
    </>
  )
}

function GeneralLoading() {
  return (
    <>
      {['w-28', 'w-20'].map((label, i) => (
        <div key={label} className="flex flex-col gap-2">
          <Skeleton className={`h-3.5 ${label}`} />
          <Skeleton className={i ? 'h-8 w-48' : 'h-8 w-56'} />
        </div>
      ))}
    </>
  )
}
