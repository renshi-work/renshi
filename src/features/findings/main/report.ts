import { refLabel } from '../../../shared/core/git-refs'
import { isNoProject, NO_PROJECT_NAME } from '../../../shared/core/no-project'
import type { ProviderId } from '../../../shared/core/agents'
import type { ChatId } from '../../../shared/core/ids'
import { worktreeBranch, type Worktree } from '../../../shared/core/worktree'
import type { Finding, FindingCounts } from '../shared'

/**
 * The part of a session's meta (`SessionMeta`) the findings read and keep: its facts for the report, and the counts of
 * the session and of each chat.
 */
export interface FindingsSessionMeta {
  id: string
  title: string
  project: string
  environment?: { name: string }
  worktree?: Worktree
  startUrl?: string
  counts?: FindingCounts
  chats: Array<{ id: ChatId; provider: ProviderId; counts?: FindingCounts }>
}

/** Checks by status and bugs, for the sidebar and the end-of-turn notification. */
export function countFindings(findings: Finding[]): FindingCounts {
  const counts: FindingCounts = { passed: 0, failed: 0, blocked: 0, bugs: 0 }
  for (const f of findings) {
    if (f.type === 'bug') counts.bugs++
    else if (f.status === 'pass') counts.passed++
    else if (f.status === 'fail') counts.failed++
    else if (f.status === 'blocked') counts.blocked++
  }
  return counts
}

/** One line for the "finished" notification. */
export function summarize(counts: FindingCounts | undefined): string {
  if (!counts) return 'Finished.'
  const parts = [
    counts.passed && `${counts.passed} passed`,
    counts.failed && `${counts.failed} failed`,
    counts.blocked && `${counts.blocked} blocked`,
    counts.bugs && `${counts.bugs} bug${counts.bugs === 1 ? '' : 's'}`
  ].filter(Boolean)
  return parts.length ? `Finished: ${parts.join(', ')}.` : 'Finished.'
}

/** The report's file name the save dialog proposes: `test-report-<project folder>-<yyyy-mm-dd>.md`. */
export const reportFileName = (project: string, now = new Date()) =>
  `test-report-${project.split(/[\\/]/).filter(Boolean).at(-1) ?? 'project'}-${now.toISOString().slice(0, 10)}.md`

/** The Markdown test report ("Export report…"). */
export function renderReport(
  meta: FindingsSessionMeta,
  findings: Finding[],
  agentName: (provider: ProviderId) => string,
  /** A bug's screenshot as a data URL, inlined so the report is one file. */
  picture: (finding: Finding) => string | undefined = () => undefined
): string {
  const checks = findings.filter((f) => f.type === 'check')
  const bugs = findings.filter((f) => f.type === 'bug')
  const count = (status: string) => checks.filter((c) => c.status === status).length
  const cell = (s?: string) => (s ?? '').replace(/\|/g, '\\|').replace(/\n+/g, ' ')
  const order = ['critical', 'high', 'medium', 'low']
  const lines: string[] = [
    `# Test report: ${meta.title}`,
    '',
    `- Date: ${new Date().toLocaleString()}`,
    isNoProject(meta.project) ? `- Project: ${NO_PROJECT_NAME}` : `- Project: \`${meta.project}\``,
    ...(meta.environment ? [`- Environment: ${meta.environment.name}`] : []),
    ...(meta.worktree ? [`- Branch: \`${worktreeBranch(meta.worktree)}\` (from ${refLabel(meta.worktree.base)})`] : []),
    ...(meta.startUrl ? [`- Target: ${meta.startUrl}`] : []),
    `- Agent: ${[...new Set(meta.chats.map((c) => agentName(c.provider)))].join(', ')}`,
    '',
    '## Summary',
    '',
    `${checks.length} checks: ${count('pass')} passed, ${count('fail')} failed, ${count('blocked')} blocked. ${bugs.length} bug${bugs.length === 1 ? '' : 's'} filed.`,
    ''
  ]
  if (bugs.length) {
    lines.push('## Bugs', '')
    const sorted = [...bugs].sort((a, b) => order.indexOf(a.severity ?? 'low') - order.indexOf(b.severity ?? 'low'))
    sorted.forEach((bug, i) => {
      lines.push(`### ${i + 1}. [${(bug.severity ?? 'medium').toUpperCase()}] ${bug.title}`, '')
      if (bug.url) lines.push(`URL: ${bug.url}`, '')
      if (bug.steps?.length) lines.push('**Steps to reproduce**', '', ...bug.steps.map((step, n) => `${n + 1}. ${step}`), '')
      if (bug.expected) lines.push(`**Expected:** ${bug.expected}`, '')
      if (bug.actual) lines.push(`**Actual:** ${bug.actual}`, '')
      if (bug.details) lines.push(`**Details:** ${bug.details}`, '')
      const shot = picture(bug)
      if (shot) lines.push(`![Screenshot of bug ${i + 1}](${shot})`, '')
    })
  }
  if (checks.length) {
    lines.push('## Checks', '', '| Result | Check | Details |', '| --- | --- | --- |')
    for (const c of checks) lines.push(`| ${(c.status ?? '').toUpperCase()} | ${cell(c.title)} | ${cell(c.details)} |`)
    lines.push('')
  }
  if (!findings.length) lines.push('No checks or bugs were recorded in this session.', '')
  return lines.join('\n')
}
