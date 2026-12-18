import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { format } from 'date-fns'
import { chat, useChatWorking, useData, useToolCall } from '@renshi/app'
import { Alert, AlertDescription, Button, cn, Input, Separator, Spinner, toast, type RichTextEditorHandle } from '@renshi/ui'
import { ArchiveIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon, CircleAlertIcon, SendIcon, SparklesIcon } from 'lucide-react'
import { mail } from '../calls'
import { said } from '../compose/context'
import { SendingLine, useSendingText } from '../compose/held'
import { MailEditor, SEND_KEY } from '../compose/writer'
import { listTime, messageTime } from '../format'
import { BodyView } from '../reading'
import { htmlText } from '../text'
import { mailboxLabel, personName, type AccountView, type AgentSet, type AgentSetItem, type AgentSetItemState, type Draft, type Place, type ReviewStep } from '../types'
import { changeMessage, countsOf, nextOpen, positionText, REVIEW_SAVE_MS, reviewContext, reviewDone, savedSet, setIdOf, STATE_LABEL, summaryParts, tallyText } from './data'
import { wordCountChange, wordDiff } from './diff'
import { useAgentSet } from './list'
import { AgentPage, CallState, KeyHint, NotInChat, OpenInMailButton, RowMailbox, RowsLoading, useMailboxes, useModelContext, useOpenInMail } from './parts'
import { pageReads, pageTools, undoOf } from './tools'

/**
 * `/agent/review`, the page of `draft_replies` in the chat ("Reply review"): the batch one conversation at a time. The
 * email folded, the agent's draft in Mail's editor, Send ⌘↵ / Save draft / Skip / Archive through the page-only tools
 * (the click is the approval), Change… as the user's message to the chat, the agent's new version as a change to Keep or
 * Revert, then the summary. Drawn from the call's saved data, the set and the drafts as Mail keeps them now. A reply sent
 * is held for Undo: "Sending in 8 s · Undo" in its place, then Sent.
 */
export function AgentReviewPage() {
  const call = useToolCall()
  if (!call) return <NotInChat />
  const id = setIdOf(call.data)
  if (!id) return <CallState failed={call.status === 'failed'} label="Drafting the replies…" />
  return <Review id={id} saved={savedSet(call.data)} />
}

/** A state the page set before the server's answer, kept while the set still says what it said then. */
interface Override {
  state: AgentSetItemState
  was: AgentSetItemState
}

function Review({ id, saved }: { id: string; saved?: AgentSet }) {
  const { set: loaded, expired, loading, reload } = useAgentSet(id, saved)
  /** The set a button's tool answered: newer than the one loaded, until it is read again. */
  const [answered, setAnswered] = useState<AgentSet>()
  useEffect(() => setAnswered(undefined), [loaded])
  const set = answered ?? loaded
  const mailboxes = useMailboxes()
  const open = useOpenInMail()
  const [overrides, setOverrides] = useState<Record<string, Override>>({})
  const [undos, setUndos] = useState<Record<string, string>>({})
  const [index, setIndex] = useState<number>()
  const [summary, setSummary] = useState<boolean>()
  const [edited, setEdited] = useState<string[]>([])
  const [changing, setChanging] = useState<string>()

  const items = (set?.items ?? []).map((item) => {
    const o = overrides[item.thread]
    const shown = o && o.was === item.state ? { ...item, state: o.state } : item
    // Being sent: done as sent, its Undo in its place.
    return shown.state !== 'sent' && shown.sendAt != null ? { ...shown, state: 'sent' as const } : shown
  })
  // While one is being sent, the set is read again until it went (Sent) or came back (failed, undone in Mail).
  const sending = items.some((i) => i.sendAt != null)
  const reloadRef = useRef(reload)
  reloadRef.current = reload
  useEffect(() => {
    if (!sending) return
    const timer = setInterval(() => reloadRef.current(), 1500)
    return () => clearInterval(timer)
  }, [sending])
  const at = Math.min(index ?? Math.max(0, nextOpen(items)), Math.max(0, items.length - 1))
  const showSummary = summary ?? reviewDone(items)
  useModelContext(set && items.length ? reviewContext({ items, index: at, edited, changing }) : undefined)

  if (loading) return <RowsLoading />
  if (!set) return <CallState failed label="" />
  if (!items.length) return <p className="px-3 py-4 text-muted-foreground">No replies to review.</p>

  const counts = countsOf(items)
  /** A step done on an item: its state shown at once (or as the tool `answer`ed), the review going on to the next open one. */
  const done = (item: AgentSetItem, state: AgentSetItemState, undo?: string, answer?: AgentSet) => {
    const next = items.map((i) => (i.thread === item.thread ? { ...i, state } : i))
    if (answer) setAnswered(answer)
    else setOverrides((o) => ({ ...o, [item.thread]: { state, was: item.state } }))
    if (undo) setUndos((u) => ({ ...u, [item.thread]: undo }))
    const following = nextOpen(next, items.indexOf(item) + 1)
    if (following < 0) setSummary(true)
    else {
      setIndex(following)
      setSummary(false)
    }
  }

  // Undo of a reply being sent (the user's press): its draft back, the review on it again.
  const undoSend = async (item: AgentSetItem) => {
    try {
      const answer = await pageTools.undoSend(id, item.thread)
      setAnswered(answer)
      setOverrides(({ [item.thread]: _, ...rest }) => rest)
      setIndex(items.indexOf(item))
      setSummary(false)
    } catch (err) {
      toast.error(said(err))
      reload()
    }
  }

  if (showSummary) {
    return (
      <Summary
        id={id}
        items={items}
        mailboxes={mailboxes}
        undos={undos}
        onUndoSend={(item) => void undoSend(item)}
        onReview={(i) => {
          setIndex(i)
          setSummary(false)
        }}
        onUndone={(item) => {
          setUndos(({ [item.thread]: _, ...rest }) => rest)
          setOverrides((o) => ({ ...o, [item.thread]: { state: 'open', was: item.state } }))
        }}
        expired={expired}
      />
    )
  }

  const item = items[at]
  return (
    <AgentPage label="Reply review">
      <header className="flex min-h-10 items-center gap-2.5 border-b py-1.5 pr-2 pl-3">
        <span className="flex-none font-semibold whitespace-nowrap">{positionText(at, counts.total)}</span>
        {tallyText(counts) && <span className="hidden flex-none text-xs whitespace-nowrap text-muted-foreground @sm:inline">{tallyText(counts)}</span>}
        <span role="img" aria-label={`Progress: ${positionText(at, counts.total)}`} className="flex max-w-50 min-w-10 flex-1 gap-0.5">
          {items.map((i, k) => (
            <span
              key={i.thread}
              className={cn(
                'h-1 flex-1 rounded-full',
                k === at ? 'bg-primary' : i.state === 'sent' ? 'bg-foreground' : i.state === 'open' ? 'bg-border' : 'bg-muted-foreground'
              )}
            />
          ))}
        </span>
        <span className="flex-1" />
        <Button variant="ghost" size="icon-xs" aria-label="Previous" disabled={at === 0} onClick={() => setIndex(at - 1)}>
          <ChevronLeftIcon />
        </Button>
        <Button variant="ghost" size="icon-xs" aria-label="Next" disabled={at >= items.length - 1} onClick={() => setIndex(at + 1)}>
          <ChevronRightIcon />
        </Button>
        {!expired && <OpenInMailButton size="xs" onClick={() => open.set(id)} />}
      </header>
      {expired && <p className="border-b px-3 py-2 text-xs text-muted-foreground">This review is no longer kept in Mail: its drafts are in Drafts.</p>}
      <ReviewItem
        key={item.thread}
        setId={id}
        item={item}
        mailbox={mailboxes.get(item.account)}
        readOnly={expired}
        changing={changing}
        onChanging={setChanging}
        onEdited={(draft) => setEdited((e) => (e.includes(draft) ? e : [...e, draft]))}
        onDone={(state, undo, answer) => done(item, state, undo, answer)}
        onUndoSend={() => void undoSend(item)}
      />
    </AgentPage>
  )
}

/** What a button of the review is doing. */
type Busy = 'send' | ReviewStep | 'save' | undefined

function ReviewItem({
  setId,
  item,
  mailbox,
  readOnly,
  changing,
  onChanging,
  onEdited,
  onDone,
  onUndoSend
}: {
  setId: string
  item: AgentSetItem
  mailbox?: AccountView
  readOnly: boolean
  changing?: string
  onChanging: (draft: string | undefined) => void
  onEdited: (draft: string) => void
  onDone: (state: AgentSetItemState, undo?: string, answer?: AgentSet) => void
  onUndoSend: () => void
}) {
  const draftQuery = useData(() => (item.draft ? pageReads.draft(item.draft) : Promise.resolve(undefined)), [item.draft])
  const draft = draftQuery.data ?? undefined
  const [html, setHtml] = useState<string>()
  const [agentRevision, setAgentRevision] = useState<number>()
  /** The texts whose change the user kept or reverted: no longer shown as a change. */
  const [resolved, setResolved] = useState<string[]>([])
  const [busy, setBusy] = useState<Busy>()
  const [error, setError] = useState<string>()
  const [asking, setAsking] = useState(false)
  const [asked, setAsked] = useState<string>()
  const working = useChatWorking()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const dirty = useRef(false)
  const latest = useRef({ draft, html })
  latest.current = { draft, html }
  /** The editor shown: Send waits for the pictures it is adding (`settled`). */
  const editor = useRef<RichTextEditorHandle | null>(null)

  // The agent's new version (Change…, `update_draft`) starts the editor again from it.
  if (draft?.by === 'agent' && (draft.revision ?? 0) !== agentRevision) {
    setAgentRevision(draft.revision ?? 0)
    setHtml(undefined)
  }
  // …and ends the wait for it.
  const seenRevision = useRef<number>(undefined)
  useEffect(() => {
    if (!draft || draft.by !== 'agent') return
    const revision = draft.revision ?? 0
    if (seenRevision.current !== undefined && seenRevision.current !== revision && changing === draft.id) onChanging(undefined)
    seenRevision.current = revision
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.id, draft?.revision, draft?.by])

  // The agent ended its turn without a new version: the page stops waiting.
  const wasWorking = useRef(false)
  useEffect(() => {
    if (working) wasWorking.current = true
    else if (wasWorking.current) {
      wasWorking.current = false
      if (changing && changing === draft?.id) onChanging(undefined)
    }
  }, [working, changing, draft?.id, onChanging])

  /** The revision of the user's own last save here: each save adds one, and the editor shows that text. */
  const ownSave = useRef<{ id: string; revision: number }>(undefined)
  const save = async (options?: { server?: boolean }) => {
    clearTimeout(timer.current)
    const { draft: d, html: h } = latest.current
    if (!d || (!dirty.current && !options?.server)) return
    dirty.current = false
    let saved: Draft
    try {
      saved = await mail.saveDraft({ ...d, html: h ?? d.html, by: h != null && h !== d.html ? 'user' : d.by, previous: undefined }, options)
    } catch (err) {
      // Refused (in a chat, 5 s after the last key): still to save, at Send's press.
      dirty.current = true
      throw err
    }
    ownSave.current = { id: saved.id, revision: saved.revision ?? 1 }
  }
  // A last try as the page goes (in a chat, refused once 5 s passed since a key): the save after typing keeps it.
  useEffect(
    () => () => {
      if (dirty.current) void save()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  const run = async (what: Busy, work: () => Promise<void>) => {
    if (busy) return
    setBusy(what)
    setError(undefined)
    try {
      await work()
    } catch (err) {
      setError(said(err))
    } finally {
      setBusy(undefined)
    }
  }

  const proposed = !!draft && draft.by === 'agent' && draft.previous != null && draft.previous !== draft.html && !resolved.includes(draft.html)
  const sendAt = item.sendAt
  const sent = item.state === 'sent' && sendAt == null
  const canAct = !readOnly && !sent && sendAt == null && !!draft

  // Sent as the review shows it: a revision changed since (the agent's new version) is refused, and shown.
  const send = () =>
    void run('send', async () => {
      if (!draft) return
      // A picture still being added goes in first: once held, the draft takes none.
      await editor.current?.settled()
      await save()
      // What the review shows: the draft as loaded, or the user's own text saved since.
      const own = ownSave.current?.id === draft.id ? ownSave.current.revision : 0
      let answer: AgentSet
      try {
        answer = await pageTools.sendReviewed(setId, item.thread, draft.id, Math.max(draft.revision ?? 1, own))
      } catch (err) {
        draftQuery.reload()
        throw err
      }
      // Held for Undo: the set it answered says until when.
      onDone('sent', undefined, answer)
    })
  const step = (s: 'skip' | 'keep' | 'archive') =>
    void run(s, async () => {
      await save({ server: s === 'keep' })
      const result = await pageTools.reviewStep(setId, item.thread, s)
      onDone(s === 'keep' ? 'kept' : s === 'skip' ? 'skipped' : 'archived', undoOf(result))
    })
  const keep = () =>
    void run('save', async () => {
      if (!draft) return
      setResolved((r) => [...r, draft.html])
      await mail.saveDraft({ ...draft, previous: undefined })
    })
  const revert = () =>
    void run('revert', async () => {
      if (!draft?.previous) return
      setResolved((r) => [...r, draft.html, draft.previous!])
      await pageTools.reviewStep(setId, item.thread, 'revert')
    })
  const askChange = (words: string) => {
    if (!words.trim() || !draft) return
    void chat
      .send(changeMessage(item.subject, draft.id, words))
      .then(() => {
        setAsked(words.trim())
        setAsking(false)
        onChanging(draft.id)
      })
      .catch((err: unknown) => toast.error(said(err)))
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!canAct || e.defaultPrevented) return
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      e.stopPropagation()
      if (proposed) keep()
      else send()
      return
    }
    const target = e.target as HTMLElement
    if (e.metaKey || e.ctrlKey || e.altKey || target.closest('input, textarea, [contenteditable="true"]')) return
    if (e.key === 's' && !proposed) {
      e.preventDefault()
      step('skip')
    } else if (e.key === 'e' && !proposed) {
      e.preventDefault()
      step('archive')
    }
  }

  const waiting = changing === draft?.id && !!draft
  return (
    <div className="flex flex-col" onKeyDownCapture={onKeyDown}>
      <FoldedEmail item={item} about={draft?.about} />
      {(waiting || (asked && proposed)) && (
        <div className="flex min-h-9 items-center gap-2 border-b bg-muted/50 px-3 text-xs">
          <SparklesIcon className="size-3.5 flex-none text-agent-text" />
          <span className="min-w-0 flex-1 truncate">{asked}</span>
          {waiting && (
            <span className="flex flex-none items-center gap-1.5 text-muted-foreground">
              <Spinner className="size-3" />
              {working ? 'Asking the agent…' : 'Sent to the agent'}
            </span>
          )}
        </div>
      )}
      <div className="flex flex-col gap-2 px-3 pt-3 pb-2">
        <ReplyLine item={item} draft={draft} mailbox={mailbox} proposed={proposed} />
        {sendAt != null ? (
          <SendingLine sendAt={sendAt} onUndo={readOnly ? undefined : onUndoSend} />
        ) : sent ? (
          <SentReply item={item} />
        ) : !item.draft ? (
          <p className="text-muted-foreground">The agent wrote no reply to this one.</p>
        ) : draftQuery.loading && !draft ? (
          <Spinner />
        ) : !draft ? (
          <p className="text-muted-foreground">This draft is no longer in Drafts.</p>
        ) : proposed ? (
          <ChangeView before={draft.previous ?? ''} after={draft.html} />
        ) : (
          <div className={cn('min-h-24', (readOnly || busy) && 'pointer-events-none opacity-60')} inert={readOnly || !!busy}>
            <MailEditor
              key={`${draft.id}:${agentRevision ?? 0}`}
              draft={draft}
              onReady={(ready) => (editor.current = ready)}
              onChange={(next) => {
                // Read by a save before the next render (Send, once the pictures are in).
                latest.current = { ...latest.current, html: next }
                setHtml(next)
                dirty.current = true
                onEdited(draft.id)
                clearTimeout(timer.current)
                timer.current = setTimeout(() => void save().catch(() => undefined), REVIEW_SAVE_MS)
              }}
            />
          </div>
        )}
      </div>
      {(error ?? draft?.sendError) && (
        <div className="px-3 pb-2">
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error ?? `Not sent: ${draft?.sendError}`}</AlertDescription>
          </Alert>
        </div>
      )}
      {asking && canAct && <ChangeField onAsk={askChange} onClose={() => setAsking(false)} />}
      {canAct && (
        <footer className="flex flex-wrap items-center gap-1.5 border-t px-3 py-2">
          {proposed ? (
            <>
              <Button size="sm" disabled={!!busy} onClick={keep}>
                Keep
              </Button>
              <Button size="sm" variant="outline" disabled={!!busy} onClick={revert}>
                {busy === 'revert' && <Spinner data-icon="inline-start" />}
                Revert
              </Button>
              <Button size="sm" variant="ghost" disabled={!!busy || waiting} onClick={() => setAsking(true)}>
                Change…
              </Button>
              <span className="flex-1" />
              <span className="hidden items-center gap-3 text-xs text-muted-foreground @md:flex">
                {draft.previous && wordCountChange(htmlText(draft.previous), htmlText(draft.html))}
                <KeyHint keys={SEND_KEY.label}>keep</KeyHint>
              </span>
            </>
          ) : (
            <>
              <Button size="sm" disabled={!!busy || waiting} aria-keyshortcuts={SEND_KEY.aria} onClick={send}>
                {busy === 'send' ? <Spinner data-icon="inline-start" /> : <SendIcon data-icon="inline-start" />}
                {busy === 'send' ? 'Sending…' : 'Send'}
              </Button>
              <Button size="sm" variant="outline" disabled={!!busy || waiting} onClick={() => step('keep')}>
                Save draft
              </Button>
              <Button size="sm" variant="ghost" disabled={!!busy || waiting} aria-keyshortcuts="S" onClick={() => step('skip')}>
                Skip
              </Button>
              <Button size="sm" variant="ghost" disabled={!!busy || waiting} aria-keyshortcuts="E" onClick={() => step('archive')}>
                <ArchiveIcon data-icon="inline-start" />
                Archive
              </Button>
              <Separator orientation="vertical" className="mx-0.5 h-5" />
              <Button size="sm" variant="ghost" disabled={!!busy || waiting} onClick={() => setAsking(true)}>
                Change…
              </Button>
              <span className="flex-1" />
              <span className="hidden items-center gap-3 text-xs text-muted-foreground @xl:flex">
                <KeyHint keys={SEND_KEY.label}>send</KeyHint>
                <KeyHint keys="S">skip</KeyHint>
                <KeyHint keys="E">archive</KeyHint>
              </span>
            </>
          )}
        </footer>
      )}
    </div>
  )
}

/** "Your reply, from Harbourline · to Rui Tavares · The agent's draft · saved 14:07". */
function ReplyLine({ item, draft, mailbox, proposed }: { item: AgentSetItem; draft?: Draft; mailbox?: AccountView; proposed: boolean }) {
  const to = draft?.to.map(personName).join(', ')
  const status =
    item.state === 'sent'
      ? item.sendAt != null
        ? ''
        : 'Sent'
      : proposed
        ? 'The agent’s change'
        : draft?.by === 'user'
          ? `Your edit${draft.savedAt ? ` · saved ${format(draft.savedAt, 'HH:mm')}` : ''}`
          : draft
            ? `The agent’s draft${draft.saved ? ' · saved in Drafts' : ''}${draft.savedAt ? ` ${format(draft.savedAt, 'HH:mm')}` : ''}`
            : ''
  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
      <span className="font-medium text-foreground">Your reply</span>
      {mailbox && <span>from {mailboxLabel(mailbox)}</span>}
      {to && <span className="min-w-0 truncate">to {to}</span>}
      {status && <span className="ml-auto flex-none">{status}</span>}
    </p>
  )
}

/** The agent's change of the draft: what it removed struck, what it added marked. */
function ChangeView({ before, after }: { before: string; after: string }) {
  const parts = wordDiff(htmlText(before), htmlText(after))
  return (
    <div aria-label="The agent’s change" className="min-h-24 text-sm/relaxed whitespace-pre-wrap">
      {parts.map((p, i) =>
        p.kind === 'same' ? (
          <span key={i}>{p.text}</span>
        ) : p.kind === 'del' ? (
          <del key={i} className="rounded-sm bg-destructive/10 text-destructive line-through">
            {p.text}
          </del>
        ) : (
          <ins key={i} className="rounded-sm bg-success/15 no-underline">
            {p.text}
          </ins>
        )
      )}
    </div>
  )
}

/** Change…: what the user wants changed, sent to the chat as their message. */
function ChangeField({ onAsk, onClose }: { onAsk: (words: string) => void; onClose: () => void }) {
  const [words, setWords] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onAsk(words)
  }
  return (
    <form className="flex items-center gap-2 border-t px-3 py-2" onSubmit={submit}>
      <SparklesIcon className="size-4 flex-none text-agent-text" />
      <Input
        autoFocus
        aria-label="What should change"
        placeholder="What should change? Shorter, propose Friday…"
        value={words}
        onChange={(e) => setWords(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onClose()
          }
        }}
        className="h-8 min-w-0 flex-1"
      />
      <Button type="submit" size="sm" disabled={!words.trim()}>
        Ask the agent
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onClose}>
        Cancel
      </Button>
    </form>
  )
}

/** The email answered, folded to its head and first line; open, its body as Mail shows it (`reading.tsx`). */
function FoldedEmail({ item, about }: { item: AgentSetItem; about?: number }) {
  const [open, setOpen] = useState(false)
  const place: Place = { box: 'inbox', account: item.account }
  const conversation = useData(() => (open ? pageReads.conversation(item.thread, place) : Promise.resolve(undefined)), [open, item.thread])
  const messages = conversation.data?.messages ?? []
  const message = messages.find((m) => m.id === about) ?? [...messages].reverse().find((m) => !m.mine && !m.draft)
  const body = useData(() => (message ? pageReads.body(message.id) : Promise.resolve(undefined)), [message?.id])
  const Chevron = open ? ChevronUpIcon : ChevronDownIcon
  return (
    <div className="flex flex-col border-b">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full min-w-0 cursor-default flex-col gap-0.5 px-3 py-2 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
        onClick={() => setOpen(!open)}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex-none truncate font-semibold">{item.people || 'No one'}</span>
          <span className="min-w-0 flex-1 truncate">{item.subject.trim() || 'No subject'}</span>
          <span className="flex-none text-xs text-muted-foreground tabular-nums">{messageTime(item.at)}</span>
          <Chevron className="size-3.5 flex-none text-muted-foreground" />
        </span>
        {!open && <span className="line-clamp-2 text-xs text-muted-foreground">{item.snippet}</span>}
      </button>
      {open && (
        <div className="max-h-96 overflow-y-auto px-3 pb-3">
          {item.gone ? (
            <p className="text-muted-foreground">No longer in this mailbox.</p>
          ) : !message || !body.data ? (
            conversation.error || body.error ? (
              <p className="text-muted-foreground">{conversation.error ?? body.error}</p>
            ) : (
              <Spinner />
            )
          ) : (
            <BodyView id={message.id} body={body.data} sender={message.from.address} />
          )}
        </div>
      )}
    </div>
  )
}

/** A reply sent from the review: read-only, as it went (the newest message of the user's in the conversation). */
function SentReply({ item }: { item: AgentSetItem }) {
  const place: Place = { box: 'inbox', account: item.account }
  const conversation = useData(() => pageReads.conversation(item.thread, place), [item.thread])
  const mine = [...(conversation.data?.messages ?? [])].reverse().find((m) => m.mine && !m.draft)
  const body = useData(() => (mine ? pageReads.body(mine.id) : Promise.resolve(undefined)), [mine?.id])
  if (!mine || !body.data) return conversation.loading || body.loading ? <Spinner /> : <p className="text-muted-foreground">Sent.</p>
  return (
    <div className="opacity-80">
      <BodyView id={mine.id} body={body.data} sender={mine.from.address} />
    </div>
  )
}

/** Done: what the review came to, a line per conversation, each opening it in Mail; the skipped ones reviewable again. */
function Summary({
  id,
  items,
  mailboxes,
  undos,
  onReview,
  onUndone,
  onUndoSend,
  expired
}: {
  id: string
  items: AgentSetItem[]
  mailboxes: Map<string, AccountView>
  undos: Record<string, string>
  onReview: (index: number) => void
  onUndone: (item: AgentSetItem) => void
  onUndoSend: (item: AgentSetItem) => void
  expired: boolean
}) {
  const open = useOpenInMail()
  const parts = summaryParts(countsOf(items))
  const undo = async (item: AgentSetItem) => {
    const token = undos[item.thread]
    if (!token) return
    try {
      await mail.undo(token)
      await pageTools.reviewStep(id, item.thread, 'reopen')
      onUndone(item)
    } catch (err) {
      toast.error(said(err))
    }
  }
  return (
    <AgentPage label="Reply review, done">
      <header className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-2">
        {parts.length ? (
          parts.map((p, i) => (
            <span key={p.word} className="flex items-center gap-4">
              {i > 0 && <Separator orientation="vertical" className="h-4" />}
              <span className="flex items-baseline gap-1.5">
                <span className="text-base font-semibold tabular-nums">{p.count}</span>
                <span className="text-muted-foreground">{p.word}</span>
              </span>
            </span>
          ))
        ) : (
          <span className="text-muted-foreground">Nothing was answered.</span>
        )}
      </header>
      <div className="flex flex-col">
        {items.map((item, i) => (
          <div key={item.thread} className="flex min-h-10 items-center gap-2 border-b px-3 py-1.5 last:border-b-0">
            {item.sendAt != null ? (
              <SendingLabel sendAt={item.sendAt} />
            ) : (
              <span className={cn('w-27 flex-none truncate text-xs', item.state === 'sent' ? 'font-medium text-success-text' : 'text-muted-foreground')}>{STATE_LABEL[item.state]}</span>
            )}
            <RowMailbox mailboxes={mailboxes} account={item.account} />
            <span className="flex min-w-0 flex-1 flex-col @lg:flex-row @lg:items-center @lg:gap-3">
              <span className="truncate @lg:w-31 @lg:flex-none">{item.people || 'No one'}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground @lg:text-foreground">{item.subject.trim() || 'No subject'}</span>
            </span>
            <span className="hidden flex-none text-xs text-muted-foreground tabular-nums @md:inline">{listTime(item.at)}</span>
            <span className="flex min-w-11 flex-none justify-end">
              {item.sendAt != null ? (
                <Button size="xs" variant="ghost" onClick={() => onUndoSend(item)}>
                  Undo
                </Button>
              ) : undos[item.thread] ? (
                <Button size="xs" variant="ghost" onClick={() => void undo(item)}>
                  Undo
                </Button>
              ) : (item.state === 'skipped' || item.state === 'open') && !expired ? (
                <Button size="xs" variant="ghost" onClick={() => onReview(i)}>
                  Review
                </Button>
              ) : (
                <Button size="xs" variant="ghost" disabled={item.gone} onClick={() => open.conversation(item)}>
                  Open
                </Button>
              )}
            </span>
          </div>
        ))}
      </div>
      {!expired && (
        <footer className="flex min-h-11 items-center justify-end gap-2 border-t px-3 py-1.5">
          <OpenInMailButton onClick={() => open.set(id)} />
        </footer>
      )}
    </AgentPage>
  )
}

/** A summary row's state while its reply is being sent: "Sending in 8 s". */
function SendingLabel({ sendAt }: { sendAt: number }) {
  return <span className="w-27 flex-none truncate text-xs text-muted-foreground tabular-nums">{useSendingText(sendAt)}</span>
}
