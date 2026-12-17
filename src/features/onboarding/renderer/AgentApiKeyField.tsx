import { useState } from 'react'
import { CONNECTIONS } from '../../agents/shared'
import type { ProviderId } from '../../../shared/core/agents'
import { Button } from '@renshi/design/components/button'
import { Field, FieldError, FieldLabel } from '@renshi/design/components/field'
import { Input } from '@renshi/design/components/input'
import { applySettings } from '@/hooks/use-settings'
import { refreshSystemChecks } from './use-system-checks'
import { errorMessage } from '@/lib/errors'
import { settingsClient } from '@/lib/clients'
import { ConnectionNotice } from '../../agents/renderer'

/**
 * Connects an agent with an API key, in place (the same connection as Settings → Agents → API
 * key): the key goes to the keychain, the connection switches to it, and the checks run again.
 * `attention`: the agent's status says the key is not the one it uses (DeepSeek's own saved key wins).
 */
export function AgentApiKeyField({ provider, attention }: { provider: ProviderId; attention?: string }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const def = CONNECTIONS[provider].find((c) => c.id === 'api-key')
  const field = def?.fields.find((f) => f.key === 'apiKey')
  if (!def || !field) return null
  const id = `api-key-${provider}`

  const save = async () => {
    if (!key.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await settingsClient.setAgentSecret(provider, def.id, field.key, key.trim())
      await applySettings({ type: 'agent-connection', provider, method: def.id })
      setKey('')
      await refreshSystemChecks()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <Field data-invalid={!!error || undefined}>
        <FieldLabel htmlFor={id} variant="option">
          <span className="text-xs text-muted-foreground">Or use an API key</span>
        </FieldLabel>
        <div className="flex gap-2">
          <Input
            id={id}
            type="password"
            autoComplete="off"
            autoFocus
            variant="mono"
            placeholder={field.placeholder}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-invalid={!!error || undefined}
          />
          <Button type="submit" disabled={!key.trim() || busy}>
            Save
          </Button>
        </div>
        {error && <FieldError>{error}</FieldError>}
        {attention && <ConnectionNotice provider={provider} text={attention} />}
      </Field>
    </form>
  )
}
