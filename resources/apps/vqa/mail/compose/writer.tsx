import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { format } from 'date-fns'
import {
  ChevronDownIcon,
  CircleAlertIcon,
  EllipsisIcon,
  ForwardIcon,
  MinusIcon,
  PaperclipIcon,
  ReplyAllIcon,
  ReplyIcon,
  SendIcon,
  SquareArrowOutUpRightIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XIcon
} from 'lucide-react'
import { useQuery, write } from '@renshi/app'
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Kbd,
  RichTextEditor,
  RichTextToolbar,
  Separator,
  Spinner,
  toast,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type RichTextAsk,
  type RichTextEditorHandle,
  type RichTextPictures,
  type RichTextSignatures
} from '@renshi/ui'
import type { WriteRequest } from '@renshi/app-sdk'
import { ownReads, useReads, type pageReads } from '../agent/tools'
import { mail } from '../calls'
import { MailboxMark } from '../parts'
import { useMailboxes } from '../shell'
import { MAX_PICTURE_BYTES, PICTURE_TYPES, personLine, type AccountView, type Draft, type DraftKind, type Place } from '../types'
import { writeContext } from './ask'
import { changeFrom, defaultSignatureOf, fromChoices, signatureChoices } from './from'
import { AttachmentChips, AttachmentRows } from './attachments'
import { said, useWriter, type Writing } from './context'
import { firstName, mentionsAttachment, ROWS, type Row } from './people'
import { RecipientRow } from './recipients'

/** ⌘↵ on a Mac, Ctrl+Enter elsewhere: handled in the writer's own keydown (a page command takes no mod key). */
export const SEND_KEY = /Mac/.test(navigator.userAgent) ? { label: '⌘↵', aria: 'Meta+Enter' } : { label: 'Ctrl+Enter', aria: 'Control+Enter' }

const KIND_ICON = { reply: ReplyIcon, replyAll: ReplyAllIcon, forward: ForwardIcon, new: ReplyIcon } as const
const KIND_LABEL = { reply: 'Reply', replyAll: 'Reply all', forward: 'Forward' } as const

/** The button that sends it, by kind. */
const sendLabel = (kind: DraftKind) => (kind === 'new' ? 'Send' : kind === 'forward' ? 'Forward' : 'Send reply')

/** A window's title: its subject, else "New message". */
export const titleOf = (d: Draft) => d.subject.trim() || 'New message'

/**
 * A message being written: under the message it answers (`inline`, as Gmail), or in a window docked at the bottom
 * right (`narrow`: the pane's width). The rows (From with several mailboxes, To with the kind's menu, Cc, Bcc, Subject),
 * the text in Renshi's mail editor with the signature, the quoted message behind "…", the files, and the foot (Send,
 * attach, the formatting row, "Draft saved", discard).
 */
export function WritingBox({ item, shape = 'inline', narrow = false }: { item: Writing; shape?: 'inline' | 'window'; narrow?: boolean }) {
  const w = useWriter()
  const { draft } = item
  const id = draft.id
  const sending = item.status === 'sending'
  const inline = shape === 'inline'
  const [cc, setCc] = useState(draft.cc.length > 0)
  const [bcc, setBcc] = useState(draft.bcc.length > 0)
  const [focused, setFocused] = useState(false)
  const [rowFocus, setRowFocus] = useState<Record<Row, number>>({ to: 0, cc: 0, bcc: 0 })
  const editor = useRef<RichTextEditorHandle | null>(null)
  const [handle, setHandle] = useState<RichTextEditorHandle | null>(null)
  const accounts = useMailboxes()
  const signatures = useDraftSignatures(draft, accounts)
  const wantsEditor = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    w.setPicker(id, () => fileInput.current?.click())
    // Send waits for the pictures the editor is adding (`settled`), whichever editor shows now.
    w.setSettled(id, async () => editor.current?.settled())
    return () => {
      w.setPicker(id, undefined)
      w.setSettled(id, undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const focusRow = (row: Row) => setRowFocus((f) => ({ ...f, [row]: f[row] + 1 }))

  // Asked to take the focus: the row Send refused, else To while it is empty (a new message, a forward), else the text.
  useEffect(() => {
    if (!item.focus) return
    const refused = ROWS.find((r) => item.problems?.[r])
    if (refused) {
      if (refused === 'cc') setCc(true)
      if (refused === 'bcc') setBcc(true)
      return focusRow(refused)
    }
    if (!draft.to.length && (draft.kind === 'new' || draft.kind === 'forward')) return focusRow('to')
    if (editor.current) editor.current.focus()
    else wantsEditor.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.focus])

  const ccShown = cc || draft.cc.length > 0
  const bccShown = bcc || draft.bcc.length > 0
  const right = (
    <span className="flex h-5.5 flex-none items-center">
      {!ccShown && (
        <Button variant="quiet" size="xs" onClick={() => (setCc(true), focusRow('cc'))}>
          Cc
        </Button>
      )}
      {!bccShown && (
        <Button variant="quiet" size="xs" onClick={() => (setBcc(true), focusRow('bcc'))}>
          Bcc
        </Button>
      )}
      {inline && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="quiet" size="icon-xs" className="ml-1" aria-label="Pop out" onClick={() => w.popOut(id)}>
              <SquareArrowOutUpRightIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Pop out</TooltipContent>
        </Tooltip>
      )}
    </span>
  )

  const subjectRow = draft.kind === 'new' || draft.kind === 'forward'
  const quiet = sending || (item.back && !focused)
  const pending = item.uploads.some((u) => u.state === 'reading' || u.state === 'adding')
  const nothingAttached = mentionsAttachment(draft.html) && !draft.attachments.length && !item.uploads.length

  return (
    <form
      aria-label={inline ? (draft.kind === 'forward' ? 'Forward' : 'Reply') : titleOf(draft)}
      aria-busy={sending || undefined}
      className={cn(
        'flex flex-col bg-background',
        inline
          ? 'relative mt-1 rounded-xl border transition-shadow focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50'
          : 'pointer-events-auto max-h-full min-h-0 rounded-t-xl border border-b-0 bg-popover shadow-lg',
        !inline && (narrow ? 'h-full w-full' : 'w-150 min-w-0')
      )}
      onSubmit={(e) => e.preventDefault()}
      onFocus={() => {
        setFocused(true)
        w.activate(id)
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false)
      }}
      // Before the editor, whose ⌘↵ is a line break.
      onKeyDownCapture={(e) => {
        if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
        e.preventDefault()
        e.stopPropagation()
        // Words left in a recipients field become their chips first.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        w.send(id)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return
        // An open suggestion list or menu closes first.
        if ((e.target as Element).closest('[aria-expanded="true"]')) return
        e.preventDefault()
        w.close(id)
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={(e) => {
        // A picture dropped on the text is the editor's (`pictures`): only what it left becomes an attachment.
        if (e.defaultPrevented || !e.dataTransfer.files.length) return
        e.preventDefault()
        w.attach(id, [...e.dataTransfer.files])
      }}
    >
      {!inline && <WindowBar item={item} />}
      <div inert={sending} className={cn('flex flex-none flex-col', sending && 'opacity-60')}>
        {draft.kind === 'new' && (
          <FromRow
            draft={draft}
            onFrom={async (account) => {
              await changeFrom(draft.account, account, {
                setAccount: (to) => w.change(id, { account: to }),
                save: () => w.saveNow(id),
                setSignature: async () => {
                  const signature = defaultSignatureOf(accounts.find((a) => a.id === account)) ?? null
                  await editor.current?.setSignature(signature).catch((err: unknown) => void toast.error(said(err)))
                },
                failed: (words) => void toast.error(words)
              })
            }}
          />
        )}
        <RecipientRow
          name={draft.kind === 'new' ? 'To' : `To, ${KIND_LABEL[draft.kind].toLowerCase()}`}
          label={draft.kind === 'new' ? 'To' : <KindMenu item={item} />}
          people={draft.to}
          onChange={(to) => w.change(id, { to })}
          error={item.problems?.to}
          focus={rowFocus.to}
          right={right}
        />
        {ccShown && <RecipientRow name="Cc" label="Cc" people={draft.cc} onChange={(c) => w.change(id, { cc: c })} error={item.problems?.cc} focus={rowFocus.cc} />}
        {bccShown && <RecipientRow name="Bcc" label="Bcc" people={draft.bcc} onChange={(b) => w.change(id, { bcc: b })} error={item.problems?.bcc} focus={rowFocus.bcc} />}
        {subjectRow && (
          <div className="flex min-h-9 items-center gap-2 border-b px-3">
            {inline && <span className="flex-none text-xs text-muted-foreground">Subject</span>}
            <input
              aria-label="Subject"
              placeholder="Subject"
              value={draft.subject}
              onChange={(e) => w.change(id, { subject: e.target.value })}
              className="h-9 min-w-0 flex-1 truncate bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
        )}
      </div>
      <div
        inert={sending}
        className={cn('flex flex-col gap-3 p-3 text-sm', inline ? 'min-h-24' : 'min-h-38 flex-1 overflow-y-auto', quiet && 'opacity-60')}
      >
        <MailEditor
          draft={draft}
          signatures={signatures}
          placeholder={draft.kind === 'forward' ? 'Add a note' : ''}
          onChange={(html) => w.change(id, { html })}
          onReady={(ready) => {
            editor.current = ready
            setHandle(ready)
            if (wantsEditor.current) {
              wantsEditor.current = false
              ready.focus()
            }
          }}
        />
        {draft.about != null && <Quote draft={draft} onQuote={(quote) => w.change(id, { quote })} />}
        {inline && <AttachmentChips item={item} />}
      </div>
      {item.status === 'failed' && item.error && (
        <div className="flex-none px-3 pb-3">
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Not sent</AlertTitle>
            <AlertDescription>{item.error}</AlertDescription>
          </Alert>
        </div>
      )}
      {!inline && <AttachmentRows item={item} />}
      {nothingAttached && (
        <p className="flex flex-none items-center gap-1.5 px-3 pb-2 text-xs text-warning-text">
          <TriangleAlertIcon className="size-3.5 flex-none" />
          <span className="truncate">Nothing is attached</span>
        </p>
      )}
      <div className="flex flex-none items-center gap-2 border-t py-2 pr-2 pl-3">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button aria-keyshortcuts={SEND_KEY.aria} disabled={sending || pending} onClick={() => w.send(id)}>
              {sending ? <Spinner data-icon="inline-start" /> : <SendIcon data-icon="inline-start" />}
              {sending ? 'Sending…' : sendLabel(draft.kind)}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {pending ? 'Waiting for the files being added' : 'Send'} <Kbd>{SEND_KEY.label}</Kbd>
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Attach files" disabled={sending} onClick={() => fileInput.current?.click()}>
              <PaperclipIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Attach files</TooltipContent>
        </Tooltip>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            w.attach(id, [...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <Separator orientation="vertical" className="my-1.5" />
        <RichTextToolbar editor={handle} picture signature className="min-w-0 flex-1" />

        {item.edited && draft.savedAt != null && !sending && <span className="min-w-0 truncate text-xs text-muted-foreground">Saved {format(draft.savedAt, 'HH:mm')}</span>}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label="Discard draft" disabled={sending} onClick={() => w.discard(id)}>
              <Trash2Icon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Discard draft</TooltipContent>
        </Tooltip>
      </div>
    </form>
  )
}

/** What the writing help knows of a draft besides the user's words (`compose/ask.ts`): asked when the user asks. */
async function draftContext(draft: Draft, reads: typeof pageReads): Promise<WriteRequest['context']> {
  let answered: Parameters<typeof writeContext>[0]['answered']
  if (draft.about != null && draft.kind !== 'new') {
    try {
      const place: Place = { box: 'inbox', account: draft.account }
      const [body, conversation] = await Promise.all([reads.body(draft.about), draft.thread ? reads.conversation(draft.thread, place).catch(() => undefined) : undefined])
      const message = conversation?.messages.find((m) => m.id === draft.about)
      answered = { from: message?.from, at: message?.at, body }
    } catch {
      // Offline and not kept: the agent writes from the subject and the reply.
    }
  }
  return writeContext({ subject: draft.subject, answered, reply: draft.html }, (at) => format(at, 'd MMM yyyy, HH:mm'))
}

/**
 * The agent writes for this draft: `write` with the user's words and the draft's context, read with `reads` (the
 * page tools in a chat's reply review, server.ts in Mail).
 */
export async function writeForDraft(draft: Draft, request: WriteRequest, options: { signal: AbortSignal; onText?: (text: string) => void }, reads: typeof pageReads = ownReads) {
  const context = [...(request.context ?? []), ...((await draftContext(draft, reads)) ?? [])]
  return write({ ...request, context: context.length ? context : undefined }, options)
}

/**
 * A draft's signature in Mail's writer (`RichTextSignatures`, read once by the editor): the signatures of the mailbox it
 * is written from as it is when the menu opens, a block from the server (`signatureBlock`, its pictures copied into the
 * draft's files), and Edit signatures… opening that mailbox's page in Mail's settings. A chat's review has none.
 */
function useDraftSignatures(draft: Draft, accounts: AccountView[]): RichTextSignatures {
  const navigate = useNavigate()
  const latest = useRef({ draft, accounts, navigate })
  latest.current = { draft, accounts, navigate }
  return useMemo<RichTextSignatures>(() => {
    const mailbox = () => {
      const { draft: d, accounts: all } = latest.current
      return all.find((a) => a.id === d.account) ?? all.find((a) => a.default) ?? all[0]
    }
    return {
      choices: () => signatureChoices(mailbox()),
      block: (id) => mail.signatureBlock(latest.current.draft.id, id),
      edit: () => {
        const account = mailbox()?.id
        latest.current.navigate(account ? `/settings/m/${encodeURIComponent(account)}` : '/settings')
      }
    }
  }, [])
}

/**
 * A draft's text in Renshi's editor, as an email holds it (`mode="mail"`): Ask agent ✦ on a selection (Shorter,
 * Clearer, Friendlier, Fix, Translate, or the user's words) and ⌘J at the caret, written by the agent picked in Mail's
 * settings. Pictures pasted, dropped or picked are kept in the draft's files (`addPicture`) and written `cid:…`, shown
 * from there (`picture`); a remote picture never loads. `signatures`: the block at the text's end and its menu (Mail's
 * writer; a chat's review has none). `value` is read once: a new `key` starts it again.
 */
export function MailEditor({
  draft,
  signatures,
  placeholder,
  onChange,
  onReady,
  className
}: {
  draft: Draft
  signatures?: RichTextSignatures
  placeholder?: string
  onChange: (html: string) => void
  onReady?: (handle: RichTextEditorHandle) => void
  className?: string
}) {
  const latest = useRef(draft)
  latest.current = draft
  const reads = useRef(useReads())
  // Read once by the editor: it asks for the draft as it is when the user asks.
  const ask = useMemo<RichTextAsk>(() => ({ run: (request, options) => writeForDraft(latest.current, request, options, reads.current) }), [])
  const pictures = useMemo<RichTextPictures>(
    () => ({ add: (picture) => mail.addPicture(latest.current.id, picture), accept: PICTURE_TYPES, maxBytes: MAX_PICTURE_BYTES }),
    []
  )
  // Each address read once per editor: the editor may ask again as it draws.
  const shown = useRef(new Map<string, Promise<string>>())
  const imageSrc = useMemo(
    () => (src: string) => {
      if (!/^cid:/i.test(src.trim())) return ''
      const key = `${latest.current.id} ${src}`
      let found = shown.current.get(key)
      if (!found) {
        found = reads.current.picture(latest.current.id, src).catch(() => '')
        shown.current.set(key, found)
      }
      return found
    },
    []
  )
  return (
    <RichTextEditor
      value={draft.html}
      format="html"
      mode="mail"
      ask={ask}
      pictures={pictures}
      signatures={signatures}
      imageSrc={imageSrc}
      placeholder={placeholder}
      blockHandle={false}
      onChange={onChange}
      onReady={onReady}
      className={className}
    />
  )
}

/** A new message's From, when there are several mailboxes: a refused one is listed, not choosable. */
function FromRow({ draft, onFrom }: { draft: Draft; onFrom: (account: string) => Promise<void> }) {
  const navigate = useNavigate()
  const choices = fromChoices(useMailboxes())
  if (!choices.length) return null
  const current = choices.find((c) => c.id === draft.account) ?? choices[0]
  const pick = (account: string) => {
    if (account !== draft.account) void onFrom(account)
  }
  return (
    <div className="flex min-h-9 items-center gap-2 border-b px-3">
      <span className="w-9 flex-none text-xs text-muted-foreground">From</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="quiet" size="xs" className="-mx-1 min-w-0 gap-1.5 px-1" aria-label={`From ${current.label}, ${current.address}`}>
            <MailboxMark account={current} />
            <span className="truncate font-medium">{current.label}</span>
            {current.label !== current.address && <span className="truncate text-muted-foreground">{current.address}</span>}
            <ChevronDownIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-100">
          <DropdownMenuRadioGroup value={current.id} onValueChange={pick}>
            {choices.map((c) => (
              <DropdownMenuRadioItem key={c.id} value={c.id} disabled={c.disabled}>
                <MailboxMark account={c} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{c.label}</span>
                  {c.label !== c.address && <span className="truncate text-xs text-muted-foreground">{c.address}</span>}
                </span>
                {c.note && <span className="flex-none pl-2 text-xs text-destructive">{c.note}</span>}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => navigate('/settings')}>Mailboxes…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** A window's bar: its title, minimise, close keeping the draft. */
function WindowBar({ item }: { item: Writing }) {
  const w = useWriter()
  const id = item.draft.id
  return (
    <div className="flex h-10 flex-none items-center gap-0.5 rounded-t-xl border-b bg-muted pr-1.5 pl-3.5">
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{titleOf(item.draft)}</span>
      <IconButton label="Minimise" onClick={() => w.minimise(id, true)}>
        <MinusIcon />
      </IconButton>
      <IconButton label="Close, keeping the draft" keys="Esc" onClick={() => w.close(id)}>
        <XIcon />
      </IconButton>
    </div>
  )
}

export function IconButton({ label, keys, onClick, children }: { label: string; keys?: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label}
        {keys && <Kbd>{keys}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

/** The corner menu of a reply: reply, reply all or forward, the text staying (`ReplyKind`). */
function KindMenu({ item }: { item: Writing }) {
  const w = useWriter()
  const { draft } = item
  const [open, setOpen] = useState(false)
  const kinds = useQuery(() => (open && draft.about != null ? mail.draftKinds(draft.about) : Promise.resolve(undefined)), [open, draft.about])
  const Icon = KIND_ICON[draft.kind]
  const reply = kinds.data?.reply.to
  const all = kinds.data && kinds.data.replyAll.to.length + kinds.data.replyAll.cc.length
  const notes: Record<keyof typeof KIND_LABEL, string | undefined> = {
    reply: reply?.length === 1 ? `to ${firstName(reply[0])}` : reply?.length ? `${reply.length} people` : undefined,
    replyAll: all ? `${all} ${all === 1 ? 'person' : 'people'}` : undefined,
    forward: undefined
  }
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="quiet" size="xs" className="-mx-1 gap-px px-1" aria-label="Reply, reply all or forward">
          <Icon className="size-3.5" />
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup value={draft.kind} onValueChange={(kind) => w.switchKind(draft.id, kind as keyof typeof KIND_LABEL)}>
          {(Object.keys(KIND_LABEL) as (keyof typeof KIND_LABEL)[]).map((kind) => {
            const KindIcon = KIND_ICON[kind]
            return (
              <DropdownMenuRadioItem key={kind} value={kind}>
                <KindIcon />
                {KIND_LABEL[kind]}
                {notes[kind] && <span className="ml-auto truncate pl-2 text-xs text-muted-foreground">{notes[kind]}</span>}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** HTML's text with its lines, read by an inert document (nothing in it runs or loads). */
function plainOf(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, style, head').forEach((n) => n.remove())
  doc.querySelectorAll('br').forEach((n) => n.replaceWith('\n'))
  doc.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6, blockquote').forEach((n) => n.append('\n'))
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

/** "…": the answered or forwarded message, added under the text when it is sent (`draft.quote`). */
function Quote({ draft, onQuote }: { draft: Draft; onQuote: (quote: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const place: Place = { box: 'inbox', account: draft.account }
  const about = draft.about
  const body = useQuery(() => (open && about != null ? mail.body(about) : Promise.resolve(undefined)), [open, about])
  const conv = useQuery(() => (open && draft.thread ? mail.conversation(draft.thread, place) : Promise.resolve(undefined)), [open, draft.thread])
  const message = conv.data?.messages.find((m) => m.id === about)
  const label = open ? 'Hide quoted text' : 'Show quoted text'
  let head = ''
  if (message) {
    const when = format(message.at, 'd MMM yyyy, HH:mm')
    head =
      draft.kind === 'forward'
        ? `---------- Forwarded message ---------\nFrom: ${personLine(message.from)}\nDate: ${when}\nTo: ${message.to.map(personLine).join(', ')}`
        : `On ${when}, ${personLine(message.from)} wrote:`
  }
  const text = body.data ? (body.data.text?.trim() ? body.data.text.trim() : plainOf(body.data.html ?? '')) : ''
  return (
    <div className="flex flex-col items-start gap-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="outline" size="icon-xs" className="h-4.5 w-8" aria-expanded={open} aria-label={label} onClick={() => setOpen(!open)}>
            <EllipsisIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      {open && (
        <div className="flex w-full flex-col items-start gap-1.5">
          {body.loading && !body.data ? (
            <Spinner />
          ) : (
            <blockquote className={cn('max-h-64 w-full overflow-y-auto border-l-2 pl-3 whitespace-pre-wrap text-muted-foreground', !draft.quote && 'opacity-60')}>
              {head && `${head}\n\n`}
              {text || body.error}
            </blockquote>
          )}
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            {draft.quote ? 'Sent under your text.' : 'Not sent with it.'}
            <Button type="button" variant="link" size="inline-xs" onClick={() => onQuote(!draft.quote)}>
              {draft.quote ? 'Leave it out' : 'Include it'}
            </Button>
          </p>
        </div>
      )}
    </div>
  )
}
