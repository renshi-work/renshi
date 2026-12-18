import { useId, useRef, useState } from 'react'
import { EyeIcon, EyeOffIcon } from 'lucide-react'
import { scopeLabel, type VariableAt } from '../../../shared/variables'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@renshi/design/components/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@renshi/design/components/input-group'
import { Spinner } from '@renshi/design/components/spinner'
import { useOverlayHold } from '@/hooks/use-overlay-open'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { usePane } from '@/lib/pane-context'
import { dialogTitle, firstField, formState, variableId, variableRows, type AskedRow, type Drafts, type VariableLink } from '@/settings/asked-variables'

/**
 * Enter variables' values without leaving the chat, the artifact or the app that asks for them. The values go straight
 * to settings: never into the transcript, never to the agent (which learns which names were set). A saved secret is
 * never loaded here, only replaced. Covers the pane it is drawn in (`PaneContext`). What was typed goes when it closes:
 * a new `key` for each opening.
 */
export function VariablesDialog({
  open,
  onClose,
  project,
  variables,
  clicked,
  latest = false,
  running = false,
  onSaved,
  onContinue
}: {
  open: boolean
  onClose: () => void
  project: string
  /** The variables to list, `clicked` among them. */
  variables: VariableLink[]
  clicked: VariableLink
  /** They are asked for in the chat's last answer: nothing was sent since. */
  latest?: boolean
  running?: boolean
  /** One value is saved ('' emptied it). */
  onSaved?: (variable: VariableAt, value: string) => void
  /** Lets the agent carry on, once every value is in. Absent outside a chat: the dialog only saves. */
  onContinue?: () => void
}) {
  const settings = useSettings()
  const container = usePane()
  useOverlayHold(open)
  const first = useRef<HTMLInputElement>(null)
  const [drafts, setDrafts] = useState<Drafts>({})
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null)
  // The save in progress, or the one that failed half way, is to continue: what it saved no longer counts as missing.
  const [resuming, setResuming] = useState(false)

  const rows = variableRows(settings, project, variables)
  // The field the dialog opened on: it stays the first one while values come in.
  const [focused] = useState(() => firstField(rows, variableId(clicked)))
  const { title, places } = dialogTitle(rows, settings.projects[project])
  const { changes, canContinue } = formState(rows, drafts, { latest: latest && !!onContinue, running, resuming })

  // Closed: nothing typed stays in memory.
  if (!open && Object.keys(drafts).length) setDrafts({})

  const type = (id: string, value: string) => {
    setDrafts((before) => ({ ...before, [id]: value }))
    setFailed((before) => (before?.id === id ? null : before))
  }
  const save = async () => {
    if (busy || !changes.length) return
    setBusy(true)
    setFailed(null)
    setResuming(canContinue)
    for (const { row, value } of changes) {
      try {
        await applySettings({ type: 'variable.set', project, scope: row.scope, key: row.key, value })
      } catch (err) {
        setFailed({ id: row.id, message: errorMessage(err) })
        setBusy(false)
        return
      }
      onSaved?.({ key: row.key, scope: row.scope }, value)
      setDrafts(({ [row.id]: _saved, ...rest }) => rest)
    }
    onClose()
    if (canContinue) onContinue?.()
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent
        container={container}
        aria-describedby={undefined}
        className="flex max-h-11/12 flex-col sm:max-w-sm"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          first.current?.focus()
        }}
      >
        <DialogTitle className="pr-8 wrap-anywhere">{title}</DialogTitle>
        <form
          className="flex min-h-0 flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            // A form in a portal: React still passes its events to the chat or page around it.
            e.stopPropagation()
            void save()
          }}
        >
          {/* Past the dialog's padding, so a focused field's ring is not cut where the list scrolls. The scrollbar keeps its place
              (10px, the rest of the right padding): the fields always end where the buttons do. */}
          <div className="-mx-4 -my-1 min-h-0 scrollbar-gutter-stable overflow-y-auto py-1 pr-1.5 pl-4">
            <FieldGroup>
              {rows.map((row) => (
                <VariableField
                  key={row.id}
                  row={row}
                  place={places ? scopeLabel(row.scope, settings.projects[project]) : undefined}
                  inputRef={row.id === focused ? first : undefined}
                  draft={drafts[row.id]}
                  error={failed?.id === row.id ? failed.message : undefined}
                  readOnly={busy}
                  onType={(value) => type(row.id, value)}
                />
              ))}
            </FieldGroup>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !changes.length}>
              {busy && <Spinner data-icon="inline-start" />}
              {canContinue ? 'Save and continue' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** A variable's name, its field, then what it is for (or why it was not saved). A secret is masked until shown. */
function VariableField({
  row,
  place,
  inputRef,
  draft,
  error,
  readOnly,
  onType
}: {
  row: AskedRow
  /** Where the value goes, when the fields are for several places. */
  place?: string
  inputRef?: React.Ref<HTMLInputElement>
  draft: string | undefined
  error?: string
  readOnly: boolean
  onType: (value: string) => void
}) {
  // Not the variable's name: every open chat stays mounted, and the same one may be asked for twice.
  const id = useId()
  const [shown, setShown] = useState(false)
  const about = error || row.description
  return (
    <Field data-invalid={!!error || undefined}>
      <FieldLabel htmlFor={id} variant="option" className="flex-wrap wrap-anywhere">
        <span className="font-mono text-xs">{row.key}</span>
        {place && <span className="text-xs text-muted-foreground">{place}</span>}
      </FieldLabel>
      <InputGroup>
        <InputGroupInput
          ref={inputRef}
          id={id}
          variant="mono"
          type={row.secret && !shown ? 'password' : 'text'}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!error}
          aria-describedby={about ? `${id}-about` : undefined}
          placeholder={row.secret && row.set ? '••••••••' : undefined}
          readOnly={readOnly}
          value={draft ?? row.saved}
          onChange={(e) => onType(e.target.value)}
        />
        {row.secret && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton size="icon-xs" aria-label={shown ? 'Hide value' : 'Show value'} onClick={() => setShown((s) => !s)}>
              {shown ? <EyeOffIcon /> : <EyeIcon />}
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </InputGroup>
      {error ? (
        <FieldError id={`${id}-about`}>{error}</FieldError>
      ) : (
        row.description && <FieldDescription id={`${id}-about`}>{row.description}</FieldDescription>
      )}
    </Field>
  )
}
