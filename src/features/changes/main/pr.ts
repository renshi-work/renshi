import { runTool } from '../../../main/platform/git'
import { isCommitId } from '../../../shared/core/git-refs'
import type { CiCheck, MergeMethod, PullRequest, PullRequestInfo } from '../shared'
import { push } from './git'
import { errorMessage } from '../../../shared/core/errors'

/** The session's branch on GitHub, through the gh CLI and the user's sign-in: its pull request, its checks, opening and merging it. */

const gh = (cwd: string, args: string[], timeout = 30_000) => runTool('gh', args, cwd, { timeout })

interface RawCheck {
  __typename: 'CheckRun' | 'StatusContext'
  name?: string
  context?: string
  workflowName?: string
  status?: string
  conclusion?: string
  state?: string
  detailsUrl?: string
  targetUrl?: string
}

function checkState(c: RawCheck): CiCheck['state'] {
  if (c.__typename === 'StatusContext') {
    if (c.state === 'SUCCESS') return 'pass'
    if (c.state === 'PENDING' || c.state === 'EXPECTED') return 'pending'
    return 'fail'
  }
  if (c.status !== 'COMPLETED') return 'pending'
  if (c.conclusion === 'SUCCESS') return 'pass'
  if (c.conclusion === 'NEUTRAL' || c.conclusion === 'SKIPPED') return 'skipped'
  return 'fail'
}

/** `gh pr view --json …` as the app shows it: each check reduced to pass / fail / pending / skipped. */
export function parsePullRequest(out: string): PullRequest {
  const raw = JSON.parse(out) as Omit<PullRequest, 'checks'> & { statusCheckRollup?: RawCheck[] }
  const checks: CiCheck[] = (raw.statusCheckRollup ?? []).map((c) => ({
    name: c.name || c.context || 'Check',
    workflow: c.workflowName || undefined,
    state: checkState(c),
    url: c.detailsUrl || c.targetUrl || undefined
  }))
  const { statusCheckRollup: _, ...pr } = raw
  return { ...pr, checks }
}

/** What `gh pr view` failing with `message` means: no pull request yet, or why none can be shown. */
export function pullRequestFailure(message: string): PullRequestInfo {
  if (/no pull requests? found/i.test(message)) return { pr: null }
  if (/not a git repository|none of the git remotes|no git remotes/i.test(message)) return { pr: null, unavailable: 'no-github' }
  if (/not installed/i.test(message)) return { pr: null, unavailable: 'no-gh', error: message }
  if (/auth login|not logged|authenticat/i.test(message)) return { pr: null, unavailable: 'no-auth', error: 'Run "gh auth login" in a terminal to see pull requests.' }
  return { pr: null, error: message }
}

/** A pull request's state in the words a session keeps (`SessionMeta.pullRequest`). */
export type PullRequestState = 'open' | 'merged' | 'closed'

const stateOf = (state: string): PullRequestState => (state === 'MERGED' ? 'merged' : state === 'CLOSED' ? 'closed' : 'open')

/**
 * What a read of the branch's pull request says about its state: null when the branch has none, undefined when it
 * cannot be known now (no GitHub, gh or sign-in, offline).
 */
export function pullRequestStateOf(info: PullRequestInfo): PullRequestState | null | undefined {
  if (info.pr) return stateOf(info.pr.state)
  return info.unavailable || info.error ? undefined : null
}

/** The state alone of the current branch's pull request (`gh pr view --json state`), as `pullRequestStateOf` says it. */
export async function pullRequestState(cwd: string): Promise<PullRequestState | null | undefined> {
  try {
    return stateOf((JSON.parse(await gh(cwd, ['pr', 'view', '--json', 'state'])) as { state: string }).state)
  } catch (err) {
    return pullRequestStateOf(pullRequestFailure(errorMessage(err)))
  }
}

/** The pull request of the current branch, or why it cannot be known. */
export async function pullRequest(cwd: string): Promise<PullRequestInfo> {
  try {
    return { pr: parsePullRequest(await gh(cwd, ['pr', 'view', '--json', 'number,url,title,state,isDraft,mergeable,reviewDecision,baseRefName,statusCheckRollup'])) }
  } catch (err) {
    return pullRequestFailure(errorMessage(err))
  }
}

/** Pushes if needed, then opens a pull request from the commits. Returns its URL. */
export async function createPullRequest(cwd: string, opts: { base?: string; draft?: boolean }): Promise<string> {
  await push(cwd)
  const args = ['pr', 'create', '--fill']
  // A copy made from a commit, not a branch: gh takes the repository's default branch.
  if (opts.base && opts.base !== 'HEAD' && !isCommitId(opts.base)) args.push('--base', opts.base.replace(/^origin\//, ''))
  if (opts.draft) args.push('--draft')
  return (await gh(cwd, args, 60_000)).trim()
}

export async function mergePullRequest(cwd: string, method: MergeMethod): Promise<void> {
  await gh(cwd, ['pr', 'merge', `--${method}`], 120_000)
}

export async function markReady(cwd: string): Promise<void> {
  await gh(cwd, ['pr', 'ready'])
}
