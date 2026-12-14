import type { GitFile, GitFileStatus, GitStatus, PullRequest, PullRequestInfo } from '../shared'
import { ignore } from '@/lib/report'
import { worktreeBranch, type Worktree } from '../../../shared/core/worktree'

/** A transcript item as `touchedFiles` reads it (core's `TranscriptItem`; only tool calls count). */
type ToolCallLike = { kind: string; input?: unknown }

/** Paths (relative to `cwd`) the agent wrote through its edit tools in this session (its transcript's `items`). */
export function touchedFiles(items: readonly ToolCallLike[], cwd: string): Set<string> {
  const root = cwd.endsWith('/') ? cwd : `${cwd}/`
  const rel = (path: string) => (path.startsWith(root) ? path.slice(root.length) : path)
  const touched = new Set<string>()
  for (const item of items) {
    if (item.kind !== 'tool' || !item.input || typeof item.input !== 'object') continue
    const input = item.input as { file_path?: unknown; notebook_path?: unknown; changes?: unknown }
    for (const path of [input.file_path, input.notebook_path]) if (typeof path === 'string') touched.add(rel(path))
    // Codex file_change items.
    if (Array.isArray(input.changes)) {
      for (const change of input.changes as Array<{ path?: unknown }>) if (typeof change.path === 'string') touched.add(rel(change.path))
    }
  }
  return touched
}

/** Kinds of calls (the agents feature's `ToolKind`) that never change the working tree: their end is no reason to look at git again. */
const READ_ONLY_KINDS: ReadonlySet<string> = new Set(['read', 'search', 'browser', 'web'])

/** A transcript item as `gitRefreshFor` reads it. */
type RefreshItem = { kind: string; name?: string; status?: string }

/**
 * Keys that change when git is worth a look while agents work, one transcript per open chat: `status` when a call that
 * may write (shell, edit, an MCP tool, a subagent…) ends, failed or not; `pr` when a turn ends (an agent may have run
 * `gh pr create`, which neither the branch nor its pushed state shows). Counts, not the last id, so a call ending
 * before a later one did is still seen. `kindOf` is the agents feature's `toolKind` (passed in: no feature cycle).
 */
export function gitRefreshFor(chats: ReadonlyArray<readonly RefreshItem[]>, kindOf: (toolName: string) => string): { status: string; pr: string } {
  const status: number[] = []
  const pr: number[] = []
  for (const items of chats) {
    let finished = 0
    let ends = 0
    for (const item of items) {
      if (item.kind === 'turn-end') ends++
      else if (item.kind === 'tool' && item.status !== 'running' && !READ_ONLY_KINDS.has(kindOf(item.name ?? ''))) finished++
    }
    status.push(finished)
    pr.push(ends)
  }
  return { status: status.join(','), pr: pr.join(',') }
}

/** A polled result and the session it is for: one that arrives after the hook moved to another session is not shown. */
export type Of<T> = { sessionId: string; value: T }

/**
 * The poll's new result, or `prev` when it is the same session's and holds the same value (null, a folder outside git,
 * included): a poll that found nothing new then re-renders nothing.
 */
export function keepSame<T>(prev: Of<T> | undefined, sessionId: string, value: T): Of<T> {
  return prev?.sessionId === sessionId && JSON.stringify(prev.value) === JSON.stringify(value) ? prev : { sessionId, value }
}

/** `run`, never twice at once: a call while one runs waits for it, then runs once more however many came meanwhile. */
export function singleFlight<T>(run: () => Promise<T>): () => Promise<T> {
  let current: Promise<T> | null = null
  let queued: Promise<T> | null = null
  const start = (): Promise<T> => {
    const call: Promise<T> = run().finally(() => {
      if (current === call) current = null
    })
    current = call
    return call
  }
  return () => {
    if (!current) return start()
    queued ??= current
      .catch(() => undefined)
      .then(() => {
        queued = null
        return start()
      })
    return queued
  }
}

/**
 * Runs `run` now and then every `every` ms counted from when the last call settled (so calls never stack), skipping
 * the ticks when `when` is false. Returns the stop.
 */
export function poll(run: () => Promise<unknown>, every: number, when: () => boolean = () => true): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const tick = () => {
    if (stopped) return
    const call = when() ? run().catch(() => undefined) : Promise.resolve()
    void call.then(() => {
      if (!stopped) timer = setTimeout(tick, every)
    }).catch(ignore)
  }
  tick()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

export const STATUS_LETTER: Record<GitFileStatus, string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  untracked: 'U',
  conflicted: '!'
}

export const STATUS_TONE: Record<GitFileStatus, string> = {
  modified: 'text-warning',
  added: 'text-success',
  deleted: 'text-destructive',
  renamed: 'text-info',
  untracked: 'text-success',
  conflicted: 'text-destructive'
}

export function splitPath(path: string): { dir: string; name: string } {
  const slash = path.lastIndexOf('/')
  return slash === -1 ? { dir: '', name: path } : { dir: path.slice(0, slash + 1), name: path.slice(slash + 1) }
}

/** Paths to pass to `git commit` for a file: both sides of a rename. */
export const commitPaths = (file: GitFile) => (file.oldPath ? [file.oldPath, file.path] : [file.path])

export interface DiffLine {
  kind: 'add' | 'del' | 'context' | 'hunk' | 'note'
  text: string
  oldLine?: number
  newLine?: number
}

/** A unified diff as display rows, without the file headers. */
export function parseDiff(diff: string): DiffLine[] {
  const lines: DiffLine[] = []
  let oldLine = 0
  let newLine = 0
  let inHunk = false
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('@@')) {
      const match = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/.exec(raw)
      oldLine = Number(match?.[1] ?? 0)
      newLine = Number(match?.[2] ?? 0)
      inHunk = true
      lines.push({ kind: 'hunk', text: raw })
    } else if (!inHunk) {
      if (raw.startsWith('Binary files')) lines.push({ kind: 'note', text: 'Binary file changed' })
    } else if (raw.startsWith('+')) {
      lines.push({ kind: 'add', text: raw.slice(1), newLine: newLine++ })
    } else if (raw.startsWith('-')) {
      lines.push({ kind: 'del', text: raw.slice(1), oldLine: oldLine++ })
    } else if (raw.startsWith('\\')) {
      lines.push({ kind: 'note', text: raw.slice(2) })
    } else if (raw.startsWith(' ')) {
      lines.push({ kind: 'context', text: raw.slice(1), oldLine: oldLine++, newLine: newLine++ })
    } else if (raw.startsWith('diff --git')) {
      inHunk = false
    }
  }
  return lines
}

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'destructive' | 'merged'

export type BranchAction =
  | 'commit'
  | 'push'
  | 'create-pr'
  | 'ready'
  | 'merge'
  | 'fix-checks'
  | 'resolve-conflicts'

export interface BranchState {
  label: string
  detail?: string
  tone: Tone
  action?: BranchAction
  /** Checks still running: show a spinner. */
  pending?: boolean
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * What the line under the message box says about the session's branch, kept short. Local work
 * comes first (uncommitted, then unpushed), then the pull request's own state.
 */
export function branchState(status: GitStatus, info: PullRequestInfo | null): BranchState {
  const pr = info?.pr ?? null
  const conflicted = status.files.filter((f) => f.status === 'conflicted').length
  if (conflicted) return { label: 'Merge conflicts', detail: plural(conflicted, 'file'), tone: 'destructive', action: 'resolve-conflicts' }
  if (pr?.state === 'MERGED' && !status.files.length) return { label: 'Merged', tone: 'merged' }
  if (status.files.length) return { label: plural(status.files.length, 'change'), tone: 'warning', action: 'commit' }
  if (status.unpushed) return { label: plural(status.unpushed, 'commit') + ' to push', tone: 'info', action: 'push' }
  if (!pr) {
    if (!status.branch) return { label: 'Detached HEAD', tone: 'neutral' }
    // A pushed feature branch can get a pull request; the default branch cannot.
    const canOpen = status.upstream !== undefined && !/^(main|master|develop|trunk)$/.test(status.branch)
    if (canOpen && info && !info.unavailable) return { label: 'No pull request', tone: 'neutral', action: 'create-pr' }
    return { label: status.upstream ? 'Up to date' : 'No changes yet', tone: 'neutral' }
  }
  return pullRequestState(pr)
}

function pullRequestState(pr: PullRequest): BranchState {
  if (pr.state === 'MERGED') return { label: 'Merged', tone: 'merged' }
  if (pr.state === 'CLOSED') return { label: 'Closed', tone: 'neutral' }
  if (pr.isDraft) return { label: 'Draft', tone: 'neutral', action: 'ready' }
  if (pr.mergeable === 'CONFLICTING') return { label: 'Merge conflicts', detail: `with ${pr.baseRefName}`, tone: 'destructive', action: 'resolve-conflicts' }
  const failing = pr.checks.filter((c) => c.state === 'fail').length
  if (failing) return { label: `${plural(failing, 'check')} failing`, tone: 'destructive', action: 'fix-checks' }
  if (pr.checks.some((c) => c.state === 'pending')) return { label: 'Checks running', tone: 'info', pending: true }
  if (pr.reviewDecision === 'CHANGES_REQUESTED') return { label: 'Changes requested', tone: 'warning' }
  if (pr.reviewDecision === 'REVIEW_REQUIRED') return { label: 'Review required', tone: 'info', action: 'merge' }
  return { label: 'Ready to merge', tone: 'success', action: 'merge' }
}

export function fixChecksPrompt(pr: PullRequest): string {
  const failing = pr.checks.filter((c) => c.state === 'fail').map((c) => c.name)
  return `The CI checks on pull request #${pr.number} are failing: ${failing.join(', ')}. Find out why (gh pr checks, gh run view --log-failed), fix the cause, run the checks locally if you can, then commit and push.`
}

export function resolveConflictsPrompt(base: string): string {
  return `This branch has merge conflicts with ${base}. Fetch and merge ${base} into this branch, resolve every conflict keeping both sides' intent, make sure it still builds and the tests pass, then commit and push.`
}

/** The branch git reports for a session's folder ("‹sha› (detached)" on a detached HEAD); the one the session last saw checked out until the first status arrives. */
export function sessionBranch(meta: { worktree?: Worktree }, status: GitStatus | null | undefined): string | undefined {
  if (!status) return meta.worktree && worktreeBranch(meta.worktree)
  return status.branch ?? (status.head ? `${status.head} (detached)` : undefined)
}
