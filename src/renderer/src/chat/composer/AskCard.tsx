import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { CheckIcon, KeyRoundIcon, MessageCircleQuestionIcon, ShieldQuestionIcon } from 'lucide-react'
import type { AgentQuestion } from '../../../../shared/core/agents'
import type { PermissionRequest } from '../../../../shared/core/transcript'
import { isSecretKey, type AppKeyRequest } from '../../../../features/apps/shared'
import { Button } from '@renshi/design/components/button'
import { Checkbox } from '@renshi/design/components/checkbox'
import { Input } from '@renshi/design/components/input'
import { Kbd } from '@renshi/design/components/kbd'
import { Spinner } from '@renshi/design/components/spinner'
import { CodeBlock, CodeBlockContent } from '@renshi/design/components/code-block'
import { FieldGroup } from '@renshi/design/components/field'
import { AppKeyFields, useAppKeys, keyRefusedLine, keyWithArticle, keyHostsLine, appsClient } from '../../../../features/apps/renderer'
import { isRoutineAsk } from '../../../../features/routines/shared'
import { RoutineAskBody } from '../../../../features/routines/renderer'
import { isExtensionAsk } from '../../../../features/browsers/shared'
import { ExtensionAskBody } from '../../../../features/browsers/renderer'
import { serverName } from '../../../../features/interactive-results/renderer'
import { permissionDetail } from '@/chat/composer/permissions'
import { isPermission, isTextField, permissionKey, pressesOnEnter, userKey } from '@/chat/composer/ask-keys'
import { askFocusAfter, askFocusTake, type AskFocus } from './ask-focus'
import { useOverlayOpen } from '@/hooks/use-overlay-open'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { errorMessage } from '@/lib/errors'
import { shortcutLabel } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'

/**
 * What the agent waits on the user for, above the composer: a permission request, its questions or the keys the app it
 * builds needs (check_app), one at a time ("1 of 3" when more wait). Takes the focus when it appears only if `takeFocus` (the message box is empty). Escape
 * skips questions or denies a permission; after an answer given from the card the focus goes back to the message box
 * (`onLeave`). A permission's keys also work from anywhere in its chat (`scope`, while `active`) that is not a text
 * field; the message box answers them itself (`Chat`).
 */
export function AskCard({
  requests,
  takeFocus,
  active,
  scope,
  onRespond,
  onAnswer,
  onLeave,
  focusKey = 0,
  ofRoutine = false
}: {
  requests: PermissionRequest[]
  /** The session is a routine's run: what is allowed for good is allowed for the routine's later runs. */
  ofRoutine?: boolean
  takeFocus: boolean
  /** Bumped to give the card the keyboard (Review from the browser's full screen), once the chat is shown. */
  focusKey?: number
  /** The chat is the one shown: only then do keys outside the card answer. */
  active: boolean
  /** The chat's pane: keys pressed in it (or with nothing focused) answer a permission. */
  scope: RefObject<HTMLElement | null>
  onRespond: (request: PermissionRequest, decision: 'allow' | 'always' | 'deny') => void
  onAnswer: (request: PermissionRequest, answers: string[][] | null) => void
  onLeave: () => void
}) {
  const [request] = requests
  const ref = useRef<HTMLDivElement>(null)
  // A new request: the card takes the keyboard when nothing is being typed.
  useEffect(() => {
    if (!request || !takeFocus) return
    const frame = requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[data-ask-default], [data-ask-fields] input')?.focus())
    return () => cancelAnimationFrame(frame)
    // `takeFocus` is read when a request arrives, not followed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.id])
  // A changed `focusKey` gives the card the keyboard once its chat is the one shown (`askFocusAfter`: the value it
  // mounted with does not, and another chat's Review drops a waiting one).
  const asked = useRef<AskFocus>({ key: focusKey, pending: false })
  useEffect(() => {
    const taken = askFocusTake(askFocusAfter(asked.current, focusKey), { active, request: !!request })
    asked.current = taken.state
    if (!taken.focus) return
    const frame = requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('[data-ask-default], [data-ask-fields] input')?.focus())
    return () => cancelAnimationFrame(frame)
  }, [focusKey, active, request])
  // A permission's keys from outside the card: the transcript, a tool row, nothing focused. Not from a text field (the
  // message box decides itself), not while a dialog or menu is open, and Enter never instead of a focused button.
  const overlay = useOverlayOpen()
  const permission = isPermission(request) && active && !overlay ? request : undefined
  const respond = useStableCallback(onRespond)
  useEffect(() => {
    if (!permission) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target
      // Never a key a page made (a page in the chat could otherwise press Enter for the user).
      if (e.defaultPrevented || !(target instanceof Element) || !userKey(e)) return
      // Sessions and chats not shown stay mounted, hidden: only the one on screen answers.
      const pane = scope.current
      if (!pane?.checkVisibility() || (target !== document.body && !pane.contains(target))) return
      if (ref.current?.contains(target) || isTextField(target)) return
      const decision = permissionKey(e, permission)
      if (!decision || (decision === 'allow' && pressesOnEnter(target))) return
      e.preventDefault()
      respond(permission, decision)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [permission, scope, respond])
  if (!request) return null
  /** After an answer given from the card, the keyboard goes back to the message box. */
  const thenLeave = (act: () => void) => {
    const inside = !!ref.current?.contains(document.activeElement)
    act()
    if (inside) onLeave()
  }
  /** The same for an answer that settles later (a key being checked): where the focus was is read now. */
  const leaveLater = () => {
    const inside = !!ref.current?.contains(document.activeElement)
    return () => inside && onLeave()
  }
  const count = requests.length > 1 ? `1 of ${requests.length}` : undefined
  return (
    <div
      ref={ref}
      role="group"
      aria-label={request.appKey ? 'The agent needs a key' : request.questions ? 'The agent asks' : 'The agent needs your approval'}
      className="flex max-h-96 animate-in flex-col gap-3 overflow-y-auto rounded-2xl border bg-card p-3 shadow-xs duration-200 fade-in slide-in-from-bottom-1"
      onKeyDown={(e) => {
        // A permission: Esc denies, mod+Enter allows for this chat; Enter presses the focused button (Allow once at first).
        if (!isPermission(request) || !userKey(e.nativeEvent)) return
        const decision = permissionKey(e.nativeEvent, request)
        if (!decision || decision === 'allow') return
        e.preventDefault()
        thenLeave(() => onRespond(request, decision))
      }}
    >
      {request.appKey ? (
        <KeyBody key={request.id} requestId={request.id} ask={request.appKey} count={count} leaveLater={leaveLater} />
      ) : request.questions && isExtensionAsk(request.input) ? (
        // An agent's ask about a browser extension (request_browser_extension): its own card, answered as its one question.
        <ExtensionAskBody key={request.id} ask={request.input} question={request.questions[0]} count={count} onAnswer={(answers) => thenLeave(() => onAnswer(request, answers))} />
      ) : request.questions ? (
        <QuestionsBody key={request.id} questions={request.questions} count={count} onAnswer={(answers) => thenLeave(() => onAnswer(request, answers))} />
      ) : isRoutineAsk(request.input) ? (
        <RoutineAskBody ask={request.input} count={count} onRespond={(d) => thenLeave(() => onRespond(request, d))} />
      ) : (
        <PermissionBody request={request} count={count} ofRoutine={ofRoutine} onRespond={(d) => thenLeave(() => onRespond(request, d))} />
      )}
    </div>
  )
}

const TITLE_ICONS = { permission: ShieldQuestionIcon, question: MessageCircleQuestionIcon, key: KeyRoundIcon }

// A question is a sentence and reads in the normal weight; permission and key titles are short labels.
function CardTitle({ icon, title, count, action }: { icon: keyof typeof TITLE_ICONS; title: string; count?: string; action?: ReactNode }) {
  const Icon = TITLE_ICONS[icon]
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <div className={cn('min-w-0 flex-1 text-sm', icon !== 'question' && 'font-medium')}>{title}</div>
      {action}
      {count && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{count}</span>}
    </div>
  )
}

function PermissionBody({
  request,
  count,
  ofRoutine,
  onRespond
}: {
  request: PermissionRequest
  count?: string
  ofRoutine: boolean
  onRespond: (decision: 'allow' | 'always' | 'deny') => void
}) {
  const { tool, args } = permissionDetail(request)
  return (
    <>
      <CardTitle icon="permission" title={`Allow ${tool}?`} count={count} />
      {request.page && <p className="-mt-1.5 pl-6 text-xs text-muted-foreground">{`Asked by ${serverName(request.page)}’s page, not by the agent.`}</p>}
      {args && (
        <CodeBlock size="sm">
          <CodeBlockContent wrap className="max-h-40">
            {args}
          </CodeBlockContent>
        </CodeBlock>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" size="sm" onClick={() => onRespond('deny')}>
          Deny <Kbd>Esc</Kbd>
        </Button>
        {request.canAlwaysAllow && (
          <Button variant="secondary" size="sm" onClick={() => onRespond('always')}>
            {ofRoutine ? 'Allow for this routine' : 'Allow for this chat'} <Kbd>{shortcutLabel('mod+enter')}</Kbd>
          </Button>
        )}
        <Button size="sm" data-ask-default onClick={() => onRespond('allow')}>
          Allow once <Kbd>↵</Kbd>
        </Button>
      </div>
    </>
  )
}

/** "Sentry triage needs a Sentry token"; "Connect Jira" when it needs several things. */
function keyTitle({ app, defs: [def, ...others] }: AppKeyRequest): string {
  if (others.length) return `Connect ${app}`
  const label = def.label ?? def.name
  return `${app} needs ${/^(a|an|the|your)\s/i.test(label) ? label : keyWithArticle(def)}`
}

/**
 * The keys check_app waits on: one password field, or every field of an app that needs several, then Skip / Save. The
 * app's own check runs on Save; refused keys keep the card up with the refusal under the field, accepted ones are saved
 * and the request goes.
 */
function KeyBody({ requestId, ask, count, leaveLater }: { requestId: string; ask: AppKeyRequest; count?: string; leaveLater: () => () => void }) {
  const form = useAppKeys(ask.defs, undefined, { of: ask.source })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [def] = ask.defs
  const several = ask.defs.length > 1 || !isSecretKey(def)
  const link = def.link
  const problem = error ?? (!several && form.refused.length ? (form.refusedLines[def.name] ?? keyRefusedLine(def, false)) : null)
  const save = async () => {
    if (!form.ready || busy) return
    const leave = leaveLater()
    setBusy(true)
    setError(null)
    try {
      const answer = await appsClient.answerKeys(requestId, form.typed)
      if (!answer.ok) return form.refuse(answer.refused, answer.lines)
      leave()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  const skip = () => {
    const leave = leaveLater()
    void appsClient.answerKeys(requestId, null).then(leave, (err) => setError(errorMessage(err)))
  }
  return (
    <div
      className="flex flex-col gap-3"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          skip()
        } else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault()
          void save()
        }
      }}
    >
      <CardTitle
        icon="key"
        title={keyTitle(ask)}
        count={count}
        action={
          !several &&
          link && (
            <Button variant="link" size="xs" className="h-5 shrink-0" onClick={() => report(systemClient.openExternal(link), 'Could not open the link')}>
              Get a key
            </Button>
          )
        }
      />
      <div className="flex flex-col gap-1.5">
        {several ? (
          <FieldGroup data-ask-fields>
            <AppKeyFields form={form} placeholder={() => 'Paste it here'} />
          </FieldGroup>
        ) : (
          <Input
            type="password"
            data-ask-default
            value={form.text(def)}
            placeholder="Paste it here"
            aria-label={def.label ?? def.name}
            aria-invalid={!!problem || undefined}
            autoComplete="off"
            spellCheck={false}
            readOnly={busy}
            onChange={(e) => {
              form.set(def, e.target.value)
              setError(null)
            }}
          />
        )}
        {problem && <p className="text-xs text-destructive">{problem}</p>}
        {!several && keyHostsLine(def) && <p className="text-xs text-muted-foreground">Goes only to {keyHostsLine(def)}</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={skip}>
          Skip <Kbd>Esc</Kbd>
        </Button>
        <Button size="sm" disabled={!form.ready || busy} onClick={() => void save()}>
          {busy && <Spinner data-icon="inline-start" />}
          Save <Kbd>↵</Kbd>
        </Button>
      </div>
    </div>
  )
}

/** One question's answer while the user picks: the options ticked, and what they typed. */
interface Draft {
  picked: string[]
  other: string
  /** "Something else" is ticked (multi-select) or chosen. */
  otherOn: boolean
}

const emptyDraft = (): Draft => ({ picked: [], other: '', otherOn: false })

/** The labels a draft answers with: the options picked, then the user's own words. */
function answerOf(draft: Draft): string[] {
  const other = draft.other.trim()
  return [...draft.picked, ...(draft.otherOn && other ? [other] : [])]
}

function QuestionsBody({ questions, count, onAnswer }: { questions: AgentQuestion[]; count?: string; onAnswer: (answers: string[][] | null) => void }) {
  const [step, setStep] = useState(0)
  const [drafts, setDrafts] = useState<Draft[]>(() => questions.map(emptyDraft))
  const otherRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const q = questions[step]
  const draft = drafts[step]
  const freeform = q.freeform !== false
  const last = step === questions.length - 1
  // One question with one choice: a click answers.
  const instant = questions.length === 1 && !q.multiSelect
  const answered = answerOf(draft).length > 0

  const update = (next: Draft) => setDrafts((all) => all.map((d, i) => (i === step ? next : d)))
  const finish = (all: Draft[]) => onAnswer(all.map(answerOf))
  const next = (all = drafts) => {
    if (last) finish(all)
    else setStep(step + 1)
  }
  const pick = (label: string) => {
    if (q.multiSelect) {
      update({ ...draft, picked: draft.picked.includes(label) ? draft.picked.filter((l) => l !== label) : [...draft.picked, label] })
      return
    }
    const chosen = { picked: [label], other: draft.other, otherOn: false }
    const all = drafts.map((d, i) => (i === step ? chosen : d))
    setDrafts(all)
    if (instant) finish(all)
    else next(all)
  }
  const chooseOther = () => {
    update(q.multiSelect ? { ...draft, otherOn: !draft.otherOn } : { picked: [], other: draft.other, otherOn: true })
    requestAnimationFrame(() => otherRef.current?.focus())
  }

  // Another step: its options replace the focused one, so the keyboard moves to the picked option, else the first
  // (unless it was elsewhere, as in the message box).
  const shownStep = useRef(step)
  useEffect(() => {
    if (shownStep.current === step) return
    shownStep.current = step
    const active = document.activeElement
    if (active && active !== document.body && !listRef.current?.parentElement?.contains(active)) return
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('button[data-ask-option]') ?? [])]
    ;(rows.find((r) => r.getAttribute('aria-checked') === 'true') ?? rows[0])?.focus()
  }, [step])

  const skip = () => onAnswer(null)
  const firstOption = () => listRef.current?.querySelector<HTMLElement>('button[data-ask-option]')?.focus()

  /**
   * Like a list of choices in a terminal: 1–9 pick (single) or tick (multiple), Space picks or ticks the focused one,
   * Enter goes on once something is picked, ↑ ↓ move between options, ← → change question, Esc skips, and typing a
   * letter starts "Something else". The typing field keeps its own keys.
   */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target === otherRef.current || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return
    const rows = [...(listRef.current?.querySelectorAll<HTMLElement>('[data-ask-option]') ?? [])]
    const index = rows.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      skip()
    } else if (e.key === 'Enter' && q.multiSelect && answered && index !== -1) {
      // On a ticked list, Enter goes on (Space ticks).
      e.preventDefault()
      next()
    } else if (freeform && e.key.length === 1 && /\S/.test(e.key) && !/^[0-9]$/.test(e.key)) {
      e.preventDefault()
      update({ picked: q.multiSelect ? draft.picked : [], otherOn: true, other: draft.other + e.key })
      requestAnimationFrame(() => otherRef.current?.focus())
    } else if (/^[1-9]$/.test(e.key)) {
      const n = Number(e.key) - 1
      if (n < q.options.length) pick(q.options[n].label)
      else if (n === q.options.length && freeform) chooseOther()
      else return
      e.preventDefault()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      rows[(index + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus()
    } else if (e.key === 'ArrowRight' && !last && answered) {
      e.preventDefault()
      setStep(step + 1)
    } else if (e.key === 'ArrowLeft' && step > 0) {
      e.preventDefault()
      setStep(step - 1)
    }
  }

  return (
    <div className="flex flex-col gap-3" onKeyDown={onKeyDown}>
      {questions.length > 1 && (
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Questions">
          {questions.map((question, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === step}
              className={cn(
                'flex items-center gap-1 rounded-md px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted',
                i === step && 'bg-muted font-medium text-foreground'
              )}
              onClick={() => setStep(i)}
            >
              {answerOf(drafts[i]).length > 0 && i !== step && <CheckIcon className="size-3" aria-hidden />}
              {question.header || `Question ${i + 1}`}
            </button>
          ))}
        </div>
      )}
      <CardTitle icon="question" title={q.question} count={questions.length > 1 ? undefined : count} />
      <div ref={listRef} className="flex flex-col gap-0.5" role={q.multiSelect ? 'group' : 'radiogroup'}>
        {q.options.map((option, i) => {
          const on = draft.picked.includes(option.label)
          return (
            <button
              key={option.label}
              type="button"
              data-ask-option
              {...(i === 0 && { 'data-ask-default': true })}
              role={q.multiSelect ? 'checkbox' : 'radio'}
              aria-checked={on}
              className={cn(
                'flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50',
                on && 'bg-muted'
              )}
              onClick={() => pick(option.label)}
            >
              {q.multiSelect ? (
                // Drawn, not a Checkbox: the row is the button, and a button cannot hold another.
                <span
                  aria-hidden
                  className={cn(
                    'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-sm border border-input',
                    on && 'border-primary bg-primary text-primary-foreground'
                  )}
                >
                  {on && <CheckIcon className="size-3.5" />}
                </span>
              ) : (
                <span className="mt-px w-3 shrink-0 text-xs text-muted-foreground tabular-nums">{i + 1}</span>
              )}
              <span className="min-w-0 flex-1">
                {option.label}
                {option.description && <span className="block text-muted-foreground">{option.description}</span>}
              </span>
            </button>
          )
        })}
        {freeform && (
          <div
            data-ask-option
            tabIndex={-1}
            className={cn('flex items-center gap-2.5 rounded-lg px-2 py-1 text-sm', draft.otherOn && 'bg-muted')}
            onFocus={(e) => e.target === e.currentTarget && otherRef.current?.focus()}
          >
            {q.multiSelect ? (
              <Checkbox checked={draft.otherOn} onCheckedChange={chooseOther} aria-label="Something else" />
            ) : (
              <span className="w-3 shrink-0 text-xs text-muted-foreground tabular-nums">{q.options.length + 1}</span>
            )}
            <input
              ref={otherRef}
              value={draft.other}
              placeholder="Something else"
              aria-label="Something else"
              className="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              onFocus={() => !q.multiSelect && !draft.otherOn && update({ ...draft, picked: [], otherOn: true })}
              onChange={(e) => update({ ...draft, otherOn: true, picked: q.multiSelect ? draft.picked : [], other: e.target.value })}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Escape') {
                  // Out of the field, back to the options; the question stays.
                  e.preventDefault()
                  e.stopPropagation()
                  firstOption()
                  return
                }
                if (e.key !== 'Enter' || !draft.other.trim()) return
                e.preventDefault()
                next()
              }}
            />
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={skip}>
          Skip <Kbd>Esc</Kbd>
        </Button>
        <div className="ml-auto flex gap-2">
          {step > 0 && (
            <Button variant="outline" size="sm" onClick={() => setStep(step - 1)}>
              Back
            </Button>
          )}
          {!instant && (
            <Button size="sm" disabled={!answered} onClick={() => next()}>
              {last ? 'Send' : 'Next'} <Kbd>↵</Kbd>
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
