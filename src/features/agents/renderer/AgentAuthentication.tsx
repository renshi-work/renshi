import { useEffect, useState, type ComponentType } from 'react'
import { ArrowUpRightIcon, CloudIcon, KeyRoundIcon, LogInIcon, RefreshCwIcon, Settings2Icon, SquareTerminalIcon } from 'lucide-react'
import { ACCOUNT_WORKSPACES, activeConnection, CONNECTIONS, customModels, type ConnectionDef } from '../shared'
import type { ProviderId } from '../../../shared/core/agents'
import type { AgentAction, ProviderStatus } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldTitle } from '@renshi/design/components/field'
import { RadioGroup, RadioGroupItem } from '@renshi/design/components/radio-group'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { Spinner } from '@renshi/design/components/spinner'
import { DraftInput } from '@/settings/DraftInput'
import { ModelListEditor } from './ModelListEditor'
import { SecretInput } from '@/settings/SecretInput'
import { CodexWorkspace } from './CodexWorkspace'
import { ConnectionNotice } from './ConnectionNotice'
import { refreshWorkspaces, useCodexWorkspaces, workspaceName } from './use-codex-workspaces'
import { StatusDot } from '@/components/StatusDot'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { CLAUDE_ALIAS_MODELS, providerName } from '../shared'
import { cn } from '@/lib/utils'
import { settingsClient, systemClient } from '@/lib/clients'
import { report } from '@/lib/report'
import { BringOverFromVqa, EnterAgainBadge, useEnterAgain } from '../../vqa-import/renderer'

type Kind = ConnectionDef['kind']

const KINDS: Array<{ kind: Kind; icon: ComponentType<{ className?: string }> }> = [
  { kind: 'cli', icon: SquareTerminalIcon },
  { kind: 'api-key', icon: KeyRoundIcon },
  { kind: 'provider', icon: CloudIcon }
]

/** One card per way the agent can connect (Copilot only has its own sign-in). */
const CARDS: Record<ProviderId, Partial<Record<Kind, { title: string; hint: string }>>> = {
  claude: {
    cli: { title: 'Claude account', hint: 'Pro, Max or Console login' },
    'api-key': { title: 'API key', hint: 'Anthropic API' },
    provider: { title: 'Other provider', hint: 'Bedrock, Vertex AI, gateways…' }
  },
  codex: {
    cli: { title: 'Codex sign-in', hint: 'ChatGPT plan or codex login' },
    'api-key': { title: 'API key', hint: 'OpenAI API' },
    provider: { title: 'Other provider', hint: 'Azure, Groq, Ollama, gateways…' }
  },
  copilot: {
    cli: { title: 'Copilot sign-in', hint: 'Pro, Pro+, Business or Enterprise seat' }
  },
  deepseek: {
    cli: { title: 'DeepSeek sign-in', hint: 'DeepSeek account, or a key saved in DeepSeek' },
    'api-key': { title: 'API key', hint: 'DeepSeek API' }
  }
}

/**
 * The sign-in button and, when it does not say it all, where the sign-in happens. DeepSeek's CLI has none in the
 * terminal: it opens DeepSeek's own interface in the browser.
 */
const SIGN_IN: Record<ProviderId, { label: string; hint?: string }> = {
  claude: { label: 'Run claude /login' },
  codex: { label: 'Run codex login' },
  copilot: { label: 'Run copilot login' },
  deepseek: {
    label: 'Sign in to DeepSeek',
    hint: 'Opens DeepSeek in your browser: Settings → Account → Sign in, or save an API key under Settings → Models.'
  }
}


/**
 * How an agent reaches its models: its CLI's own login, an API key, or another provider
 * (cloud, gateway, OpenAI-compatible service). Keys go to the keychain, other values to
 * `Settings.connections`; main applies them when it launches the agent.
 */
export function AgentAuthentication({
  provider,
  status,
  usable,
  refreshing,
  onRefresh
}: {
  provider: ProviderId
  status?: ProviderStatus
  usable: boolean
  refreshing: boolean
  onRefresh: () => Promise<void>
}) {
  const settings = useSettings()
  const enterAgain = useEnterAgain()
  const { def, connection } = activeConnection(settings.connections, provider)
  const [advanced, setAdvanced] = useState(false)
  const [error, setError] = useState('')
  const defs = CONNECTIONS[provider]
  const others = defs.filter((d) => d.kind === 'provider')
  const kinds = KINDS.filter(({ kind }) => CARDS[provider][kind] && defs.some((d) => d.kind === kind))

  const run = (fn: () => Promise<void>) => {
    setError('')
    fn().catch((err) => setError(errorMessage(err)))
  }
  /** A change of the connection; the agent is checked again once main has it. */
  const change = (action: Extract<AgentAction, { type: 'agent-connection' | 'agent-models' }>) =>
    run(() => applySettings(action).then(() => onRefresh()))
  const setMethod = (method: string) => change({ type: 'agent-connection', provider, method })
  const setValue = (key: string, value: string) => change({ type: 'agent-connection', provider, method: def.id, values: { [key]: value } })
  const setSecret = (key: string, value: string | null) =>
    settingsClient.setAgentSecret(provider, def.id, key, value).then(() => onRefresh())
  const pickKind = (kind: Kind) => {
    if (kind === def.kind) return
    // Back to the provider set up last time, else the first one.
    const next = defs.find((d) => d.kind === kind && (kind !== 'provider' || connection.values[d.id])) ?? defs.find((d) => d.kind === kind)
    if (next) setMethod(next.id)
  }

  // The status describes the connection main checked, which lags a switch for a moment.
  const current = status?.connection === def.id ? status : undefined
  const account = useCodexWorkspaces()
  // Its own sign-in can be in one of several workspaces (Codex).
  const inWorkspace = ACCOUNT_WORKSPACES[provider] && def.kind === 'cli' && usable
  const switching = inWorkspace && account.change?.step === 'switching'
  const line = switching ? 'Switching…' : !current || refreshing ? 'Checking…' : usable ? 'Connected' : current.detail
  // With a single workspace there is nothing to pick: a fact like the others.
  const only = inWorkspace && account.workspaces.length === 1 ? workspaceName(account, account.current) : undefined
  const facts = [...(current?.facts ?? []), ...(only ? [{ label: 'Workspace', value: only }] : [])]
  const fields = def.fields.filter((f) => advanced || !f.advanced)
  const attention = current?.attention

  // What the notice asks is done in the agent's own interface: look again when the user comes back.
  useEffect(() => {
    if (!attention) return
    const onFocus = () => void onRefresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [attention, onRefresh])
  useEffect(() => refreshWorkspaces(provider), [provider])
  const hasAdvanced = def.fields.some((f) => f.advanced)

  return (
    <div id="setting-agent-status" className="flex scroll-mt-6 flex-col gap-4 py-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">Authentication</h3>
        {hasAdvanced && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Advanced options"
            aria-pressed={advanced}
            title={advanced ? 'Hide advanced options' : 'Show advanced options'}
            className={cn(advanced && 'bg-accent')}
            onClick={() => setAdvanced(!advanced)}
          >
            <Settings2Icon />
          </Button>
        )}
      </div>

      {kinds.length > 1 ? (
        <RadioGroup value={def.kind} onValueChange={(v) => pickKind(v as Kind)} className="grid grid-cols-3 gap-3">
          {kinds.map(({ kind, icon: Icon }) => (
            <FieldLabel key={kind} htmlFor={`${provider}-auth-${kind}`}>
              <Field orientation="horizontal">
                <FieldContent>
                  <Icon className="size-4 text-muted-foreground" />
                  <FieldTitle>{CARDS[provider][kind]?.title}</FieldTitle>
                  <FieldDescription>{CARDS[provider][kind]?.hint}</FieldDescription>
                </FieldContent>
                <RadioGroupItem value={kind} id={`${provider}-auth-${kind}`} />
              </Field>
            </FieldLabel>
          ))}
        </RadioGroup>
      ) : (
        <p className="text-sm text-muted-foreground">{def.description}</p>
      )}

      {def.kind === 'provider' && (
        <Field orientation="horizontal">
          <FieldContent>
            <FieldTitle>Provider</FieldTitle>
          </FieldContent>
          <Select value={def.id} onValueChange={setMethod}>
            <SelectTrigger className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {others.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      )}

      <div className="flex items-center gap-2 text-sm">
        <StatusDot status={!current || refreshing || switching ? 'off' : !usable ? 'error' : attention ? 'warning' : 'ok'} />
        <span className={cn(!usable && 'text-muted-foreground')}>{line}</span>
        <Button variant="ghost" size="sm" className="ml-auto" disabled={refreshing || switching} onClick={() => {
          refreshWorkspaces(provider, true)
          void onRefresh()
        }}>
          {refreshing ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
          Refresh
        </Button>
      </div>

      {inWorkspace && <CodexWorkspace state={account} />}

      {usable && facts.length > 0 && (
        <div className="divide-y overflow-hidden rounded-lg border text-sm">
          {facts.map((f) => (
            <div key={f.label} className="flex">
              <div className="w-40 shrink-0 bg-muted/50 px-3 py-2 text-muted-foreground">{f.label}</div>
              <div className="min-w-0 flex-1 truncate px-3 py-2" title={f.value}>
                {f.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {def.kind !== 'cli' && kinds.length > 1 && <p className="text-sm text-muted-foreground">{def.description}</p>}

      {fields.length > 0 && (
        <FieldGroup className="gap-4">
          {fields.map((field) => {
            const value = connection.values[def.id]?.[field.key] ?? ''
            const saved = !!current?.secrets.includes(`${def.id}:${field.key}`)
            // Saved by vQA, unreadable since the rename (features/vqa-import).
            const again = field.secret && enterAgain.agent(`${provider}:${def.id}:${field.key}`)
            return (
              <Field key={`${def.id}:${field.key}`}>
                <FieldTitle>
                  {field.label}
                  {field.optional && <span className="font-normal text-muted-foreground">Optional</span>}
                  {again && <EnterAgainBadge />}
                </FieldTitle>
                {field.secret ? (
                  <SecretInput
                    saved={saved}
                    label={field.label}
                    placeholder={field.placeholder ?? ''}
                    className="w-auto flex-1"
                    onSave={(secret) => setSecret(field.key, secret)}
                    onRemove={field.optional ? () => setSecret(field.key, null) : undefined}
                    extra={again && <BringOverFromVqa onBrought={onRefresh} />}
                  />
                ) : (
                  <DraftInput
                    key={value}
                    aria-label={field.label}
                    className="w-full"
                    value={value}
                    placeholder={field.placeholder ?? ''}
                    onCommit={(v) => setValue(field.key, v)}
                  />
                )}
                {field.secret && !field.optional && attention && <ConnectionNotice provider={provider} text={attention} />}
              </Field>
            )
          })}
        </FieldGroup>
      )}

      {def.models === 'aliases' && (
        <p className="text-sm text-muted-foreground">
          Sessions pick {CLAUDE_ALIAS_MODELS.map((m) => m.label).join(', ')}: {def.label} runs Claude Code’s default version of each
          {hasAdvanced && ', unless you pin a model id in the advanced options'}.
        </p>
      )}

      {(def.models === 'custom' || def.models === 'catalog+custom') && (
        <Field>
          <FieldTitle>Models</FieldTitle>
          <FieldDescription>
            {def.models === 'custom'
              ? `The models sessions can pick, as ${def.label} names them.`
              : `Offered next to the ${providerName(provider)} models. Add the ids this provider names differently.`}
          </FieldDescription>
          <ModelListEditor
            models={customModels(connection, def)}
            placeholder={def.defaultModels?.[0] ?? (def.id === 'azure' ? 'my-deployment' : 'provider/model-id')}
            onChange={(models) => change({ type: 'agent-models', provider, method: def.id, models })}
          />
        </Field>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      {(def.keyUrl || def.kind === 'cli') && (
        <div className="flex items-center gap-2">
          {def.kind === 'cli' && (
            <Button variant="outline" size="sm" onClick={() => run(() => settingsClient.signInAgent(provider))}>
              <LogInIcon data-icon="inline-start" />
              {SIGN_IN[provider].label}
            </Button>
          )}
          {def.kind === 'cli' && SIGN_IN[provider].hint && <p className="text-sm text-muted-foreground">{SIGN_IN[provider].hint}</p>}
          {def.keyUrl && (
            <Button variant="outline" size="sm" onClick={() => report(systemClient.openExternal(def.keyUrl!), 'Could not open the link')}>
              Get key
              <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
