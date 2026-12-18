import { useEffect, useRef, useState, type ReactNode } from 'react'
import { openAccountDialog, useQuery, useSetting } from '@renshi/app'
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
  Textarea,
  ToggleGroup,
  ToggleGroupItem
} from '@renshi/ui'
import { CircleAlertIcon, KeyRoundIcon, MoreHorizontalIcon, PenLineIcon, PlusIcon, SendIcon, Trash2Icon, WifiOffIcon } from 'lucide-react'
import { mail } from './calls'
import { mailboxPatch, mailboxState } from './format'
import { MailboxMark } from './parts'
import { useMailboxList } from './shell'
import { DEFAULT_UNDO_SEND, FIRST_ACCOUNT, UNDO_SEND_SECONDS, mailboxLabel, type Account, type AccountId, type AccountView, type MailboxPrefs, type Prefs } from './types'

/** Typing pauses this long before what was typed is saved (and as the page goes). */
const SAVE_MS = 400

/**
 * Mail's settings, shown by Renshi in Settings, Apps (the manifest's `"settings": true`): the mailboxes (each one's
 * name or address and state, the Default mark, ⋯ with Change password and Remove, which open Renshi's account dialog,
 * and Add mailbox); then a mailbox's name in Mail, the user's name shown to others and signature, remote images, Undo send,
 * all saved as typed (`setPrefs`); where the mailbox is; and where the writing help's agent is chosen (Renshi's
 * `renshi.writingAgent` field).
 */
export function MailSettings() {
  const saved = useQuery(() => mail.prefs())
  const { accounts, reload } = useMailboxList()
  const [editing, setEditing] = useState<AccountId>()
  const shown = accounts.find((a) => a.id === editing) ?? accounts[0]
  return (
    <div className="p-6">
      <FieldGroup className="max-w-xl">
        <Mailboxes accounts={accounts} onEdit={setEditing} onRetried={reload} />
        {saved.data ? (
          <PrefsFields saved={saved.data} accounts={accounts} account={shown} onAccount={setEditing} />
        ) : saved.error ? (
          <p className="text-sm text-destructive">{saved.error}</p>
        ) : (
          <PrefsSkeleton />
        )}
        <Servers account={shown} />
        <WritingHelp />
      </FieldGroup>
    </div>
  )
}

/** Settings → Mailboxes: each one, its state and ⋯, and Add mailbox (Renshi's dialog, today's sign-in). */
function Mailboxes({ accounts, onEdit, onRetried }: { accounts: AccountView[]; onEdit: (id: AccountId) => void; onRetried: () => void }) {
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
    <Field>
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <FieldTitle>Mailboxes</FieldTitle>
          <FieldDescription>The mailboxes of this Mail. Each keeps its own folders, signature and password; All inboxes shows them together.</FieldDescription>
        </div>
        <Button variant="outline" size="sm" onClick={() => void openAccountDialog()}>
          <PlusIcon data-icon="inline-start" />
          Add mailbox
        </Button>
      </div>
      {accounts.length > 0 && (
        <div className="flex flex-col rounded-lg border">
          {accounts.map((a, i) => {
            const state = mailboxState(a)
            return (
              <div key={a.id} className={i > 0 ? 'flex items-center gap-3 border-t py-3 pr-2 pl-3.5' : 'flex items-center gap-3 py-3 pr-2 pl-3.5'}>
                <MailboxMark account={a} size="lg" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-medium">{mailboxLabel(a) || 'No address'}</span>
                    {a.mailboxName && a.address && <span className="min-w-0 truncate text-sm text-muted-foreground">{a.address}</span>}
                    {several && a.default && <Badge variant="secondary">Default</Badge>}
                  </div>
                  <span className={state.trouble ? 'flex items-center gap-1.5 text-xs font-medium text-destructive' : 'flex items-center gap-1.5 text-xs text-muted-foreground'}>
                    {state.trouble === 'offline' ? (
                      <WifiOffIcon className="size-3.5 shrink-0" />
                    ) : state.trouble ? (
                      <CircleAlertIcon className="size-3.5 shrink-0" />
                    ) : (
                      a.state === 'connected' && <span aria-hidden className="size-2 shrink-0 rounded-full bg-success" />
                    )}
                    <span className="min-w-0 break-words">{state.text}</span>
                  </span>
                </div>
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
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon-sm" variant="ghost" aria-label={`More for ${mailboxLabel(a)}`}>
                      <MoreHorizontalIcon />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-70">
                    <DropdownMenuItem onSelect={() => onEdit(a.id)}>
                      <PenLineIcon />
                      Name and signature
                    </DropdownMenuItem>
                    {several && !a.default && (
                      <DropdownMenuItem onSelect={() => void mail.setDefaultAccount(a.id)}>
                        <SendIcon />
                        Send new messages from here
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => void openAccountDialog({ account: a.id })}>
                      <KeyRoundIcon />
                      Change password
                    </DropdownMenuItem>
                    {several && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => void openAccountDialog({ account: a.id, remove: true })}>
                          <Trash2Icon />
                          Remove from Mail
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )
          })}
        </div>
      )}
      {several && <FieldDescription>A reply always goes from the mailbox the email came to. New messages start from the default; From changes it.</FieldDescription>}
    </Field>
  )
}

/**
 * A mailbox's name in Mail, the user's name shown to others and the signature (the first one's are v1's fields), then
 * remote images; each change saved as typed.
 */
function PrefsFields({ saved, accounts, account, onAccount }: { saved: Prefs; accounts: AccountView[]; account?: AccountView; onAccount: (id: AccountId) => void }) {
  const [prefs, setPrefs] = useState(saved)
  const save = useSaveAsTyped()
  const change = (patch: Partial<Prefs>) => {
    setPrefs((now) => ({ ...now, ...patch }))
    save(patch)
  }
  const id = account?.id ?? FIRST_ACCOUNT
  const own: MailboxPrefs =
    id === FIRST_ACCOUNT
      ? { name: prefs.name, signature: prefs.signature, mailboxName: prefs.mailboxName }
      : (prefs.accounts?.[id] ?? { name: account?.name ?? '', signature: account?.signature ?? '', mailboxName: account?.mailboxName })
  const changeMailbox = (patch: Partial<MailboxPrefs>) => change(mailboxPatch(prefs, id, patch))
  return (
    <>
      {accounts.length > 1 && (
        <Field>
          <FieldLabel htmlFor="mail-mailbox">Mailbox</FieldLabel>
          <Select value={id} onValueChange={onAccount}>
            <SelectTrigger id="mail-mailbox" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  <MailboxMark account={a} size="md" />
                  <span className="truncate">{mailboxLabel(a)}</span>
                  {a.mailboxName && <span className="truncate text-muted-foreground">{a.address}</span>}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="mail-mailbox-name">Mailbox name</FieldLabel>
        <Input
          id="mail-mailbox-name"
          value={own.mailboxName ?? ''}
          placeholder="Work, Personal…"
          autoComplete="off"
          onChange={(e) => changeMailbox({ mailboxName: e.target.value })}
        />
        <FieldDescription>Shown in Mail instead of the address. Only you see it.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="mail-name">Your name</FieldLabel>
        <Input id="mail-name" value={own.name} autoComplete="name" onChange={(e) => changeMailbox({ name: e.target.value })} />
        <FieldDescription>Shown to the people you write to.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="mail-signature">Signature</FieldLabel>
        <Textarea id="mail-signature" rows={3} className="min-h-20" value={own.signature} onChange={(e) => changeMailbox({ signature: e.target.value })} />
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

/** Where the mailbox is; Change password opens Renshi's dialog with the servers and the password. */
function Servers({ account }: { account?: AccountView }) {
  // v1's call, for the first mailbox until server.ts's view of each one says it.
  const first = useQuery(() => mail.account())
  const v1: Account | undefined = !account || account.id === FIRST_ACCOUNT ? first.data : undefined
  const loading = first.loading && !first.data && !account?.imap
  return (
    <Field>
      <FieldTitle>Servers</FieldTitle>
      <dl className="flex flex-col gap-1 text-sm">
        <Server name="Incoming" value={account?.imap ?? v1?.imap} loading={loading} />
        <Server name="Outgoing" value={account?.smtp ?? v1?.smtp} loading={loading} />
        <Server name="Address" value={account?.address || v1?.address} loading={loading} />
      </dl>
      <Button variant="outline" size="sm" className="self-start" onClick={() => void openAccountDialog(account ? { account: account.id } : {})}>
        Change password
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

const WRITING_AGENTS: Record<string, string> = { claude: 'Claude Code', copilot: 'Copilot' }

/** Which agent writes when asked in a reply: Renshi's own field of Mail's settings (`renshi.writingAgent`). */
function WritingHelp() {
  const agent = useSetting<string>('renshi.writingAgent')
  const name = agent ? (WRITING_AGENTS[agent] ?? agent) : "Renshi's default"
  return (
    <Field>
      <FieldTitle>Writing help</FieldTitle>
      <FieldDescription>
        Ask agent in a reply writes with {name}: one quiet turn, without tools, reading only the email you answer. Change it under Writing agent, with Mail's
        other settings.
      </FieldDescription>
    </Field>
  )
}
