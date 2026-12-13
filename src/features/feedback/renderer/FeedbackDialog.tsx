import { useEffect, useState, type KeyboardEvent } from 'react'
import { toast } from 'sonner'
import { ArrowLeftIcon, CameraIcon, EyeIcon, ScrollTextIcon, TriangleAlertIcon, VideoIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { looksLikeEmail } from '../../../shared/core/feedback'
import { hasLogs, type FeedbackDiagnostics } from '../shared'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Spinner } from '@renshi/design/components/spinner'
import { Textarea } from '@renshi/design/components/textarea'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { ignore, report } from '@/lib/report'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { ariaShortcut } from '@/lib/shortcuts'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { feedbackClient } from './client'
import { canSend, reportOf, setPhase, updateDraft, useFeedback, type FeedbackDraft } from './feedback-store'
import { closeFeedback, MAX_SHOTS, setLogs, startRecording, takeScreenshot } from './flow'
import { AddChatTile, ChatTile } from './ChatTile'
import { FeedbackPreview, type ChatOnScreen } from './FeedbackPreview'
import { LogsTile } from './LogsTile'
import { AccessSteps, ClipTile } from './RecordingTile'
import { ShotTiles } from './ShotTiles'
import { AddTile, SentText, TILE_GRID } from './Tiles'

/** The form and its Preview: one dialog for every entry point. */
export function FeedbackDialog({ chatId }: { chatId: ChatId | null }) {
  const phase = useFeedback((s) => s.phase)
  const draft = useFeedback((s) => s.draft)
  const settings = useSettings()
  // Each answer is kept with the opening (and chat) it was read for: a new opening shows none of the last one's.
  const [read, setRead] = useState<{ draft: number; diagnostics: FeedbackDiagnostics } | null>(null)
  const [turns, setTurns] = useState<{ key: string; total: number; recent: string[] } | null>(null)
  const [failure, setFailure] = useState<{ draft: number; text: string } | null>(null)
  const [sending, setSending] = useState(false)
  const draftId = draft?.id
  const turnsKey = `${draftId}:${chatId}`
  const diagnostics = read && read.draft === draftId ? read.diagnostics : null
  const turnsRead = turns?.key === turnsKey ? turns : null
  const error = failure && failure.draft === draftId ? failure.text : ''

  // Read once per opening: what the tiles and Preview show is what main sends.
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
    // The last 3 turns: the count, and the user's messages the choices quote.
    feedbackClient.chatTurns(chatId, 3).then((r) => live && setTurns({ key: `${draftId}:${chatId}`, total: r.total, recent: r.messages }), ignore)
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
  const chat = chatId && turnsRead && turnsRead.total > 0 ? { id: chatId, total: turnsRead.total, recent: turnsRead.recent } : null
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
      <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col sm:max-w-xl" onKeyDown={keyDown}>
        {phase === 'preview' ? (
          <>
            <DialogHeader className="flex-row items-center gap-2">
              <Button variant="ghost" size="icon-sm" aria-label="Back" onClick={() => setPhase('form')}>
                <ArrowLeftIcon />
              </Button>
              <DialogTitle>Preview</DialogTitle>
              <DialogDescription className="sr-only">Exactly what we’ll receive, nothing else.</DialogDescription>
            </DialogHeader>
            <div className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4">
              <FeedbackPreview draft={draft} name={name} diagnostics={diagnostics} chat={chat} />
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Send feedback</DialogTitle>
              <DialogDescription className="sr-only">Tell the Renshi team about a problem or an idea, and add what helps.</DialogDescription>
            </DialogHeader>
            <div className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4 py-1 pb-3">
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
            <Button variant="ghost" className="sm:mr-auto" onClick={() => setPhase('form')}>
              Back
            </Button>
          ) : (
            <Button variant="ghost" className="sm:mr-auto" onClick={() => setPhase('preview')}>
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

/**
 * The message (from "Report this…", the error it is about on top), then the tiles: what is in the report, then what can
 * be added. Then the email. What is always sent is in Preview.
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
  // App logs only when there is something to send.
  const logs = diagnostics && hasLogs(diagnostics) ? diagnostics : null
  const blocked = draft.recordProblem === 'permission' || draft.recordProblem === 'relaunch'
  const failed = !blocked && draft.recordProblem
  return (
    <FieldGroup className="gap-3">
      <Field>
        <FieldLabel htmlFor="feedback-message" className="sr-only">
          Your message
        </FieldLabel>
        {draft.error && <ReportedError error={draft.error} />}
        <Textarea
          id="feedback-message"
          autoFocus
          rows={4}
          maxLength={5000}
          className="resize-none"
          value={draft.message}
          placeholder={draft.error ? 'What were you doing when this happened?' : 'What happened, or what would make Renshi better?'}
          onChange={(e) => updateDraft((d) => ({ ...d, message: e.target.value }))}
        />
      </Field>
      <div role="group" aria-label="Attachments" className={TILE_GRID}>
        <ShotTiles shots={draft.shots} />
        {draft.clip && <ClipTile clip={draft.clip} />}
        {logs && draft.logs && <LogsTile diagnostics={logs} />}
        {chat && draft.chat !== null && <ChatTile chat={chat} share={draft.chat} />}
        {draft.shots.length < MAX_SHOTS && <AddTile icon={<CameraIcon />} label="Take screenshot" onClick={takeScreenshot} />}
        {!draft.clip && <AddTile icon={<VideoIcon />} label="Start recording" onClick={() => void startRecording()} />}
        {logs && !draft.logs && <AddTile icon={<ScrollTextIcon />} label="Add app logs" onClick={() => setLogs(true)} />}
        {chat && draft.chat === null && <AddChatTile chat={chat} />}
      </div>
      {blocked && !draft.clip && <AccessSteps allowed={draft.recordProblem === 'relaunch'} />}
      {failed && <p className="text-xs text-destructive">{failed}</p>}
      <Field data-invalid={emailBad || undefined}>
        <FieldLabel htmlFor="feedback-email" className="sr-only">
          Email
        </FieldLabel>
        <Input
          id="feedback-email"
          type="email"
          autoComplete="email"
          placeholder="Email, if you’d like a reply"
          value={email}
          aria-invalid={emailBad || undefined}
          onChange={(e) => updateDraft((d) => ({ ...d, email: e.target.value }))}
        />
        {emailBad && <FieldError>That doesn’t look like an email address.</FieldError>}
      </Field>
    </FieldGroup>
  )
}

/** The error a "Report this…" is about, on top of the message: always sent, so no ×; See all shows it whole. */
function ReportedError({ error }: { error: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs">
      <TriangleAlertIcon className="size-3.5 shrink-0 text-destructive" />
      <span className="min-w-0 flex-1 truncate">{error.split('\n')[0]}</span>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="link" size="xs" className="h-auto p-0">
            See all
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="max-h-80 w-md overflow-auto">
          <SentText text={error} />
        </PopoverContent>
      </Popover>
    </div>
  )
}
