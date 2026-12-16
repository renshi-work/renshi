import { useState, type ReactNode } from 'react'
import { CircleAlertIcon, CircleCheckIcon, CircleIcon, ExternalLinkIcon } from 'lucide-react'
import { agentList, CONNECTIONS, NODE_DOWNLOAD } from '../../agents/shared'
import { AgentBetaBadge } from '../../agents/renderer'
import { UpdateRenshiButton } from '../../updates/renderer'
import type { ProviderId } from '../../../shared/core/agents'
import type { ProviderStatus } from '../../agents/shared'
import type { SystemChecks } from '../shared'
import { Badge } from '@renshi/design/components/badge'
import { Button } from '@renshi/design/components/button'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@renshi/design/components/item'
import { AgentApiKeyField } from './AgentApiKeyField'
import { CopyField } from '@/components/CopyField'
import { agentReady } from './checks'
import { errorMessage } from '@/lib/errors'
import { providerName, providerUsable } from '../../agents/shared'
import { projectsClient, settingsClient, systemClient } from '@/lib/clients'
import { report } from '@/lib/report'

/** Agents whose install command is npm's (`installCommand` in main/platform.ts), so they need Node.js first. */
const INSTALLS_WITH_NPM: Record<ProviderId, boolean> = { claude: false, codex: true, copilot: true, deepseek: true }

/**
 * What Renshi needs on this computer, one row each: git, an agent (Claude Code, Codex, Copilot or DeepSeek) and,
 * optional, the GitHub CLI. Installs and sign-ins run in a terminal; the checks run again when
 * the window regains focus. `gate` (the dialog shown when something broke later) shows only
 * what is missing.
 */
export function ComputerChecks({ checks, gate = false, onGitSettings }: { checks: SystemChecks; gate?: boolean; onGitSettings?: () => void }) {
  const oneAgent = agentReady(checks)
  return (
    <ItemGroup className="gap-1">
      {(!gate || !checks.git.ok) && (
        <Row
          ok={checks.git.ok}
          title="Git"
          status={
            checks.git.ok
              ? (checks.git.version ?? 'Installed')
              : checks.git.missingOverride
                ? `No executable at ${checks.git.missingOverride}`
                : 'Not installed'
          }
          action={
            checks.git.missingOverride && onGitSettings ? (
              <Button variant="outline" size="sm" onClick={onGitSettings}>
                Change path
              </Button>
            ) : (
              !checks.git.ok && <InstallButton command={checks.git.install} run={() => settingsClient.installTool('git')} />
            )
          }
        />
      )}
      {(!gate || !oneAgent) && (
        <>
          <Row ok={oneAgent} title="Agent" status={agentList()} />
          {checks.agents.map((agent) => (
            <AgentRow key={agent.id} agent={agent} checks={checks} quiet={oneAgent && !providerUsable(checks.agents, agent.id)} />
          ))}
        </>
      )}
      {!gate && (
        <Row
          ok={!!checks.gh.user}
          optional
          title="GitHub CLI"
          status={!checks.gh.installed ? 'Not installed' : checks.gh.user ? checks.gh.user : 'Not signed in'}
          action={
            !checks.gh.installed ? (
              <InstallButton command={checks.gh.install} run={() => settingsClient.installTool('gh')} />
            ) : (
              !checks.gh.user && (
                <Button variant="outline" size="sm" onClick={() => report(projectsClient.signInGithub(), 'Could not start the GitHub sign-in')}>
                  Sign in
                </Button>
              )
            )
          }
        />
      )}
    </ItemGroup>
  )
}

function AgentRow({ agent, checks, quiet }: { agent: ProviderStatus; checks: SystemChecks; quiet: boolean }) {
  const [keyOpen, setKeyOpen] = useState(false)
  const connected = providerUsable(checks.agents, agent.id)
  const needsNode = INSTALLS_WITH_NPM[agent.id] && !agent.installed && !checks.node
  const takesApiKey = CONNECTIONS[agent.id].some((c) => c.id === 'api-key')
  const variant = quiet ? 'link' : 'outline'
  // Installed but too old, or on a Node.js too old for it: its detail says which, and the action fixes that.
  const outdated = agent.installed && agent.outdated
  const oldNode = outdated === 'node'
  const status = connected || outdated ? agent.detail : agent.installed ? 'Not signed in' : needsNode ? 'Needs Node.js, which is not installed' : 'Not installed'
  return (
    <Row
      nested
      ok={connected}
      warn={!connected && agent.installed}
      title={providerName(agent.id)}
      badge={<AgentBetaBadge provider={agent.id} />}
      status={status}
      action={
        connected ? null : needsNode || oldNode ? (
          <Button variant={variant} size="sm" onClick={() => report(systemClient.openExternal(NODE_DOWNLOAD), 'Could not open the link')}>
            Get Node.js
            <ExternalLinkIcon data-icon="inline-end" />
          </Button>
        ) : outdated === 'renshi' ? (
          <UpdateRenshiButton />
        ) : outdated ? (
          <InstallButton label="Update" command={agent.updateCommand ?? checks.install[agent.id]} variant={variant} run={() => settingsClient.installAgent(agent.id)} />
        ) : agent.installed ? (
          <SignInButton provider={agent.id} variant={variant} />
        ) : (
          <InstallButton command={checks.install[agent.id]} variant={variant} run={() => settingsClient.installAgent(agent.id)} />
        )
      }
    >
      {/* Kept open after saving while the agent uses another key than the one just saved (`attention`). */}
      {((!connected && agent.installed && !outdated && !quiet) || (keyOpen && agent.attention)) && takesApiKey && (
        <div className="pt-1">
          {keyOpen ? (
            <AgentApiKeyField provider={agent.id} attention={agent.connection === 'api-key' ? agent.attention : undefined} />
          ) : (
            <Button variant="link" size="inline-xs" onClick={() => setKeyOpen(true)}>
              <span className="text-muted-foreground">or use an API key</span>
            </Button>
          )}
        </div>
      )}
    </Row>
  )
}

function SignInButton({ provider, variant }: { provider: ProviderId; variant: 'outline' | 'link' }) {
  return (
    <Button variant={variant} size="sm" onClick={() => report(settingsClient.signInAgent(provider), 'Could not start the sign-in')}>
      Sign in
    </Button>
  )
}

/** Runs the install command in a terminal; where it cannot (Linux needs sudo), shows it to copy. */
function InstallButton({
  command,
  run,
  variant = 'outline',
  label = 'Install'
}: {
  command: string
  run: () => Promise<void>
  variant?: 'outline' | 'link'
  label?: string
}) {
  const [error, setError] = useState('')
  if (error) return <CopyField label="Run in a terminal" value={command} />
  return (
    <Button variant={variant} size="sm" onClick={() => run().catch((err) => setError(errorMessage(err)))}>
      {label}
    </Button>
  )
}

function Row({
  ok,
  warn,
  title,
  status,
  optional,
  badge,
  nested,
  action,
  children
}: {
  ok: boolean
  warn?: boolean
  title: string
  status: string
  optional?: boolean
  /** A pill after the title (an agent's Beta). */
  badge?: ReactNode
  nested?: boolean
  action?: ReactNode
  children?: ReactNode
}) {
  return (
    <Item size="sm" className={nested ? 'items-start pl-10' : 'items-start'}>
      <ItemMedia variant="icon">
        {ok ? (
          <CircleCheckIcon className="text-success" />
        ) : warn ? (
          <CircleAlertIcon className="text-warning" />
        ) : (
          <CircleIcon className="text-muted-foreground" />
        )}
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle>
          {title}
          {badge}
          {optional && <Badge variant="secondary">Optional</Badge>}
        </ItemTitle>
        <ItemDescription className="truncate">{status}</ItemDescription>
        {children}
      </ItemContent>
      {action && <ItemActions>{action}</ItemActions>}
    </Item>
  )
}
