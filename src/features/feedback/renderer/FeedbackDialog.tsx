import { useEffect, useState, type KeyboardEvent } from 'react'
import { toast } from 'sonner'
import { ArrowLeftIcon, BugIcon, EyeIcon, FileXIcon, ImageOffIcon, LightbulbIcon, TriangleAlertIcon, VideoOffIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { looksLikeEmail } from '../../../shared/core/feedback'
import { hasLogs, type FeedbackDiagnostics, type FeedbackKind } from '../shared'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldError, FieldGroup, FieldLabel, FieldTitle } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Spinner } from '@renshi/design/components/spinner'
import { Textarea } from '@renshi/design/components/textarea'
import { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { ignore, report } from '@/lib/report'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { ariaShortcut } from '@/lib/shortcuts'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { feedbackClient } from './client'
import { canSend, reportOf, setPhase, updateDraft, useFeedback, type FeedbackDraft, type FeedbackRows } from './feedback-store'
import { closeFeedback } from './flow'
import { Absent, Eye, ItemRow, SentText } from './ItemRow'
import { ChatText, ChatTurns } from './ChatRow'
import { FeedbackPreview, type ChatOnScreen } from './FeedbackPreview'
import { Logs } from './LogsRow'
import { Recording } from './RecordingRow'
import { Shots } from './ShotsRow'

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
  const name = settings.userName?.trim() || undefined
  const emailBad = !!email.trim() && !looksLikeEmail(email.trim())
  // "Conversation" only with a chat on screen that has a turn.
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
              <FeedbackPreview draft={draft} email={email} name={name} diagnostics={diagnostics} chat={chat} />
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Send feedback</DialogTitle>
              <DialogDescription className="sr-only">Tell the Renshi team about a bug or an idea, and choose what goes with it.</DialogDescription>
            </DialogHeader>
            <div className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4 pb-3">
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

const setRow = (row: keyof FeedbackRows, on: boolean) => updateDraft((d) => ({ ...d, rows: { ...d.rows, [row]: on } }))

/**
 * Bug or idea, the error it is about, the message, "Include" (only what is optional: the screenshots, Logs, Conversation) and the
 * email. What is always sent is in Preview.
 */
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
  // The tiles only when there is something to show: without, the row says so in one line.
  const logs = diagnostics && hasLogs(diagnostics) ? diagnostics : null
  return (
    <FieldGroup className="gap-4">
      <KindChoice kind={draft.kind} />
      {draft.error && <ReportedError error={draft.error} />}
      <Field>
        <FieldLabel htmlFor="feedback-message">Your message</FieldLabel>
        <Textarea
          id="feedback-message"
          autoFocus
          rows={3}
          maxLength={5000}
          value={draft.message}
          placeholder={
            draft.error
              ? 'What were you doing when this happened? A sentence is enough.'
              : draft.kind === 'bug'
                ? 'What went wrong, and what did you expect? A sentence is enough.'
                : 'What would make Renshi better for you? A sentence is enough.'
          }
          onChange={(e) => updateDraft((d) => ({ ...d, message: e.target.value }))}
        />
      </Field>
      {/* Not a Field: its checkbox dims when anything in the Field is disabled (an eye, the − button). */}
      <div role="group" aria-labelledby="feedback-include" className="flex flex-col gap-2">
        <FieldTitle id="feedback-include">Include</FieldTitle>
        <div className="divide-y rounded-lg border">
          <ItemRow
            id="screenshot"
            label={draft.shots.length > 1 ? 'Screenshots' : 'Screenshot'}
            on={rows.screenshot}
            onChange={(on) => setRow('screenshot', on)}
            value={null}
            off={<Absent icon={<ImageOffIcon className="size-4" />}>No screenshot</Absent>}
          >
            <Shots shots={draft.shots} />
          </ItemRow>
          <ItemRow
            id="recording"
            label="Recording"
            on={rows.recording}
            onChange={(on) => setRow('recording', on)}
            value={null}
            off={<Absent icon={<VideoOffIcon className="size-4" />}>No recording</Absent>}
          >
            <Recording clip={draft.clip} problem={draft.recordProblem} />
          </ItemRow>
          <ItemRow
            id="activity"
            label="Logs"
            on={rows.activity}
            onChange={(on) => setRow('activity', on)}
            value={diagnostics ? 'Nothing logged, no errors' : reading}
            off={logs && <Absent icon={<FileXIcon className="size-4" />}>No logs</Absent>}
          >
            {logs && <Logs diagnostics={logs} />}
          </ItemRow>
          {chat && (
            <ItemRow
              id="chat"
              label="Conversation"
              on={rows.chat}
              onChange={(on) => setRow('chat', on)}
              content={() => <ChatText chatId={chat.id} turns={draft.turns} />}
            >
              <ChatTurns turns={draft.turns} total={chat.total} />
            </ItemRow>
          )}
        </div>
      </div>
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

/** The error a "Report this…" is about: always sent, so shown without a checkbox. */
function ReportedError({ error }: { error: string }) {
  const label = 'The error you’re reporting'
  return (
    <Field>
      <FieldTitle>{label}</FieldTitle>
      <div className="flex items-center gap-2.5 rounded-lg border px-3 py-2">
        <TriangleAlertIcon className="size-4 shrink-0 text-destructive" />
        <div className="min-w-0 flex-1 truncate font-mono text-xs">{error.split('\n')[0]}</div>
        <Eye label={label} content={() => <SentText text={error} />} />
      </div>
    </Field>
  )
}

/** Bug or idea: picked from the entry, changed here (Sentry's `kind` tag). */
function KindChoice({ kind }: { kind: FeedbackKind }) {
  return (
    <Field>
      <FieldTitle id="feedback-kind">This is</FieldTitle>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        aria-labelledby="feedback-kind"
        value={kind}
        onValueChange={(v) => (v === 'bug' || v === 'idea') && updateDraft((d) => ({ ...d, kind: v }))}
      >
        <ToggleGroupItem value="bug">
          <BugIcon data-icon="inline-start" />
          A bug
        </ToggleGroupItem>
        <ToggleGroupItem value="idea">
          <LightbulbIcon data-icon="inline-start" />
          An idea
        </ToggleGroupItem>
      </ToggleGroup>
    </Field>
  )
}
