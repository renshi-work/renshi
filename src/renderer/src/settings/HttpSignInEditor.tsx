import { useState } from 'react'
import { PlusIcon, Trash2Icon } from 'lucide-react'
import { findEnvironment } from '../../../shared/core/environments'
import { checkSignInAddress, siteAddress } from '../../../shared/core/http-sign-in'
import type { Settings } from '../../../shared/app-settings'
import type { HttpSignIn, ProjectEnvironment } from '../../../shared/core/projects'
import { Button } from '@renshi/design/components/button'
import { Field, FieldError } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { VariableSelect, type AvailableVariable } from '@/settings/VariableSelect'
import { applySettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'

/**
 * An environment's HTTP sign-ins: a site (or page) address, then the variables holding its
 * username and password. "New variable" declares one in the environment and opens its cell on the
 * Variables tab for the value.
 */
export function HttpSignInEditor({
  cwd,
  environment,
  variables,
  apply,
  onVariableCreated
}: {
  cwd: string
  environment: ProjectEnvironment
  /** Every variable the environment's sessions get. */
  variables: AvailableVariable[]
  /** Applies a change in main (rejects when refused: the card shows why). */
  apply: (action: Parameters<typeof applySettings>[0]) => Promise<Settings>
  /** A variable was declared in the environment; its value is still to be typed (on the Variables tab). */
  onVariableCreated: (key: string) => void
}) {
  const signIns = environment.httpSignIns ?? []
  const target = { project: cwd, environment: environment.id }
  const edit = (id: string, fields: Partial<Pick<HttpSignIn, 'address' | 'username' | 'password'>>) =>
    apply({ type: 'sign-in.edit', ...target, id, ...fields })
  const add = () => {
    const site = environment.url ? checkSignInAddress(environment.url) : null
    void edit(crypto.randomUUID(), { address: site?.ok ? site.origin : '' }).catch(() => {})
  }
  // Main picks a free HTTP_USERNAME / HTTP_PASSWORD in the environment; its cell opens for the value.
  const create = (signIn: HttpSignIn, field: 'username' | 'password') =>
    void apply({ type: 'sign-in.edit', ...target, id: signIn.id, declare: field })
      .then((settings) => {
        const saved = findEnvironment(settings.projects[cwd], environment.id)?.httpSignIns?.find((s) => s.id === signIn.id)
        if (saved?.[field]) onVariableCreated(saved[field])
      })
      .catch(() => {})

  return (
    <div className="flex flex-col gap-3">
      {signIns.map((signIn) => (
        <div key={signIn.id} className="grid grid-cols-2 items-start gap-2">
          <div className="col-span-2 flex items-start gap-2">
            {/* A refused address shows under its field, not at the card's end. */}
            <AddressInput key={signIn.address} value={signIn.address} onCommit={(address) => applySettings({ type: 'sign-in.edit', ...target, id: signIn.id, address })} />
            <Button variant="ghost" size="icon-sm" aria-label="Remove sign-in" onClick={() => void apply({ type: 'sign-in.remove', ...target, id: signIn.id }).catch(() => {})}>
              <Trash2Icon />
            </Button>
          </div>
          <VariableSelect
            label="Username"
            value={signIn.username}
            variables={variables}
            onChange={(username) => void edit(signIn.id, { username }).catch(() => {})}
            onCreate={() => create(signIn, 'username')}
          />
          <VariableSelect
            label="Password"
            value={signIn.password}
            variables={variables}
            onChange={(password) => void edit(signIn.id, { password }).catch(() => {})}
            onCreate={() => create(signIn, 'password')}
          />
        </div>
      ))}
      <div>
        <Button variant="outline" size="sm" onClick={add}>
          <PlusIcon data-icon="inline-start" />
          Add sign-in
        </Button>
      </div>
    </div>
  )
}

/** The site or page address, normalized when it is saved; an invalid one says why and is not saved. */
function AddressInput({ value, onCommit }: { value: string; onCommit: (address: string) => Promise<unknown> }) {
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)
  const commit = () => {
    const site = checkSignInAddress(draft)
    if (!site.ok) return setError(draft.trim() ? site.message : null)
    setError(null)
    if (siteAddress(site) !== value) onCommit(siteAddress(site)).catch((err) => setError(errorMessage(err)))
    else setDraft(value)
  }
  return (
    <Field data-invalid={!!error || undefined} className="flex-1">
      <Input
        aria-label="Site address"
        aria-invalid={!!error}
        className="font-mono text-xs"
        placeholder="https://staging.example.com"
        spellCheck={false}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {error && <FieldError>{error}</FieldError>}
    </Field>
  )
}
