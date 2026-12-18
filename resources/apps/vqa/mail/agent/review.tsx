import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { chat, useChatWorking, useData, useToolCall } from '@renshi/app'
import { Alert, AlertDescription, Button, cn, Input, Spinner, toast, type RichTextEditorHandle } from '@renshi/ui'
import {
  ArchiveIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CircleAlertIcon,
  FileTextIcon,
  SendIcon,
  SparklesIcon,
  Undo2Icon,
  type LucideIcon
} from 'lucide-react'
import { mail } from '../calls'
import { said } from '../compose/context'
import { SendingBar, SendingLine, useSendingText } from '../compose/held'
import { MailEditor, SEND_KEY } from '../compose/writer'
import { listTime, messageTime } from '../format'
import { Tip } from '../parts'
import { BodyView } from '../reading'
import { htmlText } from '../text'
import { personName, type AccountView, type AgentSet, type AgentSetItem, type AgentSetItemState, type Draft, type Place } from '../types'
import {
  changeMessage,
  countsOf,
  nextOpen,
  positionText,
  recipientsLine,
  repliesText,
  REVIEW_SAVE_MS,
  reviewContext,
  reviewDone,
  savedSet,
  savedText,
  setIdOf,
  STATE_LABEL,
  tallyText
} from './data'
import { wordCountChange, wordDiff } from './diff'
import { useAgentSet } from './list'
import { AgentPage, ButtonKeys, CallState, NotInChat, RowMailbox, RowsLoading, useMailboxes, useModelContext, useOpenInMail } from './parts'
import { pageReads, pageTools, undoOf } from './tools'

/**
 * `/agent/review`, the page of `draft_replies` in the chat ("Draft replies"): the batch one conversation at a time. The
 * email folded (who and what, said once), the draft in Mail's editor in a field, Send ⌘↵ / Skip (a batch's) / Archive
 * through the page-only tools (the click is the approval), Ask for changes as the user's message to the chat, the
 * agent's new version as a change to Keep or Revert, then the summary. With two replies or more a row on top says where
 * the review is, with the last step's Undo. Drawn from the call's saved data, the set and the drafts as Mail keeps them
 * now. A reply sent is held for Undo: the countdown in Send's row, then Sent. Open in Mail is Renshi's header's.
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

/** The last step the user took, whose Undo the batch's top row keeps while they go on. */
interface LastStep {
  thread: string
  kind: 'sent' | 'archived'
}

function Review({ id, saved }: { id: string; saved?: AgentSet }) {
  const { set: loaded, expired, loading, reload } = useAgentSet(id, saved)
  /** The set a button's tool answered: newer than the one loaded, until it is read again. */
  const [answered, setAnswered] = useState<AgentSet>()
  useEffect(() => setAnswered(undefined), [loaded])
  const set = answered ?? loaded
  const mailboxes = useMailboxes()
  const [overrides, setOverrides] = useState<Record<string, Override>>({})
  const [undos, setUndos] = useState<Record<string, string>>({})
  const [index, setIndex] = useState<number>()
  const [summary, setSummary] = useState<boolean>()
  const [edited, setEdited] = useState<string[]>([])
  const [changing, setChanging] = useState<string>()
  const [last, setLast] = useState<LastStep>()
  /** The replies seen held for Undo, and those the user undid here: one held that came back open was not sent. */
  const held = useRef(new Set<string>())
  const undone = useRef(new Set<string>())

  const items = (set?.items ?? []).map((item) => {
    const o = overrides[item.thread]
    const shown = o && o.was === item.state ? { ...item, state: o.state } : item
    // Being sent: done as sent, its Undo in its place.
    return shown.state !== 'sent' && shown.sendAt != null ? { ...shown, state: 'sent' as const } : shown
  })
  for (const item of items) if (item.sendAt != null) held.current.add(item.thread)
  const failed = new Set(items.filter((i) => held.current.has(i.thread) && i.sendAt == null && i.state === 'open' && !undone.current.has(i.thread)).map((i) => i.thread))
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
  const batch = items.length > 1
  // One reply keeps its card while it is open (not sent, sent back) or held, the countdown in Send's row, until it went.
  const showSummary = (summary ?? reviewDone(items)) && (batch || (items[0]?.state !== 'open' && items[0]?.sendAt == null))
  useModelContext(set && items.length ? reviewContext({ items, index: at, edited, changing }) : undefined)

  if (loading) return <RowsLoading />
  if (!set) return <CallState failed label="" />
  if (!items.length) return <p className="px-3 py-4 text-muted-foreground">No replies to review.</p>

  /** A step done on an item: its state shown at once (or as the tool `answer`ed), the review going on to the next open one. */
  const done = (item: AgentSetItem, state: AgentSetItemState, undo?: string, answer?: AgentSet) => {
    const next = items.map((i) => (i.thread === item.thread ? { ...i, state } : i))
    if (answer) setAnswered(answer)
    else setOverrides((o) => ({ ...o, [item.thread]: { state, was: item.state } }))
    if (undo) setUndos((u) => ({ ...u, [item.thread]: undo }))
    if (state === 'sent' || state === 'archived') setLast({ thread: item.thread, kind: state })
    undone.current.delete(item.thread)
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
      undone.current.add(item.thread)
      const answer = await pageTools.undoSend(id, item.thread)
      setAnswered(answer)
      setOverrides(({ [item.thread]: _, ...rest }) => rest)
      setIndex(items.indexOf(item))
      setSummary(false)
    } catch (err) {
      undone.current.delete(item.thread)
      toast.error(said(err))
      reload()
    }
  }

  // Undo of an archive (the user's press): the conversation back in the Inbox, open in the review again.
  const undoArchive = async (item: AgentSetItem) => {
    const token = undos[item.thread]
    if (!token) return
    try {
      await mail.undo(token)
      await pageTools.reviewStep(id, item.thread, 'reopen')
      setUndos(({ [item.thread]: _, ...rest }) => rest)
      setOverrides((o) => ({ ...o, [item.thread]: { state: 'open', was: item.state } }))
    } catch (err) {
      toast.error(said(err))
    }
  }

  const review = (i: number) => {
    setIndex(i)
    setSummary(false)
  }

  if (showSummary) {
    return (
      <Summary
        items={items}
        mailboxes={mailboxes}
        undos={undos}
        failed={failed}
        onUndoSend={(item) => void undoSend(item)}
        onUndoArchive={(item) => void undoArchive(item)}
        onReview={review}
        expired={expired}
      />
    )
  }

  const item = items[at]
  return (
    <AgentPage label="Reply review">
      {batch && (
        <BatchRow
          items={items}
          at={at}
          failed={failed}
          line={
            <LastLine
              items={items}
              current={item}
              last={last}
              failed={failed}
              undos={undos}
              readOnly={expired}
              onUndoSend={(i) => void undoSend(i)}
              onUndoArchive={(i) => void undoArchive(i)}
              onReview={(i) => review(items.indexOf(i))}
            />
          }
          onIndex={setIndex}
        />
      )}
      {expired && <p className="border-b px-3 py-2 text-xs text-muted-foreground">This review is no longer kept in Mail: its drafts are in Drafts.</p>}
      <ReviewItem
        key={item.thread}
        setId={id}
        item={item}
        mailboxes={mailboxes}
        batch={batch}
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

/** A batch's top row: "2 of 5", a mark per reply (the current one thicker), the last step's Undo, previous and next. */
function BatchRow({ items, at, failed, line, onIndex }: { items: AgentSetItem[]; at: number; failed: Set<string>; line: ReactNode; onIndex: (i: number) => void }) {
  const position = positionText(at, items.length)
  return (
    <header className="flex min-h-10 flex-wrap items-center gap-x-2.5 border-b py-1 pr-1.5 pl-3">
      <span className="flex-none font-semibold whitespace-nowrap">{position}</span>
      <span role="img" aria-label={`Reply ${position}`} className="flex w-21 flex-none items-center gap-0.5 @md:w-30">
        {items.map((i, k) => (
          <span
            key={i.thread}
            className={cn(
              'flex-1 rounded-full',
              k === at ? 'h-1.5' : 'h-1',
              failed.has(i.thread) ? 'bg-destructive' : k === at ? 'bg-foreground' : i.state === 'open' ? 'bg-border' : 'bg-muted-foreground/50'
            )}
          />
        ))}
      </span>
      <span className="order-last flex w-full min-w-0 empty:hidden @lg:order-none @lg:w-auto @lg:flex-initial">{line}</span>
      <span className="flex-1" />
      <Button variant="ghost" size="icon-xs" aria-label="Previous" disabled={at === 0} onClick={() => onIndex(at - 1)}>
        <ChevronLeftIcon />
      </Button>
      <Button variant="ghost" size="icon-xs" aria-label="Next" disabled={at >= items.length - 1} onClick={() => onIndex(at + 1)}>
        <ChevronRightIcon />
      </Button>
    </header>
  )
}

/**
 * The top row's word on another reply than the one shown: one that could not be sent (with Review), else the last
 * step while its Undo lasts ("Sending to Dana Whitlock in 12 s · Undo", "Archived “Invoice 2291” · Undo").
 */
function LastLine({
  items,
  current,
  last,
  failed,
  undos,
  readOnly,
  onUndoSend,
  onUndoArchive,
  onReview
}: {
  items: AgentSetItem[]
  current: AgentSetItem
  last?: LastStep
  failed: Set<string>
  undos: Record<string, string>
  readOnly: boolean
  onUndoSend: (item: AgentSetItem) => void
  onUndoArchive: (item: AgentSetItem) => void
  onReview: (item: AgentSetItem) => void
}) {
  const notSent = items.find((i) => failed.has(i.thread) && i !== current)
  if (notSent) {
    return (
      <span className="flex min-h-6 min-w-0 items-center gap-2 text-xs text-destructive">
        <CircleAlertIcon className="size-3.5 flex-none" />
        <span className="min-w-0 truncate">Not sent: {notSent.subject.trim() || 'No subject'}</span>
        <span aria-hidden>·</span>
        <Button variant="link" size="inline-xs" onClick={() => onReview(notSent)}>
          Review
        </Button>
      </span>
    )
  }
  const step = last && items.find((i) => i.thread === last.thread)
  if (!step || step === current) return null
  if (last.kind === 'sent' && step.sendAt != null) {
    return <SendingLine className="min-h-6 text-xs" sendAt={step.sendAt} to={step.people} onUndo={readOnly ? undefined : () => onUndoSend(step)} />
  }
  if (last.kind === 'archived' && step.state === 'archived' && undos[step.thread]) {
    return (
      <span className="flex min-h-6 min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <ArchiveIcon className="size-3.5 flex-none" />
        <span className="min-w-0 truncate">Archived “{step.subject.trim() || 'No subject'}”</span>
        <span aria-hidden>·</span>
        <Button variant="link" size="inline-xs" onClick={() => onUndoArchive(step)}>
          Undo
        </Button>
      </span>
    )
  }
  return null
}

/** What a button of the review is doing. */
type Busy = 'send' | 'skip' | 'archive' | 'revert' | 'save' | undefined

function ReviewItem({
  setId,
  item,
  mailboxes,
  batch,
  readOnly,
  changing,
  onChanging,
  onEdited,
  onDone,
  onUndoSend
}: {
  setId: string
  item: AgentSetItem
  mailboxes: Map<string, AccountView>
  /** Two replies or more: Skip (and S) goes on to the next. */
  batch: boolean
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
  /** When the user's own text was last saved here (the draft loaded says the agent's). */
  const [ownSavedAt, setOwnSavedAt] = useState<number>()
  const working = useChatWorking()
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const dirty = useRef(false)
  const latest = useRef({ draft, html })
  latest.current = { draft, html }
  /** The editor shown: Send waits for the pictures it is adding (`settled`). */
  const editor = useRef<RichTextEditorHandle | null>(null)

  // The agent's new version (Ask for changes, `update_draft`) starts the editor again from it.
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
    setOwnSavedAt(saved.savedAt ?? Date.now())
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
  // Skip leaves the draft in Drafts, as written (saved there first); `keep` is no longer the page's.
  const step = (s: 'skip' | 'archive') =>
    void run(s, async () => {
      await save({ server: s === 'skip' })
      const result = await pageTools.reviewStep(setId, item.thread, s)
      onDone(s === 'skip' ? 'skipped' : 'archived', undoOf(result))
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
    if (e.key === 's' && !proposed && batch) {
      e.preventDefault()
      step('skip')
    } else if (e.key === 'e' && !proposed) {
      e.preventDefault()
      step('archive')
    }
  }

  const waiting = changing === draft?.id && !!draft
  const editedHere = !!draft && (draft.by === 'user' || ownSavedAt != null || (html != null && html !== draft.html))
  const status = draft ? savedText(ownSavedAt ?? (draft.saved || draft.by === 'user' ? draft.savedAt : undefined), editedHere) : ''
  const recipients = draft ? recipientsLine(draft) : ''
  const to = draft?.to.map(personName).join(', ') || item.people
  const off = !!busy || waiting
  return (
    <div className="flex flex-col" onKeyDownCapture={onKeyDown}>
      <FoldedEmail item={item} mailboxes={mailboxes} about={draft?.about} />
      <div className="flex flex-col gap-2 p-3">
        {recipients && !sent && <p className="truncate text-xs text-muted-foreground">{recipients}</p>}
        {(waiting || (asked && proposed)) && (
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <SparklesIcon className="size-3.5 flex-none text-agent-text" />
            <span className="min-w-0 truncate text-foreground">{asked}</span>
          </p>
        )}
        {sent ? (
          <SentReply item={item} />
        ) : !item.draft ? (
          <p className="text-muted-foreground">The agent wrote no reply to this one.</p>
        ) : draftQuery.loading && !draft ? (
          <Spinner />
        ) : !draft ? (
          <p className="text-muted-foreground">This draft is no longer in Drafts.</p>
        ) : proposed ? (
          <div className="rounded-lg border border-input px-3 py-2.5">
            <ChangeView before={draft.previous ?? ''} after={draft.html} />
          </div>
        ) : (
          <div
            className={cn(
              'min-h-24 rounded-lg border px-3 py-2.5 transition-colors',
              sendAt != null ? 'border-transparent px-0 py-0 opacity-80' : 'border-input focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
              (readOnly || off) && sendAt == null && 'pointer-events-none opacity-60'
            )}
            inert={readOnly || off || sendAt != null}
          >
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
      {(error ?? draft?.sendError) && sendAt == null && (
        <div className="px-3 pb-3">
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{error ?? `Not sent: ${draft?.sendError}`}</AlertDescription>
          </Alert>
        </div>
      )}
      {sendAt != null ? (
        <SendingBar sendAt={sendAt} to={to} onUndo={readOnly ? undefined : onUndoSend} />
      ) : asking && canAct ? (
        <ChangeField onAsk={askChange} onClose={() => setAsking(false)} />
      ) : waiting && canAct ? (
        <Foot status={status}>
          <span className="flex items-center gap-2 text-muted-foreground">
            <Spinner className="size-3.5" />
            {working ? 'Asking the agent…' : 'Sent to the agent'}
          </span>
        </Foot>
      ) : canAct && proposed ? (
        <Foot status={draft.previous ? wordCountChange(htmlText(draft.previous), htmlText(draft.html)) : ''}>
          <Button size="sm" disabled={off} aria-keyshortcuts={SEND_KEY.aria} onClick={keep}>
            <CheckIcon data-icon="inline-start" />
            Keep
            <ButtonKeys keys={SEND_KEY.label} />
          </Button>
          <Button size="sm" variant="outline" disabled={off} onClick={revert}>
            {busy === 'revert' && <Spinner data-icon="inline-start" />}
            Revert
          </Button>
          <AskButton disabled={off} onClick={() => setAsking(true)}>
            Ask again
          </AskButton>
        </Foot>
      ) : canAct ? (
        <Foot status={status}>
          <Button size="sm" disabled={off} aria-keyshortcuts={SEND_KEY.aria} onClick={send}>
            {busy === 'send' ? <Spinner data-icon="inline-start" /> : <SendIcon data-icon="inline-start" />}
            {busy === 'send' ? 'Sending…' : draft.sendError ? 'Send again' : 'Send'}
            {busy !== 'send' && <ButtonKeys keys={SEND_KEY.label} />}
          </Button>
          {batch && (
            <Tip label="Skip: the draft stays in Drafts" keys="S">
              <Button size="sm" variant="ghost" disabled={off} aria-keyshortcuts="S" onClick={() => step('skip')}>
                {busy === 'skip' && <Spinner data-icon="inline-start" />}
                Skip
              </Button>
            </Tip>
          )}
          <Tip label="Archive without answering" keys="E">
            <Button size="sm" variant="ghost" disabled={off} aria-label="Archive" aria-keyshortcuts="E" onClick={() => step('archive')}>
              {busy === 'archive' ? <Spinner data-icon="inline-start" /> : <ArchiveIcon data-icon="inline-start" />}
              <span className="hidden @md:inline">Archive</span>
            </Button>
          </Tip>
          <AskButton disabled={off} onClick={() => setAsking(true)}>
            Ask for changes
          </AskButton>
        </Foot>
      ) : (
        // No draft left to send: Archive alone.
        !readOnly &&
        !sent &&
        !draft &&
        !draftQuery.loading && (
          <Foot status="">
            <Button size="sm" variant="ghost" disabled={!!busy} aria-keyshortcuts="E" onClick={() => step('archive')}>
              <ArchiveIcon data-icon="inline-start" />
              Archive
            </Button>
          </Foot>
        )
      )}
    </div>
  )
}

/** The buttons' row: the buttons, then where the draft stands. */
function Foot({ status, children }: { status: string; children: ReactNode }) {
  return (
    <footer className="flex min-h-11 flex-wrap items-center gap-1.5 border-t px-3 py-2">
      {children}
      {status && <span className="ml-auto pl-1.5 text-xs whitespace-nowrap text-muted-foreground">{status}</span>}
    </footer>
  )
}

/** Ask for changes (Ask again): the buttons' row becomes the field. */
function AskButton({ disabled, onClick, children }: { disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button size="sm" variant="ghost" disabled={disabled} onClick={onClick}>
      <SparklesIcon data-icon="inline-start" className="text-agent-text" />
      {children}
    </Button>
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

/** Ask for changes: what the user wants changed, sent to the chat as their message. In the buttons' place; Esc brings them back. */
function ChangeField({ onAsk, onClose }: { onAsk: (words: string) => void; onClose: () => void }) {
  const [words, setWords] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    onAsk(words)
  }
  return (
    <form className="flex min-h-11 flex-wrap items-center gap-1.5 border-t px-3 py-2" onSubmit={submit}>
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
        className="h-7 min-w-40 flex-1 basis-56"
      />
      <Button type="submit" size="sm" disabled={!words.trim()}>
        Ask the agent
        <ButtonKeys keys="↵" />
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onClose}>
        Cancel
      </Button>
    </form>
  )
}

/**
 * The email answered, folded to its head and first line on a quiet ground: the only place who wrote and what are said
 * (its mailbox's mark with several). Open, its body as Mail shows it (`reading.tsx`).
 */
function FoldedEmail({ item, mailboxes, about }: { item: AgentSetItem; mailboxes: Map<string, AccountView>; about?: number }) {
  const [open, setOpen] = useState(false)
  const place: Place = { box: 'inbox', account: item.account }
  const conversation = useData(() => (open ? pageReads.conversation(item.thread, place) : Promise.resolve(undefined)), [open, item.thread])
  const messages = conversation.data?.messages ?? []
  const message = messages.find((m) => m.id === about) ?? [...messages].reverse().find((m) => !m.mine && !m.draft)
  const body = useData(() => (message ? pageReads.body(message.id) : Promise.resolve(undefined)), [message?.id])
  const Chevron = open ? ChevronUpIcon : ChevronDownIcon
  const marked = mailboxes.has(item.account)
  return (
    <div className="flex flex-col border-b bg-muted/40">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full min-w-0 cursor-default flex-col gap-0.5 px-3 py-2 text-left hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset"
        onClick={() => setOpen(!open)}
      >
        <span className="flex min-w-0 items-center gap-2">
          <RowMailbox mailboxes={mailboxes} account={item.account} />
          <span className="max-w-1/2 flex-none truncate font-semibold">{item.people || 'No one'}</span>
          <span className="min-w-0 flex-1 truncate">{item.subject.trim() || 'No subject'}</span>
          <span className="flex-none text-xs text-muted-foreground tabular-nums">{messageTime(item.at)}</span>
          <Chevron className="size-3.5 flex-none text-muted-foreground" />
        </span>
        {!open && <span className={cn('truncate text-xs text-muted-foreground', marked && 'pl-6')}>{item.snippet}</span>}
      </button>
      {open && (
        <div className={cn('max-h-96 overflow-y-auto px-3 pb-3', marked && 'pl-9')}>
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

/** How a summary's line says what became of a reply. */
const STATE_ICON: Record<AgentSetItemState, LucideIcon> = {
  open: CircleAlertIcon,
  sent: CheckIcon,
  kept: FileTextIcon,
  skipped: FileTextIcon,
  archived: ArchiveIcon
}

/**
 * Done: one reply is one line; a batch says what became of them in words ("5 replies · 2 sent · 1 in Drafts"), then a
 * line each with the one thing left to do with it: Undo while a send is held or an archive undoable, Review for one in
 * Drafts or not sent, else Open in Mail. Past its 30 days, the lines without buttons.
 */
function Summary({
  items,
  mailboxes,
  undos,
  failed,
  onReview,
  onUndoSend,
  onUndoArchive,
  expired
}: {
  items: AgentSetItem[]
  mailboxes: Map<string, AccountView>
  undos: Record<string, string>
  failed: Set<string>
  onReview: (index: number) => void
  onUndoSend: (item: AgentSetItem) => void
  onUndoArchive: (item: AgentSetItem) => void
  expired: boolean
}) {
  const open = useOpenInMail()
  const tally = tallyText(countsOf(items))
  return (
    <AgentPage label="Reply review, done">
      {expired && <p className="border-b px-3 py-2 text-xs text-muted-foreground">This review is no longer kept in Mail: its drafts are in Drafts.</p>}
      {items.length > 1 && (
        <header className="flex min-h-10 min-w-0 items-baseline gap-2 border-b px-3 py-2.5">
          <span className="flex-none font-semibold">{repliesText(items.length)}</span>
          <span className="min-w-0 truncate text-xs text-muted-foreground">{tally || 'Nothing was answered.'}</span>
        </header>
      )}
      <div className="flex flex-col">
        {items.map((item, i) => {
          const notSent = failed.has(item.thread)
          const Icon = notSent ? CircleAlertIcon : item.sendAt != null ? SendIcon : STATE_ICON[item.state]
          return (
            <div key={item.thread} className="flex min-h-10 items-center gap-2.5 border-b py-1.5 pr-2 pl-3 last:border-b-0">
              <span
                className={cn(
                  'flex w-26 flex-none items-center gap-1.5 text-xs font-medium tabular-nums',
                  notSent ? 'text-destructive' : item.sendAt != null || item.state === 'archived' || item.state === 'open' ? 'text-muted-foreground' : item.state === 'sent' ? 'text-success-text' : 'text-foreground'
                )}
              >
                <Icon className="size-3 flex-none" />
                <span className="truncate">{item.sendAt != null ? <SendingLabel sendAt={item.sendAt} /> : notSent ? 'Not sent' : STATE_LABEL[item.state]}</span>
              </span>
              <RowMailbox mailboxes={mailboxes} account={item.account} />
              <span className="flex min-w-0 flex-1 flex-col @lg:flex-row @lg:items-center @lg:gap-3">
                <span className="truncate font-medium @lg:w-33 @lg:flex-none">{item.people || 'No one'}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{item.subject.trim() || 'No subject'}</span>
              </span>
              <span className="hidden flex-none text-xs text-muted-foreground tabular-nums @md:inline">{listTime(item.at)}</span>
              {!expired && (
                <span className="flex min-w-17 flex-none justify-end">
                  {item.sendAt != null ? (
                    <Button size="xs" variant="outline" onClick={() => onUndoSend(item)}>
                      <Undo2Icon data-icon="inline-start" />
                      Undo
                    </Button>
                  ) : undos[item.thread] && item.state === 'archived' ? (
                    <Button size="xs" variant="outline" onClick={() => onUndoArchive(item)}>
                      <Undo2Icon data-icon="inline-start" />
                      Undo
                    </Button>
                  ) : item.state !== 'sent' && item.state !== 'archived' ? (
                    <Button size="xs" variant="outline" onClick={() => onReview(i)}>
                      Review
                    </Button>
                  ) : (
                    <Button size="xs" variant="quiet" disabled={item.gone} onClick={() => open.conversation(item)}>
                      Open
                    </Button>
                  )}
                </span>
              )}
            </div>
          )
        })}
      </div>
    </AgentPage>
  )
}

/** A summary line's state while its reply is being sent: "Sending in 8 s". */
function SendingLabel({ sendAt }: { sendAt: number }) {
  return <>{useSendingText(sendAt)}</>
}
