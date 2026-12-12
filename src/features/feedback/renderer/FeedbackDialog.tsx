import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ArrowLeftIcon, CameraIcon, CheckIcon, CircleCheckIcon, CopyIcon, EyeIcon, FileXIcon, ImageOffIcon, MinusIcon, PencilIcon, PlayIcon, PlusIcon, RefreshCwIcon, ScrollTextIcon, Trash2Icon, TriangleAlertIcon, VideoIcon, VideoOffIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { alwaysSentText, chatTraceNote, errorsText, hasLogs, logLinesText, turnsLabel, type FeedbackDiagnostics } from '../shared'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldError, FieldGroup, FieldLabel, FieldTitle } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { Spinner } from '@renshi/design/components/spinner'
import { Textarea } from '@renshi/design/components/textarea'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { ignore, report } from '@/lib/report'
import { ButtonShortcut } from '@/components/ButtonShortcut'
import { ariaShortcut } from '@/lib/shortcuts'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { feedbackClient } from './client'
import { canSend, reportOf, setPhase, updateDraft, useFeedback, type FeedbackDraft, type FeedbackRows, type Shot } from './feedback-store'
import { closeFeedback, editShot, keepDraft, MAX_SHOTS, recheckRecordingAccess, removeClip, removeShot, restartForRecording, startRecording, takeAnother } from './flow'
import { clipTime, type Clip } from './recording'
import { Eye, ItemRow, SentText } from './ItemRow'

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
  const name = settings.userName?.trim() || undefined
  const emailBad = !!email.trim() && !EMAIL.test(email.trim())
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
              <Preview draft={draft} email={email} name={name} diagnostics={diagnostics} chat={chat} />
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

interface ChatOnScreen {
  id: ChatId
  total: number
}

const setRow = (row: keyof FeedbackRows, on: boolean) => updateDraft((d) => ({ ...d, rows: { ...d.rows, [row]: on } }))

/**
 * The error it is about, the message, "Include" (only what is optional: the screenshots, Logs, Conversation) and the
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
      {draft.error && <ReportedError error={draft.error} />}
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

interface LogPart {
  key: 'log' | 'errors'
  label: string
  count: string
  icon: ReactNode
  /** What is sent, and copied. */
  text: string
  /** The numbered entries of the viewer: a log line or an error (a long one wraps under its number). */
  entries: string[]
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** What "Logs" sends, each part only when it holds something (main sends the same): the app log, then the errors. */
function logParts({ log, errors }: FeedbackDiagnostics): LogPart[] {
  const parts: LogPart[] = []
  if (log.length)
    parts.push({ key: 'log', label: 'App logs', count: plural(log.length, 'line'), icon: <ScrollTextIcon />, text: logLinesText(log), entries: log })
  if (errors.length)
    parts.push({ key: 'errors', label: 'Errors', count: plural(errors.length, 'error'), icon: <TriangleAlertIcon />, text: errorsText(errors), entries: errors.map((e) => errorsText([e])) })
  return parts
}

/** The Logs row, on: a tile for the app log and one for the errors, those that hold something; a press shows it as sent. */
function Logs({ diagnostics }: { diagnostics: FeedbackDiagnostics }) {
  const [seeing, setSeeing] = useState<LogPart['key'] | null>(null)
  const parts = logParts(diagnostics)
  const seen = parts.find((p) => p.key === seeing)
  return (
    <div className="flex gap-2">
      {parts.map((p) => (
        <Button
          key={p.key}
          variant="outline"
          className={cn(SHOT, 'flex-col gap-1 text-xs')}
          aria-label={`See ${p.label.toLowerCase()}: ${p.count}`}
          onClick={() => setSeeing(p.key)}
        >
          {p.icon}
          {p.label}
          <span className="text-2xs font-normal text-muted-foreground tabular-nums">{p.count}</span>
        </Button>
      ))}
      <Dialog open={!!seen} onOpenChange={(o) => !o && setSeeing(null)}>
        <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col sm:max-w-3xl">
          {/* Copy at the right, clear of the close button. */}
          <DialogHeader className="flex-row items-center gap-2 pr-8">
            <DialogTitle className="flex-1">{seen ? `${seen.label} (${seen.count})` : 'Logs'}</DialogTitle>
            <DialogDescription className="sr-only">The log as it will be sent.</DialogDescription>
            {seen && <CopyButton text={seen.text} />}
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-muted/40 p-3">{seen && <NumberedText part={seen} />}</div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** A log part's entries, each under its number (so a wrapped line still counts as one): the counts on its tile. */
function NumberedText({ part }: { part: LogPart }) {
  return (
    <ol className={cn('grid grid-cols-[auto_1fr] gap-x-3 font-mono text-xs', part.key === 'errors' ? 'gap-y-3' : 'gap-y-0.5')}>
      {part.entries.map((entry, i) => (
        <li key={i} className="contents">
          <span className="text-right text-muted-foreground tabular-nums select-none">{i + 1}</span>
          <span className="min-w-0 wrap-break-word whitespace-pre-wrap">{entry}</span>
        </li>
      ))}
    </ol>
  )
}

/** Copies `text`; "Copied" for a moment after. */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    report(
      navigator.clipboard.writeText(text).then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      }),
      'Could not copy'
    )
  return (
    <Button variant="outline" size="sm" onClick={copy}>
      {copied ? <CheckIcon data-icon="inline-start" /> : <CopyIcon data-icon="inline-start" />}
      {copied ? 'Copied' : 'Copy'}
    </Button>
  )
}

/** "Logs" as sent, in Preview: each part that holds something, under its name. */
function LogsText({ diagnostics }: { diagnostics: FeedbackDiagnostics }) {
  return (
    <div className="flex flex-col gap-3">
      {logParts(diagnostics).map((p) => (
        <div key={p.key} className="flex flex-col gap-1">
          <div className="text-xs font-medium">{`${p.label} (${p.count})`}</div>
          <SentText text={p.text} />
        </div>
      ))}
    </div>
  )
}

const SHOT = 'h-16 w-28'

/** The screenshots' thumbnails (a press shows it; See, Edit and Remove on each), then Take another. */
function Shots({ shots }: { shots: Shot[] }) {
  const [seeing, setSeeing] = useState<number | null>(null)
  const seen = seeing === null ? null : shots[seeing]
  return (
    <div className="flex flex-wrap items-start gap-2">
      {shots.map((shot, i) => (
        <div key={shot.id} className={cn('group/shot relative', SHOT)}>
          <button
            type="button"
            className="size-full overflow-hidden rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`See screenshot ${i + 1}`}
            onClick={() => setSeeing(i)}
          >
            <img src={shot.url} alt="" className="size-full object-cover object-top" />
          </button>
          <div className="absolute top-1 right-1 flex gap-0.5 opacity-0 transition-opacity group-focus-within/shot:opacity-100 group-hover/shot:opacity-100">
            <Button variant="secondary" size="icon-xs" aria-label={`See screenshot ${i + 1}`} tabIndex={-1} onClick={() => setSeeing(i)}>
              <EyeIcon />
            </Button>
            <Button variant="secondary" size="icon-xs" aria-label={`Edit screenshot ${i + 1}`} onClick={() => editShot(shot.id)}>
              <PencilIcon />
            </Button>
            <Button variant="secondary" size="icon-xs" aria-label={`Remove screenshot ${i + 1}`} onClick={() => removeShot(shot.id)}>
              <Trash2Icon />
            </Button>
          </div>
        </div>
      ))}
      {shots.length < MAX_SHOTS && (
        <Button variant="outline" className={cn(SHOT, 'flex-col gap-1 text-xs')} onClick={takeAnother}>
          {shots.length ? <PlusIcon /> : <CameraIcon />}
          {shots.length ? 'Take another' : 'Take a screenshot'}
        </Button>
      )}
      <Dialog open={!!seen} onOpenChange={(o) => !o && setSeeing(null)}>
        <DialogContent className="sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>{`Screenshot ${(seeing ?? 0) + 1}`}</DialogTitle>
            <DialogDescription className="sr-only">The picture as it will be sent.</DialogDescription>
          </DialogHeader>
          {seen && <img src={seen.url} alt="" className="max-h-[calc(100vh-10rem)] w-full rounded-md border object-contain" />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** A row with pictures, while off: a thumbnail's place, so the row keeps its height. */
function Absent({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className={cn(SHOT, 'flex flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs text-muted-foreground')}>
      {icon}
      {children}
    </div>
  )
}

/**
 * The Recording row, on: Start recording (the dialog steps aside, `startRecording`), or the clip's thumbnail (a press
 * plays it; Play and Remove on it) and Record again (a tile like Take another: it replaces the clip); beside them why
 * the last one did not record (without macOS's leave, `AccessSteps` in place of the tile).
 */
function Recording({ clip, problem }: { clip: Clip | null; problem: string | null }) {
  const [playing, setPlaying] = useState(false)
  const blocked = problem === 'permission' || problem === 'relaunch'
  // Off to System Settings: the draft is kept (turning the leave on may quit Renshi). Back: the leave may be on.
  useEffect(() => {
    if (!blocked) return
    const keep = () => report(keepDraft(), 'Could not keep the report for a restart')
    const recheck = () => void recheckRecordingAccess()
    window.addEventListener('blur', keep)
    window.addEventListener('focus', recheck)
    return () => {
      window.removeEventListener('blur', keep)
      window.removeEventListener('focus', recheck)
    }
  }, [blocked])
  // Start recording cannot work yet: the steps take its place.
  if (blocked && !clip) return <AccessSteps allowed={problem === 'relaunch'} />
  const again = !!clip
  return (
    <div className="flex flex-col gap-2">
      {/* The screenshots' gap: Record again lines up with Take another. */}
      <div className="flex items-start gap-2">
        {clip && (
          <div className={cn('group/shot relative shrink-0', SHOT)}>
            <button
              type="button"
              className="size-full overflow-hidden rounded-md border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Play the recording"
              onClick={() => setPlaying(true)}
            >
              {/* #t: the picture a little in, not the first (often blank) frame. */}
              <video src={`${clip.url}#t=0.5`} muted preload="metadata" className="pointer-events-none size-full object-cover object-top" />
            </button>
            <span className="pointer-events-none absolute bottom-1 left-1 rounded-sm bg-background/80 px-1 text-2xs tabular-nums">{clipTime(clip.ms)}</span>
            <div className="absolute top-1 right-1 flex gap-0.5 opacity-0 transition-opacity group-focus-within/shot:opacity-100 group-hover/shot:opacity-100">
              <Button variant="secondary" size="icon-xs" aria-label="Play the recording" tabIndex={-1} onClick={() => setPlaying(true)}>
                <PlayIcon />
              </Button>
              <Button variant="secondary" size="icon-xs" aria-label="Remove the recording" onClick={removeClip}>
                <Trash2Icon />
              </Button>
            </div>
            <Dialog open={playing} onOpenChange={setPlaying}>
              <DialogContent className="sm:max-w-5xl">
                <DialogHeader>
                  <DialogTitle>Recording</DialogTitle>
                  <DialogDescription className="sr-only">The video as it will be sent.</DialogDescription>
                </DialogHeader>
                <video src={clip.url} controls autoPlay className="max-h-[calc(100vh-10rem)] w-full rounded-md border bg-muted" />
              </DialogContent>
            </Dialog>
          </div>
        )}
        {!blocked && (
          <Button variant="outline" className={cn(SHOT, 'shrink-0 flex-col gap-1 text-xs')} onClick={() => void startRecording()}>
            {again ? <RefreshCwIcon /> : <VideoIcon />}
            {again ? 'Record again' : 'Start recording'}
          </Button>
        )}
        {problem && !blocked && <span className="min-w-0 pt-0.5 text-xs text-destructive">{problem}</span>}
      </div>
      {/* Record again without macOS's leave: the steps under the clip. */}
      {blocked && <AccessSteps allowed={problem === 'relaunch'} />}
    </div>
  )
}

/**
 * Without macOS's Screen Recording leave, in place of Start recording: the two steps it takes, the next one's button
 * the primary. `allowed`: the leave is on (a new process sees it), only the restart is left; the draft is kept for it.
 */
function AccessSteps({ allowed }: { allowed: boolean }) {
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <span className="text-muted-foreground">To record, Renshi needs Screen Recording permission:</span>
      <ol className="grid grid-cols-[auto_auto_auto] items-center justify-start gap-x-2 gap-y-1.5">
        <AccessStep n={1} done={allowed} label="Turn it on for Renshi">
          {!allowed && (
            <Button size="xs" onClick={() => report(feedbackClient.openRecordingSettings(), 'Could not open System Settings')}>
              Open System Settings
            </Button>
          )}
        </AccessStep>
        <AccessStep
          n={2}
          label={
            <>
              Restart Renshi <span className="text-muted-foreground">(your report is kept)</span>
            </>
          }
        >
          <Button size="xs" variant={allowed ? 'default' : 'outline'} onClick={() => report(restartForRecording(), 'Could not restart Renshi')}>
            Restart
          </Button>
        </AccessStep>
      </ol>
    </div>
  )
}

/** One step: its number (a check once done), what to do, and its button in the column of buttons. */
function AccessStep({ n, done = false, label, children }: { n: number; done?: boolean; label: ReactNode; children: ReactNode }) {
  return (
    <li className="contents">
      {done ? (
        <CircleCheckIcon className="size-4 text-success" aria-label="Done" />
      ) : (
        <span className="flex size-4 items-center justify-center rounded-full border text-2xs tabular-nums">{n}</span>
      )}
      <span className={cn(done && 'text-muted-foreground line-through')}>{label}</span>
      <span className="flex h-6 items-center">{children}</span>
    </li>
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

/** "Conversation", ticked: [−] Last n of N messages [+] and All, and what it holds. */
function ChatTurns({ turns, total }: { turns: number | 'all'; total: number }) {
  const all = turns === 'all' || turns >= total
  const n = turns === 'all' ? total : Math.min(turns, total)
  const setTurns = (next: number | 'all') => updateDraft((d) => ({ ...d, turns: next }))
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <div className="flex items-center rounded-md border" role="group" aria-label="How many messages to send">
          <Button variant="ghost" size="icon-xs" aria-label="One message fewer" disabled={n <= 1} onClick={() => setTurns(n - 1)}>
            <MinusIcon />
          </Button>
          <span className="min-w-32 px-1 text-center text-xs tabular-nums">{turnsLabel(turns, total)}</span>
          <Button variant="ghost" size="icon-xs" aria-label="One message more" disabled={all} onClick={() => setTurns(n + 1 >= total ? 'all' : n + 1)}>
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

/** The chat's turns as sent, read from main, and the trace they also go as. */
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
  if (text === null) return <Spinner />
  return (
    <div className="flex flex-col gap-2">
      <SentText text={text} />
      <p className="text-xs text-muted-foreground">{chatTraceNote}</p>
    </div>
  )
}

/** The whole report as received: the message, then each row that is on, then what is always sent. */
function Preview({
  draft,
  email,
  name,
  diagnostics,
  chat
}: {
  draft: FeedbackDraft
  email: string
  name: string | undefined
  diagnostics: FeedbackDiagnostics | null
  chat: ChatOnScreen | null
}) {
  const { rows } = draft
  const sections: Array<{ title: string; body: ReactNode }> = []
  if (draft.error) sections.push({ title: 'The error you’re reporting', body: <SentText text={draft.error} /> })
  if (rows.screenshot && draft.shots.length) sections.push({ title: draft.shots.length > 1 ? 'Screenshots' : 'Screenshot', body: <ShotPictures shots={draft.shots} /> })
  if (rows.recording && draft.clip)
    sections.push({ title: `Recording (${clipTime(draft.clip.ms)})`, body: <video src={draft.clip.url} controls className="w-full rounded-md" /> })
  if (rows.activity && diagnostics && hasLogs(diagnostics)) sections.push({ title: 'Logs', body: <LogsText diagnostics={diagnostics} /> })
  if (rows.chat && chat) sections.push({ title: `Conversation: ${turnsLabel(draft.turns, chat.total).toLowerCase()}`, body: <ChatText chatId={chat.id} turns={draft.turns} /> })
  if (diagnostics) sections.push({ title: 'Always sent', body: <SentText text={alwaysSentText(diagnostics, name)} /> })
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
