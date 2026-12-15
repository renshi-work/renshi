import { useEffect, useState } from 'react'
import { BookOpenIcon, DownloadIcon, FolderOpenIcon, PlusIcon, RefreshCwIcon, SquareTerminalIcon } from 'lucide-react'
import type { ProviderId } from '../../../shared/core/agents'
import type { ProviderStatus } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { Input } from '@renshi/design/components/input'
import { Spinner } from '@renshi/design/components/spinner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@renshi/design/components/tabs'
import { AddAgentMenu } from './AddAgentMenu'
import { AgentAuthentication } from './AgentAuthentication'
import { AgentBetaBadge } from './AgentBetaBadge'
import { OutdatedDetail, UpdateAgentButton, useOutdatedAgent } from './OutdatedAgent'
import { useCheckAgain } from './use-providers'
import { SettingRow } from '@/settings/SettingRow'
import { SettingRows, SettingsPage } from '@/settings/SettingsPage'
import { StatusDot, type DotStatus } from '@/components/StatusDot'
import { applySettings, useSettings } from '@/hooks/use-settings'
import { errorMessage } from '@/lib/errors'
import { agentList, agentSetUp, agentTabOrder, INSTALL_DOCS, outdatedTitle, providerName, providerUsable } from '../shared'
import { settingsClient, systemClient } from '@/lib/clients'
import { report } from '@/lib/report'

/** Each agent's tab; `config`: the CLI's own settings file, opened from its row (DeepSeek's profile files are not offered). */
const AGENTS: Array<{ id: ProviderId; config?: { target: 'claude-config' | 'codex-config' | 'copilot-config'; path: string; label: string } }> = [
  {
    id: 'claude',
    config: { target: 'claude-config', path: '~/.claude/settings.json', label: 'Claude Code settings' }
  },
  {
    id: 'codex',
    config: { target: 'codex-config', path: '~/.codex/config.toml', label: 'Codex config' }
  },
  {
    id: 'copilot',
    config: { target: 'copilot-config', path: '~/.copilot/mcp-config.json', label: 'Copilot MCP servers' }
  },
  { id: 'deepseek' }
]

export function AgentsSettings({
  providers,
  onRefreshProviders,
  target
}: {
  providers: ProviderStatus[]
  onRefreshProviders: () => Promise<void>
  /** `agent:<id>` (a link from the agent's settings tools) opens that agent's tab at its sign-in and API keys. */
  target?: { id: string; nonce: number }
}) {
  const settings = useSettings()
  const [tab, setTab] = useState<ProviderId>()
  // Agents shown on this visit whether set up or not: added with the +, opened by a link, or selected (so a tab never
  // disappears under the user, say when they remove its key). Leaving the page forgets them.
  const [pinned, setPinned] = useState<ProviderId[]>([])
  const show = (id: ProviderId) => {
    setPinned((list) => (list.includes(id) ? list : [...list, id]))
    setTab(id)
  }

  const loaded = providers.length > 0
  const visible = AGENTS.filter((a) => pinned.includes(a.id) || agentSetUp(providers, settings.connections, a.id)).map((a) => a.id)
  // Tabs keep their place during the visit and a new one goes at the end (from the first statuses on, so the agents
  // set up start in their usual order).
  const [order, setOrder] = useState<ProviderId[]>([])
  const nextOrder = loaded ? agentTabOrder(order, visible) : visible
  if (loaded && nextOrder.join() !== order.join()) setOrder(nextOrder)
  const shown = nextOrder.map((id) => AGENTS.find((a) => a.id === id)!)
  const hidden = AGENTS.filter((a) => !shown.includes(a)).map((a) => a.id)
  // A link opens its agent's tab (each new link once); with nothing picked yet, the first agent set up opens. Either
  // is then kept like a picked one.
  const [seenTarget, setSeenTarget] = useState<typeof target>()
  const link = AGENTS.find((a) => target?.id === `agent:${a.id}`)?.id
  if (target !== seenTarget) {
    setSeenTarget(target)
    if (link) show(link)
  } else if (!tab && loaded && shown.length > 0) show(shown[0].id)
  const selected = shown.find((a) => a.id === tab)?.id

  // Once the linked tab shows (statuses may still be loading), bring its Authentication section into view like any linked row.
  useEffect(() => {
    if (!link || !loaded) return
    const frame = requestAnimationFrame(() => {
      const section = document.getElementById('setting-agent-status')
      if (!section) return
      section.scrollIntoView({ block: 'start', behavior: 'smooth' })
      section.classList.add('bg-accent')
      setTimeout(() => section.classList.remove('bg-accent'), 1200)
    })
    return () => cancelAnimationFrame(frame)
  }, [target, link, loaded])

  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState('')
  const checkAgain = () => {
    setChecking(true)
    setCheckError('')
    onRefreshProviders()
      .catch((err) => setCheckError(errorMessage(err)))
      .finally(() => setChecking(false))
  }

  return (
    <SettingsPage
      title="Agents"
      description={`Chats run on ${agentList()} as installed on this computer, with your settings and MCP servers. Choose how each one signs in and which models it offers.`}
    >
      {!loaded ? (
        <Empty className="py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">{checking || !checkError ? <Spinner /> : <SquareTerminalIcon />}</EmptyMedia>
            <EmptyTitle>{checkError ? 'Could not check the agents' : 'Checking the agents…'}</EmptyTitle>
            {checkError && <EmptyDescription>{checkError}</EmptyDescription>}
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" disabled={checking} onClick={checkAgain}>
              <RefreshCwIcon data-icon="inline-start" />
              Check again
            </Button>
          </EmptyContent>
        </Empty>
      ) : selected ? (
        <Tabs value={selected} onValueChange={(v) => show(v as ProviderId)} className="gap-0 pt-2">
          <div className="flex items-center gap-1">
            <TabsList variant="line">
              {shown.map((a) => (
                <TabsTrigger key={a.id} value={a.id}>
                  <StatusDot status={tabDot(providers, a.id)} />
                  {providerName(a.id)}
                  <AgentBetaBadge provider={a.id} />
                </TabsTrigger>
              ))}
            </TabsList>
            {hidden.length > 0 && (
              <AddAgentMenu agents={hidden} onAdd={show}>
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Add agent">
                  <PlusIcon />
                </Button>
              </AddAgentMenu>
            )}
          </div>
          {shown.map((a) => (
            <TabsContent key={a.id} value={a.id}>
              <AgentPanel
                agent={a}
                status={providers.find((p) => p.id === a.id)}
                usable={providerUsable(providers, a.id)}
                onRefresh={onRefreshProviders}
              />
            </TabsContent>
          ))}
        </Tabs>
      ) : (
        <Empty className="py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SquareTerminalIcon />
            </EmptyMedia>
            <EmptyTitle>No agent set up yet</EmptyTitle>
            <EmptyDescription>Add {agentList()}, then install it or sign in here.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <AddAgentMenu agents={hidden} onAdd={show}>
              <Button size="sm">
                <PlusIcon data-icon="inline-start" />
                Add agent
              </Button>
            </AddAgentMenu>
          </EmptyContent>
        </Empty>
      )}
    </SettingsPage>
  )
}

/** A tab's dot: amber for an agent to see to (too old for Renshi, or signed in otherwise than set up here). */
function tabDot(providers: ProviderStatus[], id: ProviderId): DotStatus {
  const status = providers.find((p) => p.id === id)
  if (status?.outdated || (status?.attention && providerUsable(providers, id))) return 'warning'
  return providerUsable(providers, id) ? 'ok' : 'off'
}

function AgentPanel({
  agent,
  status,
  usable,
  onRefresh
}: {
  agent: (typeof AGENTS)[number]
  status?: ProviderStatus
  usable: boolean
  onRefresh: () => Promise<void>
}) {
  const settings = useSettings()
  const override = settings.executables[agent.id] ?? ''
  const [draft, setDraft] = useState(override)
  // Follow the saved value when it changes elsewhere (Browse…, Use detected, a reset).
  const [synced, setSynced] = useState(override)
  if (synced !== override) {
    setSynced(override)
    setDraft(override)
  }
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [pathError, setPathError] = useState('')

  const refresh = async () => {
    setRefreshing(true)
    await onRefresh().finally(() => setRefreshing(false))
  }
  const setExecutable = (path: string) => {
    setDraft(path)
    if (path === override) return
    setPathError('')
    // Re-detect once main has it.
    applySettings({ type: 'executable', tool: agent.id, path })
      .then(() => refresh())
      .catch((err) => setPathError(errorMessage(err)))
  }
  const outdated = useOutdatedAgent(agent.id)
  // Back from the terminal that updated it.
  const { checking } = useCheckAgain(!!outdated)
  const busy = refreshing || checking
  const run = (fn: () => Promise<void>) => () => {
    setError('')
    fn().catch((err) => setError(errorMessage(err)))
  }

  return (
    <SettingRows>
      {status && (!status.installed || status.outdated) ? (
        <Empty id="setting-agent-status" className="scroll-mt-6 py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SquareTerminalIcon />
            </EmptyMedia>
            <EmptyTitle>
              {outdated ? outdatedTitle(agent.id, outdated.outdated) : `${providerName(agent.id)} is not installed`}
            </EmptyTitle>
            <EmptyDescription>{outdated ? <OutdatedDetail status={outdated} /> : status.detail}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            {outdated ? (
              <UpdateAgentButton status={outdated} onError={setError} />
            ) : (
              <Button size="sm" onClick={run(() => settingsClient.installAgent(agent.id))}>
                <DownloadIcon data-icon="inline-start" />
                Install {providerName(agent.id)}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void refresh()}>
              {busy ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
              Check again
            </Button>
            <Button variant="ghost" size="sm" onClick={() => report(systemClient.openExternal(INSTALL_DOCS[agent.id]), 'Could not open the link')}>
              <BookOpenIcon data-icon="inline-start" />
              Installation guide
            </Button>
          </EmptyContent>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </Empty>
      ) : (
        <AgentAuthentication provider={agent.id} status={status} usable={usable} refreshing={refreshing} onRefresh={refresh} />
      )}
      <SettingRow
        id="agent-executable"
        stacked
        label="Executable path"
        description={`Leave empty to use the ${providerName(agent.id)} found on your login shell's PATH, or point to another install.`}
      >
        <div className="flex gap-2">
          <Input
            className="flex-1 font-mono text-xs"
            spellCheck={false}
            placeholder={(!override && status?.path) || 'Not found on PATH'}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => setExecutable(draft.trim())}
            onKeyDown={(e) => e.key === 'Enter' && setExecutable(draft.trim())}
          />
          <Button
            variant="outline"
            onClick={async () => {
              const path = await systemClient.pickFile()
              if (path) setExecutable(path)
            }}
          >
            Browse…
          </Button>
          {override && (
            <Button variant="ghost" onClick={() => setExecutable('')}>
              Use detected
            </Button>
          )}
        </div>
        {pathError && <p className="text-sm text-destructive">{pathError}</p>}
      </SettingRow>
      {agent.config && (
        <SettingRow
          id="agent-config"
          label={agent.config.label}
          description={
            <>
              <span className="font-mono text-xs">{agent.config.path}</span>
              <span className="block">MCP servers, connectors and permissions set there also apply in this app.</span>
            </>
          }
        >
          <Button variant="outline" size="sm" onClick={run(() => settingsClient.openTarget(agent.config!.target))}>
            <FolderOpenIcon data-icon="inline-start" />
            Open
          </Button>
        </SettingRow>
      )}
    </SettingRows>
  )
}
