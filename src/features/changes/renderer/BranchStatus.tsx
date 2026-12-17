import {
  ArrowUpRightIcon,
  BotIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleMinusIcon,
  CircleXIcon,
  GitCommitHorizontalIcon,
  GitMergeIcon,
  GitPullRequestArrowIcon,
  UploadIcon
} from 'lucide-react'
import { refLabel } from '../../../shared/core/git-refs'
import type { ChatId } from '../../../shared/core/ids'
import type { CiCheck, GitStatus, MergeMethod, PullRequestInfo } from '../shared'
import { Button } from '@renshi/design/components/button'
import { ButtonGroup } from '@renshi/design/components/button-group'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { Spinner } from '@renshi/design/components/spinner'
import { cn } from '@/lib/utils'
import { showLatestChanges } from './changes-view'
import { changesClient } from './client'
import { branchState, fixChecksPrompt, resolveConflictsPrompt } from './lib'
import type { BranchWork } from './use-branch-work'
import { chatsClient, systemClient } from '@/lib/clients'
import { report } from '@/lib/report'

const MERGE_LABEL: Record<MergeMethod, string> = {
  squash: 'Squash and merge',
  merge: 'Create a merge commit',
  rebase: 'Rebase and merge'
}

/**
 * Where the session's branch stands, at the right of the line under the message box: the pull request's number (a
 * link), the state (uncommitted → pushed → PR → checks → merged) in the line's muted text, the CI checks (a popover)
 * and the one action that moves it forward. The counts of changes and of commits to push open the Changes tab.
 */
export function BranchStatus({
  sessionId,
  chatId,
  status,
  info,
  agentRunning,
  askAgent,
  work,
  onCommit,
  onShowChanges
}: {
  sessionId: string
  /** The chat that gets the "ask the agent" messages. */
  chatId: ChatId
  status: GitStatus
  info: PullRequestInfo | null
  agentRunning: boolean
  /**
   * Offer the "ask the agent" actions. Not in a project folder shared with another chat or session: their prompts end
   * in "commit and push", which the sharing rule forbids.
   */
  askAgent: boolean
  /** The action under way and the last error, held by the session (`useBranchWork`). */
  work: BranchWork
  /** Shows the Changes tab with the commit message focused. */
  onCommit: () => void
  /** Shows the Changes tab (the count of changes, or of commits to push). */
  onShowChanges: () => void
}) {
  const { busy, error, act } = work
  const pr = info?.pr ?? null
  const state = branchState(status, info)
  const checks = pr?.state === 'OPEN' ? pr.checks : []
  // Local work hides the pull request's own state: an open one says so before it.
  const openAside = pr?.state === 'OPEN' && (state.action === 'commit' || state.action === 'push')

  // Both lead to the work the line speaks of: the uncommitted files, or with none the commits to push.
  const commit = () => {
    showLatestChanges(sessionId)
    onCommit()
  }
  const showChanges = () => {
    showLatestChanges(sessionId)
    onShowChanges()
  }

  const ask = (prompt: string) => act(() => chatsClient.send(chatId, prompt, 'branch_action'))

  const action = (() => {
    switch (state.action) {
      case 'commit':
        return (
          <Button variant="outline" size="xs" onClick={commit}>
            <GitCommitHorizontalIcon data-icon="inline-start" />
            Commit…
          </Button>
        )
      case 'push':
        return (
          <Button variant="outline" size="xs" disabled={busy} onClick={() => void act(() => changesClient.push(sessionId))}>
            {busy ? <Spinner data-icon="inline-start" /> : <UploadIcon data-icon="inline-start" />}
            Push
          </Button>
        )
      case 'create-pr':
        return (
          <ButtonGroup>
            <Button variant="outline" size="xs" disabled={busy} onClick={() => void act(() => changesClient.createPullRequest(sessionId, false))}>
              {busy ? <Spinner data-icon="inline-start" /> : <GitPullRequestArrowIcon data-icon="inline-start" />}
              Create PR
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon-xs" disabled={busy} aria-label="More pull request options">
                  <ChevronDownIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => void act(() => changesClient.createPullRequest(sessionId, true))}>Create draft PR</DropdownMenuItem>
                {askAgent && (
                  <DropdownMenuItem
                    disabled={agentRunning}
                    onSelect={() => void ask('Open a pull request for this branch with gh pr create: a clear title and a description of what changed and how it was tested.')}
                  >
                    Ask the agent to open it
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </ButtonGroup>
        )
      case 'ready':
        return (
          <Button variant="outline" size="xs" disabled={busy} onClick={() => void act(() => changesClient.markReady(sessionId))}>
            {busy && <Spinner data-icon="inline-start" />}
            Ready for review
          </Button>
        )
      case 'merge':
        return (
          <ButtonGroup>
            <Button variant="outline" size="xs" disabled={busy} onClick={() => void act(() => changesClient.mergePullRequest(sessionId, 'squash'))}>
              {busy ? <Spinner data-icon="inline-start" /> : <GitMergeIcon data-icon="inline-start" />}
              Merge
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon-xs" disabled={busy} aria-label="Merge options">
                  <ChevronDownIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(Object.keys(MERGE_LABEL) as MergeMethod[]).map((method) => (
                  <DropdownMenuItem key={method} onSelect={() => void act(() => changesClient.mergePullRequest(sessionId, method))}>
                    {MERGE_LABEL[method]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </ButtonGroup>
        )
      case 'fix-checks':
        return pr && askAgent ? (
          <Button variant="outline" size="xs" disabled={busy || agentRunning} onClick={() => void ask(fixChecksPrompt(pr))}>
            <BotIcon data-icon="inline-start" />
            Ask agent to fix
          </Button>
        ) : null
      case 'resolve-conflicts': {
        if (!askAgent) return null
        const base = pr?.baseRefName ?? (status.base ? refLabel(status.base) : 'the base branch')
        return (
          <Button variant="outline" size="xs" disabled={busy || agentRunning} onClick={() => void ask(resolveConflictsPrompt(base))}>
            <BotIcon data-icon="inline-start" />
            Ask agent to resolve
          </Button>
        )
      }
      default:
        return null
    }
  })()

  const failing = checks.filter((c) => c.state === 'fail').length
  const passed = checks.filter((c) => c.state === 'pass').length
  const tone = state.tone === 'destructive' && 'text-destructive'

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {pr && (
        <button
          type="button"
          onClick={() => report(systemClient.openExternal(pr.url), 'Could not open the link')}
          className="shrink-0 rounded-sm text-info outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Pull request #${pr.number}: ${pr.title}, open on GitHub`}
        >
          #{pr.number}
        </button>
      )}
      {state.action === 'commit' || state.action === 'push' ? (
        <Button variant="quiet" size="xs" className="min-w-0" onClick={showChanges}>
          {openAside && <span className="shrink-0">Open ·</span>}
          <span className="truncate">{state.label}</span>
        </Button>
      ) : (
        <span className={cn('flex min-w-0 items-center gap-1', tone)}>
          {state.pending && <Spinner className="size-3 shrink-0" />}
          <span className="truncate">
            {openAside && 'Open · '}
            {state.label}
            {state.detail && ` · ${state.detail}`}
          </span>
        </span>
      )}
      {checks.length > 0 && (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="quiet" size="xs">
              CI checks {passed}/{checks.length}
              {failing > 0 && <span className="text-destructive">· {failing} failing</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" padding="none" className="w-80">
            <div className="flex max-h-64 flex-col overflow-y-auto py-1">
              {checks.map((check, i) => (
                <CheckRow key={`${check.name}-${i}`} check={check} />
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
      {error && (
        <span className="max-w-64 min-w-0 truncate text-destructive" title={error}>
          {error}
        </span>
      )}
      {info?.unavailable === 'no-auth' || info?.unavailable === 'no-gh' ? (
        <span className="min-w-0 truncate">
          {info.unavailable === 'no-gh' ? 'Install gh to see pull requests' : 'Sign in to gh to see pull requests'}
        </span>
      ) : null}
      {action && <div className="flex shrink-0 items-center">{action}</div>}
    </div>
  )
}

function CheckRow({ check }: { check: CiCheck }) {
  const Icon = { pass: CircleCheckIcon, fail: CircleXIcon, pending: CircleDashedIcon, skipped: CircleMinusIcon }[check.state]
  const tone = { pass: 'text-success', fail: 'text-destructive', pending: 'text-info', skipped: 'text-muted-foreground' }[check.state]
  return (
    <div className="flex items-center gap-2 px-3 py-1 text-xs">
      <Icon className={cn('size-3.5 shrink-0', tone, check.state === 'pending' && 'animate-spin')} />
      <span className="min-w-0 flex-1 truncate">
        {check.name}
        {check.workflow && <span className="ml-1.5 text-muted-foreground">{check.workflow}</span>}
      </span>
      {check.url && (
        <Button variant="ghost" size="xs" onClick={() => report(systemClient.openExternal(check.url!), 'Could not open the link')}>
          Details
          <ArrowUpRightIcon data-icon="inline-end" />
        </Button>
      )}
    </div>
  )
}
