import { useState, type ReactNode } from 'react'
import { ArrowUpRightIcon, DownloadIcon, LogInIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react'
import { Alert, AlertDescription } from '@renshi/design/components/alert'
import { Button } from '@renshi/design/components/button'
import { Field, FieldContent, FieldDescription, FieldTitle } from '@renshi/design/components/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@renshi/design/components/select'
import { Spinner } from '@renshi/design/components/spinner'
import { settingsClient } from '@/lib/clients'
import { errorMessage } from '@/lib/errors'
import type { CodexWorkspaces } from '../shared'
import { agentsClient } from './client'
import { workspaceName } from './use-codex-workspaces'

/** What a switch under way waits for, in words; nothing while Codex makes it (the field itself shows that). */
export function switchLine(state: CodexWorkspaces): string | undefined {
  const { change } = state
  const name = workspaceName(state, change?.to) ?? 'the workspace'
  switch (change?.step) {
    case 'waiting':
      return `Switching to ${name} when ${(change.turns ?? 1) === 1 ? '1 Codex chat finishes its turn' : `${change.turns} Codex chats finish their turns`}.`
    case 'sign-in':
      return `${name} asks you to sign in. Finish in your browser, then come back here.`
    case 'switching':
    case undefined:
      return undefined
  }
}

/** A failed switch, with where Codex is now and why, in Codex's words. */
export function failedLine(state: CodexWorkspaces): string | undefined {
  if (!state.failed) return undefined
  const still = workspaceName(state, state.current)
  return `Could not switch to ${workspaceName(state, state.failed.to) ?? 'the workspace'}.${still ? ` Codex is still on ${still}.` : ''}`
}

/**
 * Settings → Agents → Codex: the ChatGPT workspace Codex runs in, picked among the account's (shown only when there are
 * several), and how a switch goes. Main makes the switch (main/codex-workspaces): this only says where it stands.
 */
export function CodexWorkspace({ state }: { state: CodexWorkspaces }) {
  const [error, setError] = useState('')
  const run = (work: () => Promise<void>) => () => {
    setError('')
    work().catch((err) => setError(errorMessage(err)))
  }
  const pick = (id: string) => run(() => agentsClient.switchCodexWorkspace(id))()
  const { workspaces, current, change, failed, needsVersion } = state
  const waits = switchLine(state)
  const several = workspaces.length > 1
  if (!several && !needsVersion) return null

  return (
    <>
      {several && (
        <Field orientation="horizontal">
          <FieldContent>
            <FieldTitle>Workspace</FieldTitle>
            <FieldDescription>Also changes the workspace Codex uses in your terminal.</FieldDescription>
          </FieldContent>
          <Select value={(change?.step === 'switching' ? change.to : current) ?? ''} onValueChange={pick} disabled={!!change}>
            <SelectTrigger className="w-56" aria-label="Codex workspace">
              <span className="flex min-w-0 items-center gap-2">
                {change?.step === 'switching' && <Spinner />}
                <SelectValue placeholder="Choose a workspace" />
              </span>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {workspaces.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      )}
      {waits && (
        <Notice icon={<Spinner />} text={waits}>
          {change?.step === 'sign-in' && (
            <Button variant="outline" size="sm" onClick={run(() => agentsClient.openCodexSignIn())}>
              Open browser again
              <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
          )}
          <Button variant={change?.step === 'sign-in' ? 'ghost' : 'outline'} size="sm" onClick={run(() => agentsClient.cancelCodexWorkspaceSwitch())}>
            Cancel
          </Button>
        </Notice>
      )}
      {!change && failed && (
        <Notice icon={<TriangleAlertIcon />} text={failedLine(state)!} detail={failed.reason}>
          <Button variant="outline" size="sm" onClick={() => pick(failed.to)}>
            <RefreshCwIcon data-icon="inline-start" />
            Try again
          </Button>
          <Button variant="ghost" size="sm" onClick={run(() => settingsClient.signInAgent('codex'))}>
            <LogInIcon data-icon="inline-start" />
            Run codex login
          </Button>
        </Notice>
      )}
      {needsVersion && (
        <Notice icon={<TriangleAlertIcon />} text={`To choose a workspace here, update Codex to ${needsVersion.replace(/\.0$/, '')} or newer.`}>
          <Button variant="outline" size="sm" onClick={run(() => settingsClient.installAgent('codex'))}>
            <DownloadIcon data-icon="inline-start" />
            Update Codex
          </Button>
        </Notice>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </>
  )
}

function Notice({ icon, text, detail, children }: { icon: ReactNode; text: string; detail?: string; children: ReactNode }) {
  return (
    <Alert>
      {icon}
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>{text}</span>
        {detail && <span className="wrap-anywhere">{detail}</span>}
        <span className="flex items-center gap-1.5 text-foreground">{children}</span>
      </AlertDescription>
    </Alert>
  )
}
