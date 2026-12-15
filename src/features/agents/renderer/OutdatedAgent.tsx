import { useState } from 'react'
import { ArrowUpRightIcon, DownloadIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { settingsClient, systemClient } from '@/lib/clients'
import { errorMessage } from '@/lib/errors'
import { report } from '@/lib/report'
import { UpdateRenshiButton, updateStatusLine, useUpdateState } from '../../updates/renderer'
import { NODE_DOWNLOAD, outdatedTitle, type AgentOutdated, type ProviderStatus } from '../shared'
import { useCheckAgain, useProviders } from './use-providers'
import type { ProviderId } from '../../../shared/core/agents'

type Outdated = ProviderStatus & { outdated: AgentOutdated }

/** What updates an agent that cannot run: the agent (in a terminal), its Node.js or Renshi. `onError`: the terminal did not open. */
export function UpdateAgentButton({
  status,
  variant,
  onError
}: {
  status: Outdated
  variant?: 'outline'
  onError: (error: string) => void
}) {
  switch (status.outdated) {
    case 'agent':
      return (
        <Button variant={variant} size="sm" onClick={() => settingsClient.installAgent(status.id).catch((err) => onError(errorMessage(err)))}>
          <DownloadIcon data-icon="inline-start" />
          Update
        </Button>
      )
    case 'node':
      return (
        <Button variant={variant} size="sm" onClick={() => report(systemClient.openExternal(NODE_DOWNLOAD), 'Could not open the link')}>
          Get Node.js
          <ArrowUpRightIcon data-icon="inline-end" />
        </Button>
      )
    case 'renshi':
      return <UpdateRenshiButton />
  }
}

/** What is installed and what is needed; for a Renshi too old, also where its own update stands. */
export function OutdatedDetail({ status }: { status: Outdated }) {
  const update = useUpdateState()
  const line = status.outdated === 'renshi' && update && updateStatusLine(update)
  return <span>{line ? `${status.detail} ${line}` : status.detail}</span>
}

/** The agent's status while it cannot run until an update. */
export function useOutdatedAgent(provider: ProviderId): Outdated | undefined {
  return useProviders().find((p): p is Outdated => p.id === provider && !!p.outdated)
}

/** Above the composer of a chat whose agent is `outdated`: what is installed and needed, and what to do. It goes once a check finds it updated. */
export function OutdatedAgentCard({ status, active }: { status: Outdated; active: boolean }) {
  const [error, setError] = useState('')
  const { checking, checkAgain } = useCheckAgain(active)
  return (
    <Alert>
      <TriangleAlertIcon />
      <AlertTitle>{outdatedTitle(status.id, status.outdated)}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <OutdatedDetail status={status} />
        <span className="flex items-center gap-1.5 text-foreground">
          <UpdateAgentButton status={status} variant="outline" onError={setError} />
          <Button variant="ghost" size="sm" disabled={checking} onClick={checkAgain}>
            {checking ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
            Check again
          </Button>
        </span>
        {error && <span className="text-destructive">{error}</span>}
      </AlertDescription>
    </Alert>
  )
}
