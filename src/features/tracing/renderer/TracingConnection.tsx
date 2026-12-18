import { useState } from 'react'
import { PlusIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Field, FieldError, FieldGroup, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { TRACING_TOOLS, destinationUrl, headerField, isHeaderName, secretId, webAddress, type TracingDestination, type TracingSettings, type TracingState, type TracingToolField } from '../shared'
import { SecretInput } from '@/settings/SecretInput'
import { applySettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { report } from '@/lib/report'
import { tracingClient } from './client'
import { TracingStatus } from './TracingStatus'

/** The tool picked's address and fields, then the status line. Each tool keeps its own: picking another loses nothing. */
export function TracingConnection({ tracing, state }: { tracing: TracingSettings; state: TracingState }) {
  const tool = TRACING_TOOLS[tracing.tool]
  const saved = tracing.tools[tracing.tool] ?? {}
  const save = (destination: TracingDestination) => applySettings({ type: 'tracing.destination', tool: tracing.tool, destination })
  const setSecret = (field: string, value: string | null) => tracingClient.setSecret(tracing.tool, field, value)
  return (
    <FieldGroup className="gap-4">
      {tool.headers && <OtherExplanation />}
      <AddressField key={`${tracing.tool} ${saved.url ?? ''}`} url={destinationUrl(tracing.tool, saved)} defaultUrl={tool.defaultUrl} onSave={(url) => save({ url })} />
      {tool.fields.map((field) => (
        <ToolField key={`${tracing.tool}:${field.id}`} field={field} tool={tracing.tool} saved={saved} state={state} onProject={(project) => save({ project })} onSecret={(v) => setSecret(field.id, v)} />
      ))}
      {tool.headers && <HeaderRows names={saved.headers ?? []} state={state} onNames={(headers) => save({ headers })} onSecret={setSecret} />}
      <TracingStatus tracing={tracing} state={state} />
    </FieldGroup>
  )
}

/** What makes a tool "Other (OpenTelemetry)" can take: shown only for that choice. */
function OtherExplanation() {
  return (
    <div className="rounded-lg border bg-card px-3 py-2.5 text-sm text-muted-foreground">
      <p>Works with any tool that takes OpenTelemetry traces over HTTP, such as Braintrust, W&amp;B Weave, PostHog or Arize. It needs:</p>
      <ul className="my-1 list-disc pl-5">
        <li>
          the tool’s address for traces (OTLP over HTTP, protobuf), which usually ends in <code className="font-mono text-xs text-foreground">/v1/traces</code>;
        </li>
        <li>the headers the tool asks for to sign in: an API key, sometimes a project.</li>
      </ul>
      <p>gRPC addresses are not supported.</p>
    </div>
  )
}

/** The address, saved on Enter or when it loses focus; one that is not a web address says so and keeps what was typed. */
function AddressField({ url, defaultUrl, onSave }: { url: string; defaultUrl: string; onSave: (url: string) => Promise<unknown> }) {
  const [draft, setDraft] = useState(url)
  const [error, setError] = useState<string | null>(null)
  const commit = () => {
    const next = draft.trim()
    if (next === url) return setError(null)
    if (next && !webAddress(next)) return setError('Not a web address.')
    setError(null)
    // Emptied: the tool's own address again.
    if (!next) setDraft(defaultUrl)
    onSave(next).catch((err: unknown) => setError(errorMessage(err)))
  }
  return (
    <Field data-invalid={!!error || undefined}>
      <FieldLabel htmlFor="tracing-address">Address</FieldLabel>
      <Input
        id="tracing-address"
        className="font-mono text-xs"
        spellCheck={false}
        placeholder={defaultUrl || 'https://…/v1/traces'}
        value={draft}
        aria-invalid={!!error || undefined}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {error && <FieldError>{error}</FieldError>}
    </Field>
  )
}

function ToolField({
  field,
  tool,
  saved,
  state,
  onProject,
  onSecret
}: {
  field: TracingToolField
  tool: TracingSettings['tool']
  saved: TracingDestination
  state: TracingState
  onProject: (project: string) => Promise<unknown>
  onSecret: (value: string | null) => Promise<void>
}) {
  const id = `tracing-${tool}-${field.id}`
  const label = (
    <FieldLabel htmlFor={id}>
      {field.label}
      {field.optional && <span className="font-normal text-muted-foreground">Optional</span>}
    </FieldLabel>
  )
  if (field.kind === 'project') {
    return (
      <Field>
        {label}
        <ProjectInput id={id} key={saved.project ?? ''} value={saved.project ?? ''} placeholder={field.placeholder} onCommit={onProject} />
      </Field>
    )
  }
  const has = state.secrets.includes(secretId(tool, field.id))
  return (
    <Field>
      {label}
      <SecretInput saved={has} label={field.label} placeholder={field.placeholder} className="w-full" onSave={onSecret} onRemove={field.optional ? () => onSecret(null) : undefined} />
    </Field>
  )
}

function ProjectInput({ id, value, placeholder, onCommit }: { id: string; value: string; placeholder: string; onCommit: (v: string) => Promise<unknown> }) {
  const [draft, setDraft] = useState(value)
  const commit = () => draft.trim() !== value && report(onCommit(draft.trim()), 'Could not save the setting')
  return (
    <Input
      id={id}
      className="font-mono text-xs"
      spellCheck={false}
      placeholder={placeholder}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  )
}

/** Other's headers: a name, then its value kept in the keychain like a key; Add header adds a line. */
function HeaderRows({
  names,
  state,
  onNames,
  onSecret
}: {
  names: string[]
  state: TracingState
  onNames: (names: string[]) => Promise<unknown>
  onSecret: (field: string, value: string | null) => Promise<void>
}) {
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const add = () => {
    const name = draft.trim()
    if (!name) return setAdding(false)
    if (!isHeaderName(name)) return setError('Not a header name.')
    if (names.some((n) => n.toLowerCase() === name.toLowerCase())) return setError('That header is already there.')
    setError(null)
    onNames([...names, name])
      .then(() => {
        setDraft('')
        setAdding(false)
      })
      .catch((err: unknown) => setError(errorMessage(err)))
  }
  const remove = (name: string) =>
    report(
      onSecret(headerField(name), null).then(() => onNames(names.filter((n) => n !== name))),
      'Could not remove the header'
    )
  return (
    <Field>
      <FieldLabel>
        Headers
        <span className="font-normal text-muted-foreground">Optional</span>
      </FieldLabel>
      <div className="flex flex-col gap-2">
        {names.map((name) => (
          <div key={name} className="flex items-start gap-2">
            <span className="flex h-8 w-40 shrink-0 items-center truncate font-mono text-xs">{name}</span>
            <div className="min-w-0 flex-1">
              <SecretInput saved={state.secrets.includes(secretId('other', headerField(name)))} label={name} placeholder="" className="w-full" onSave={(v) => onSecret(headerField(name), v)} />
            </div>
            <Button variant="ghost" size="icon-sm" aria-label={`Remove ${name}`} onClick={() => remove(name)}>
              <XIcon />
            </Button>
          </div>
        ))}
        {adding && (
          <Field data-invalid={!!error || undefined}>
            <Input
              autoFocus
              aria-label="Header name"
              className="w-40 font-mono text-xs"
              spellCheck={false}
              placeholder="Authorization"
              value={draft}
              aria-invalid={!!error || undefined}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={add}
              onKeyDown={(e) => {
                if (e.key === 'Enter') add()
                if (e.key === 'Escape') {
                  e.preventDefault()
                  setAdding(false)
                }
              }}
            />
            {error && <FieldError>{error}</FieldError>}
          </Field>
        )}
        <div>
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <PlusIcon data-icon="inline-start" />
            Add header
          </Button>
        </div>
      </div>
    </Field>
  )
}
