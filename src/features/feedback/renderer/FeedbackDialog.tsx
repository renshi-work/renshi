import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ArrowLeftIcon, CameraIcon, EyeIcon, MinusIcon, PencilIcon, PlusIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { agentsText, errorsText, logLinesText, systemText, turnsLabel, type FeedbackDiagnostics } from '../shared'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldError, FieldGroup, FieldLabel, FieldTitle } from '@renshi/design/components/field'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@renshi/design/components/hover-card'
import { Input } from '@renshi/design/components/input'
import { Spinner } from '@renshi/design/components/spinner'
import { Textarea } from '@renshi/design/components/textarea'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { ignore, report } from '@/lib/report'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { ariaShortcut } from '@/lib/shortcuts'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { feedbackClient } from './client'
import { canSend, reportOf, setPhase, updateDraft, useFeedback, type FeedbackDraft, type FeedbackRows, type Shot } from './feedback-store'
import { closeFeedback, editShot, MAX_SHOTS, removeShot, takeAnother } from './flow'
import { ItemRow, SentText } from './ItemRow'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** The form and its Preview: one dialog for every entry point. */
export function FeedbackDialog({ chatId }: { chatId: ChatId | null }) {
  const phase = useFeedback((s) => s.phase)
  const draft = useFeedback((s) => s.draft)
  const settings = useSettings()
  // Each answer is kept with the opening (and chat) it was read for: a new opening shows none of the last one's.
  const [read, setRead] = useState<{ draft: number; diagnostics: FeedbackDiagnostics } | null>(null)
  const [turns, setTurns] = useState<{ key: string; total: number } | null>(null)
  const [failure, setFailure] = useState<{ draft: number; text: string } | null>(null)
  const [sending, setSending] = useState(false)
  const draftId = draft?.id
  const turnsKey = `${draftId}:${chatId}`
  const diagnostics = read && read.draft === draftId ? read.diagnostics : null
  const turnCount = turns?.key === turnsKey ? turns.total : 0
  const error = failure && failure.draft === draftId ? failure.text : ''

  // Read once per opening: what the eyes show is what main sends.
  useEffect(() => {
    if (!draftId) return
    let live = true
    feedbackClient.diagnostics().then((d) => live && setRead({ draft: draftId, diagnostics: d }), ignore)
    return () => {
      live = false
    }
  }, [draftId])
  useEffect(() => {
    if (!draftId || !chatId) return
    let live = true
    feedbackClient.chatTurns(chatId, 1).then((r) => live && setTurns({ key: `${draftId}:${chatId}`, total: r.total }), ignore)
    return () => {
      live = false
    }
  }, [draftId, chatId])

  if (!draft) return null
  const open = phase === 'form' || phase === 'preview'
  const email = draft.email ?? settings.feedbackEmail ?? ''
  const emailBad = !!email.trim() && !EMAIL.test(email.trim())
  // "This chat" only with a chat on screen that has a turn.
  const chat = chatId && turnCount > 0 ? { id: chatId, total: turnCount } : null
  const sendable = canSend(draft) && !emailBad && !sending

  const send = async () => {
    if (!sendable) return
    setSending(true)
    setFailure(null)
    try {
      const result = await feedbackClient.send(reportOf(draft, email, chat?.id ?? null))
      if (email.trim() !== (settings.feedbackEmail ?? '')) applySettings({ type: 'feedback.email', email: email.trim() }).catch(ignore)
      closeFeedback()
      if (result.queued)
        toast('Queued', { toasterId: RENSHI_TOASTER, description: 'Renshi couldn’t reach the server. It will send it by itself once it can.' })
      else
        toast.success('Thanks, sent', {
          toasterId: RENSHI_TOASTER,
          description: `We read every report. Reference ${result.ref}`,
          action: { label: 'Copy', onClick: () => report(navigator.clipboard.writeText(result.ref), 'Could not copy') }
        })
    } catch (err) {
      setFailure({ draft: draft.id, text: errorMessage(err) })
    } finally {
      setSending(false)
    }
  }

  const keyDown = (e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      void send()
    }
  }

  const sendButton = (
    <Button disabled={!sendable} aria-keyshortcuts={ariaShortcut('mod+enter')} onClick={() => void send()}>
      {sending && <Spinner data-icon="inline-start" />}
      Send
      {!sending && <ButtonShortcut keys="mod+enter" />}
    </Button>
  )

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !sending && closeFeedback()}>
      <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col sm:max-w-2xl" onKeyDown={keyDown}>
        {phase === 'preview' ? (
          <>
            <DialogHeader className="flex-row items-center gap-2">
              <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={() => setPhase('form')}>
                <ArrowLeftIcon />
              </Button>
              <DialogTitle>Preview</DialogTitle>
              <DialogDescription>Exactly what we’ll receive, nothing else.</DialogDescription>
            </DialogHeader>
            <div className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4">
              <Preview draft={draft} email={email} diagnostics={diagnostics} chat={chat} />
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Send feedback</DialogTitle>
              <DialogDescription className="sr-only">Tell the Renshi team about a bug or an idea, and choose what goes with it.</DialogDescription>
            </DialogHeader>
            <div className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4">
              <Form draft={draft} email={email} emailBad={emailBad} diagnostics={diagnostics} chat={chat} />
            </div>
          </>
        )}
        {error && (
          <Alert variant="destructive">
            <TriangleAlertIcon />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          {phase === 'preview' ? (
            <Button variant="outline" onClick={() => setPhase('form')}>
              Back
            </Button>
          ) : (
            <Button variant="outline" onClick={() => setPhase('preview')}>
              <EyeIcon data-icon="inline-start" />
              Preview
            </Button>
          )}
          {sendButton}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface ChatOnScreen {
  id: ChatId
  total: number
}

const setRow = (row: keyof FeedbackRows, on: boolean) => updateDraft((d) => ({ ...d, rows: { ...d.rows, [row]: on } }))

/** The message, "What we'll send" and the email. */
function Form({
  draft,
  email,
  emailBad,
  diagnostics,
  chat
}: {
  draft: FeedbackDraft
  email: string
  emailBad: boolean
  diagnostics: FeedbackDiagnostics | null
  chat: ChatOnScreen | null
}) {
  const { rows } = draft
  const reading = 'Reading…'
  return (
    <FieldGroup className="gap-4">
      <Field>
        <FieldLabel htmlFor="feedback-message">Your message</FieldLabel>
        <Textarea
          id="feedback-message"
          autoFocus
          rows={3}
          maxLength={5000}
          value={draft.message}
          placeholder={draft.error ? 'What were you doing when this happened? A sentence is enough.' : 'A bug, an idea, a question. A sentence is enough.'}
          onChange={(e) => updateDraft((d) => ({ ...d, message: e.target.value }))}
        />
      </Field>
      <Field>
        <div className="flex items-baseline gap-2">
          <FieldTitle>What we’ll send</FieldTitle>
          <span className="ml-auto text-xs text-muted-foreground">Untick anything you’d rather keep</span>
        </div>
        <div className="divide-y rounded-lg border">
          <ItemRow
            id="screenshot"
            label={draft.shots.length > 1 ? 'Screenshots' : 'Screenshot'}
            on={rows.screenshot}
            onChange={(on) => setRow('screenshot', on)}
            value={null}
            content={draft.shots.length ? () => <ShotPictures shots={draft.shots} /> : null}
          >
            <Shots shots={draft.shots} />
          </ItemRow>
          <ItemRow
            id="system"
            label="System and version"
            on={rows.system}
            onChange={(on) => setRow('system', on)}
            value={diagnostics ? `Renshi ${diagnostics.system.app}, ${diagnostics.system.os}` : reading}
            content={diagnostics && (() => <SentText text={systemText(diagnostics)} />)}
          />
          <ItemRow
            id="agents"
            label="Installed agents"
            on={rows.agents}
            onChange={(on) => setRow('agents', on)}
            value={diagnostics ? agentsText(diagnostics).replaceAll('\n', ', ') : reading}
            content={diagnostics && (() => <SentText text={agentsText(diagnostics)} />)}
          />
          <ItemRow
            id="errors"
            label="Recent errors"
            on={rows.errors}
            onChange={(on) => setRow('errors', on)}
            value={diagnostics ? errorsValue(diagnostics) : reading}
            content={diagnostics && (() => <SentText text={errorsText(diagnostics.errors)} />)}
          />
          <ItemRow
            id="log"
            label="App log"
            on={rows.log}
            onChange={(on) => setRow('log', on)}
            value={diagnostics ? `Last ${diagnostics.log.length} line${diagnostics.log.length === 1 ? '' : 's'}, folder names hidden` : reading}
            content={diagnostics && (() => <SentText text={logLinesText(diagnostics.log)} />)}
          />
          {draft.error && (
            <ItemRow
              id="error"
              label="The error you reported"
              on={rows.error}
              onChange={(on) => setRow('error', on)}
              value={draft.error.split('\n')[0]}
              content={() => <SentText text={draft.error ?? ''} />}
            />
          )}
          {chat && (
            <ItemRow
              id="chat"
              label="This chat"
              on={rows.chat}
              onChange={(on) => setRow('chat', on)}
              content={() => <ChatText chatId={chat.id} turns={draft.turns} />}
            >
              <ChatTurns turns={draft.turns} total={chat.total} />
            </ItemRow>
          )}
        </div>
      </Field>
      <Field data-invalid={emailBad || undefined}>
        <FieldLabel htmlFor="feedback-email">
          Email <span className="font-normal text-muted-foreground">(optional)</span>
        </FieldLabel>
        <Input
          id="feedback-email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          aria-invalid={emailBad || undefined}
          onChange={(e) => updateDraft((d) => ({ ...d, email: e.target.value }))}
        />
        {emailBad && <FieldError>That doesn’t look like an email address.</FieldError>}
      </Field>
    </FieldGroup>
  )
}

function errorsValue(d: FeedbackDiagnostics): string {
  const n = d.errors.length
  if (!n) return 'None lately'
  const last = new Date(d.errors[n - 1].at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return `${n} lately, the last at ${last}`
}

/** The screenshots' thumbnails (each large on hover), Edit and Remove; Take another. */
function Shots({ shots }: { shots: Shot[] }) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      {shots.map((shot, i) => (
        <div key={shot.id} className="flex flex-col items-center gap-1">
          <HoverCard openDelay={150} closeDelay={150}>
            <HoverCardTrigger asChild>
              <button
                type="button"
                className="overflow-hidden rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Edit screenshot ${i + 1}`}
                onClick={() => editShot(shot.id)}
              >
                <img src={shot.url} alt="" className="h-16 w-28 object-cover object-top" />
              </button>
            </HoverCardTrigger>
            <HoverCardContent side="top" className="w-xl">
              <img src={shot.url} alt={`Screenshot ${i + 1}`} className="w-full rounded-md border" />
            </HoverCardContent>
          </HoverCard>
          <div className="flex items-center gap-0.5">
            <Button variant="ghost" size="xs" onClick={() => editShot(shot.id)}>
              <PencilIcon data-icon="inline-start" />
              Edit
            </Button>
            <Button variant="ghost" size="icon-xs" aria-label={`Remove screenshot ${i + 1}`} onClick={() => removeShot(shot.id)}>
              <Trash2Icon />
            </Button>
          </div>
        </div>
      ))}
      {shots.length < MAX_SHOTS && (
        <Button variant="outline" className="h-16 w-28 flex-col gap-1 text-xs" onClick={takeAnother}>
          <CameraIcon />
          {shots.length ? 'Take another' : 'Take a screenshot'}
        </Button>
      )}
    </div>
  )
}

function ShotPictures({ shots }: { shots: Shot[] }) {
  return (
    <div className="flex flex-col gap-2">
      {shots.map((shot, i) => (
        <img key={shot.id} src={shot.url} alt={`Screenshot ${i + 1}`} className="w-full rounded-md border" />
      ))}
    </div>
  )
}

/** "This chat", ticked: [−] Last n of N turns [+] and All, and what it holds. */
function ChatTurns({ turns, total }: { turns: number | 'all'; total: number }) {
  const all = turns === 'all' || turns >= total
  const n = turns === 'all' ? total : Math.min(turns, total)
  const setTurns = (next: number | 'all') => updateDraft((d) => ({ ...d, turns: next }))
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <div className="flex items-center rounded-md border" role="group" aria-label="How many turns to send">
          <Button variant="ghost" size="icon-xs" aria-label="One turn fewer" disabled={n <= 1} onClick={() => setTurns(n - 1)}>
            <MinusIcon />
          </Button>
          <span className="min-w-32 px-1 text-center text-xs tabular-nums">{turnsLabel(turns, total)}</span>
          <Button variant="ghost" size="icon-xs" aria-label="One turn more" disabled={all} onClick={() => setTurns(n + 1 >= total ? 'all' : n + 1)}>
            <PlusIcon />
          </Button>
        </div>
        <Button variant={all ? 'secondary' : 'outline'} size="xs" aria-pressed={all} onClick={() => setTurns(all ? Math.max(1, total - 1) : 'all')}>
          All
        </Button>
      </div>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <TriangleAlertIcon className="size-3.5 text-warning" />
        Includes your messages and everything the agent did
      </div>
    </div>
  )
}

/** The chat's turns as sent, read from main. */
function ChatText({ chatId, turns }: { chatId: ChatId; turns: number | 'all' }) {
  const [text, setText] = useState<string | null>(null)
  const [failed, setFailed] = useState('')
  useEffect(() => {
    let live = true
    feedbackClient.chatTurns(chatId, turns).then(
      (r) => live && setText(r.text),
      (err: unknown) => live && setFailed(errorMessage(err))
    )
    return () => {
      live = false
    }
  }, [chatId, turns])
  if (failed) return <div className="text-xs text-destructive">{failed}</div>
  return text === null ? <Spinner /> : <SentText text={text} />
}

/** The whole report as received: the message, then each row that is on. */
function Preview({ draft, email, diagnostics, chat }: { draft: FeedbackDraft; email: string; diagnostics: FeedbackDiagnostics | null; chat: ChatOnScreen | null }) {
  const { rows } = draft
  const sections: Array<{ title: string; body: ReactNode }> = []
  if (rows.screenshot && draft.shots.length) sections.push({ title: draft.shots.length > 1 ? 'Screenshots' : 'Screenshot', body: <ShotPictures shots={draft.shots} /> })
  if (diagnostics) {
    if (rows.system) sections.push({ title: 'System and version', body: <SentText text={systemText(diagnostics)} /> })
    if (rows.agents) sections.push({ title: 'Installed agents', body: <SentText text={agentsText(diagnostics)} /> })
    if (rows.errors) sections.push({ title: 'Recent errors', body: <SentText text={errorsText(diagnostics.errors)} /> })
    if (rows.log) sections.push({ title: 'App log', body: <SentText text={logLinesText(diagnostics.log)} /> })
  }
  if (rows.error && draft.error) sections.push({ title: 'The error you reported', body: <SentText text={draft.error} /> })
  if (rows.chat && chat) sections.push({ title: `This chat: ${turnsLabel(draft.turns, chat.total).toLowerCase()}`, body: <ChatText chatId={chat.id} turns={draft.turns} /> })
  return (
    <dl className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <dt className="text-xs font-medium text-muted-foreground">Your message</dt>
        <dd className="whitespace-pre-wrap">
          {draft.message.trim() || <span className="text-muted-foreground">Nothing written yet</span>}
          {email.trim() && <div className="mt-1 text-xs text-muted-foreground">Reply to {email.trim()}</div>}
        </dd>
      </div>
      {sections.map((s) => (
        <div key={s.title} className="flex flex-col gap-1">
          <dt className="text-xs font-medium text-muted-foreground">{s.title}</dt>
          <dd className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-2">{s.body}</dd>
        </div>
      ))}
    </dl>
  )
}
