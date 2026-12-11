import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { app, webContents } from 'electron'
import type { DemoFixture, DemoHooks } from '../shared/demo'
import type { ChatId } from '../shared/core/ids'
import type { ProviderStatus } from '../features/agents/shared'
import { agentOverlayCommand } from '../features/browsers/main'
import type { ChangesGit } from '../features/changes/main'
import type { PullRequestInfo } from '../features/changes/shared'
import type { SessionManager } from './sessions/manager'

/**
 * Demo mode: dev builds only, for screenshots of the app taken by an external kit that lives outside this repository.
 * The kit builds a made-up user's data folder (settings, projects, sessions, apps), launches the unpackaged app on it
 * with Playwright and captures the window. Files stage most of a shot; this module stands in for the rest, read from
 * the JSON file `RENSHI_DEMO` names (`DemoFixture`):
 *
 * - the pull request of a branch (`gh` would ask GitHub): `demoGit`;
 * - the agents' account facts and executable paths on Settings → Agents (the real ones are the developer's):
 *   `demoStatuses`;
 * - two moments that only exist while an agent works, which the kit triggers through `globalThis.renshiDemo`
 *   (`DemoHooks`): a permission prompt, and the agent's browser with its glow and cursor.
 *
 * Off unless `RENSHI_DEMO` is set, and always off in a packaged app (`app.isPackaged`): released builds never read it.
 */
function load(): DemoFixture | null {
  const file = process.env.RENSHI_DEMO
  if (!file || app.isPackaged) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as DemoFixture
  } catch (err) {
    console.error(`RENSHI_DEMO: cannot read ${file}:`, err)
    return null
  }
}

export const demo = load()

/** The fixture's pull request for the branch checked out in `cwd`, or undefined to ask GitHub. */
function demoPullRequest(cwd: string): PullRequestInfo | undefined {
  if (!demo?.pullRequests) return undefined
  try {
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
    return { pr: demo.pullRequests[branch] ?? null }
  } catch {
    return { pr: null }
  }
}

/** The changes feature's git, answering pull requests from the fixture in demo mode. */
export function demoGit(git: ChangesGit): ChangesGit {
  if (!demo) return git
  return { ...git, pullRequest: async (cwd) => demoPullRequest(cwd) ?? git.pullRequest(cwd) }
}

/** The statuses with the fixture's account facts in place of the real ones. */
export function demoStatuses(statuses: ProviderStatus[]): ProviderStatus[] {
  if (!demo) return statuses
  const { accounts = {}, paths = {} } = demo
  return statuses.map((s) => {
    const values = accounts[s.id] ?? {}
    return {
      ...s,
      path: s.path && paths[s.id] ? paths[s.id] : s.path,
      facts: s.facts?.map((f) => (f.label in values ? { ...f, value: values[f.label] } : f))
    }
  })
}

export function installDemoHooks(manager: SessionManager) {
  if (!demo) return
  const hooks: DemoHooks = {
    askPermission(chatId, toolName, input) {
      const chat = manager.findChat(chatId as ChatId)
      if (!chat) return false
      void chat.requestPermission(toolName, input, true, new AbortController().signal)
      return true
    },
    openBrowser(_sessionId, chatId, url) {
      const chat = manager.findChat(chatId as ChatId)
      if (!chat) return false
      void chat.browsers.page().navigate(url).catch(() => {})
      return true
    },
    async showAgentCursor(urlPrefix, x, y) {
      const page = webContents.getAllWebContents().find((wc) => wc.getURL().startsWith(urlPrefix))
      if (!page) return false
      await agentOverlayCommand(page, { type: 'show', at: { x, y } })
      return true
    }
  }
  ;(globalThis as { renshiDemo?: DemoHooks }).renshiDemo = hooks
}
