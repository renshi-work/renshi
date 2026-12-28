import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PermissionMode } from '../../../shared/core/agents'
import type { EnvVar } from '../../../shared/core/projects'
import type { ProjectTests } from '../../../features/tests/shared'
import type { Settings } from '../../../shared/app-settings'
import { DEFAULT_SETTINGS } from '../../../shared/settings'
import type { SettingsToolsContext } from './context'
import { NO_PROJECT } from '../../../shared/core/no-project'
import { configureApps, type AppsHost } from '../../../features/apps/main'

/**
 * The settings server's own tools, called as an agent calls them: the real settings actions run on in-memory settings
 * (only the store's file is faked), and `approve` stands for the user's answer.
 */

const store = vi.hoisted(() => ({ settings: undefined as unknown as Settings }))
vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', getAppPath: () => '/tmp/renshi-test', isPackaged: false, getVersion: () => '0' } }))
vi.mock('../../telemetry', () => ({ track: () => {} }))
vi.mock('../../settings/store', () => ({
  getSettings: () => store.settings,
  writeSettings: (patch: Partial<Settings>) => (store.settings = { ...store.settings, ...patch }),
  onSettingsChange: () => () => {},
  resetSettings: () => store.settings,
  settingsFile: () => '/tmp/renshi-test/settings.json',
  ensureSettingsFile: () => {}
}))
vi.mock('../../projects/projects', () => ({ getProject: (path: string) => projects.get(path) }))
// get_settings reads which agent keys are saved (never their values).
vi.mock('../../../features/agents/main/host', () => ({
  agentsHost: () => ({ settings: () => store.settings, secrets: { get: () => null, set: () => {}, ids: () => [], unreadable: () => [] } }),
  configureAgents: () => {},
  whenConfigured: () => {}
}))
vi.mock('../../platform/git', () => ({ ignoredFiles: async () => null }))
// The notification center starts workers at load: only its settings rules are needed here.
vi.mock('../../../features/notifications/main', async () => await import('../../../features/notifications/main/settings'))

const projects = new Map<string, { name: string; path: string; git: boolean }>()
const { registerSettingsTools } = await import('./index')
;(await import('../../settings')).setProjectList(() => [...projects.keys()])
configureApps({ settings: () => store.settings, projects: () => [...projects.values()], sessions: () => [], ownPorts: () => [], folderArtifacts: () => [], skills: () => ({ skills: [] }) } as unknown as AppsHost)

const PROJECT = '/work/shop'

interface Harness {
  call(name: string, args?: Record<string, unknown>): Promise<{ text: string; isError: boolean }>
  approve: ReturnType<typeof vi.fn>
}

async function harness({
  permissionMode = 'bypass',
  answer = true,
  worktree = true,
  project = PROJECT,
  environment,
  startUrl,
  tests
}: { permissionMode?: PermissionMode; answer?: boolean; worktree?: boolean; project?: string; environment?: { id: string; name: string }; startUrl?: string; tests?: ProjectTests } = {}): Promise<Harness> {
  const approve = vi.fn(async () => answer)
  const fail = async (): Promise<never> => {
    throw new Error('not in this test')
  }
  const ctx: SettingsToolsContext = {
    session: { id: 's1', title: 'S', project, cwd: PROJECT, createdAt: 0, updatedAt: 0, environment, startUrl, tests, ...(worktree && { worktree: { path: '/w/s1', branch: 'b' } }) } as SettingsToolsContext['session'],
    chat: { permissionMode },
    signal: new AbortController().signal,
    approve,
    navigateIfBlank: () => {},
    runSetupScript: fail,
    approveProjectCode: fail
  }
  const server = new McpServer({ name: 'settings', version: '0' })
  registerSettingsTools(server, ctx)
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await server.connect(serverSide)
  const client = new Client({ name: 'agent', version: '0' })
  await client.connect(clientSide)
  return {
    approve,
    async call(name, args = {}) {
      const result = (await client.callTool({ name, arguments: args })) as { content: Array<{ type: string; text?: string }>; isError?: boolean }
      return { text: result.content.map((c) => c.text ?? '').join('\n'), isError: !!result.isError }
    }
  }
}

beforeEach(() => {
  store.settings = structuredClone(DEFAULT_SETTINGS)
  projects.clear()
  projects.set(PROJECT, { name: 'Shop', path: PROJECT, git: true })
})

describe('a session in No project', () => {
  it('has no project tools, and its skills are for all projects', async () => {
    const h = await harness({ project: NO_PROJECT, worktree: false })
    expect((await h.call('get_project_settings')).isError).toBe(true)
    expect((await h.call('get_settings')).isError).toBe(false)
    const created = await h.call('create_skill', { name: 'tidy', description: 'Tidy', body: 'Tidy up.' })
    expect(created.text).toContain('all projects')
    const tidy = store.settings.skills.find((s) => s.name === 'tidy')
    expect(tidy && store.settings.skillProjects[tidy.id]).toBeUndefined()
    const scoped = await h.call('create_skill', { name: 'mine', description: 'Mine', body: 'Mine.', projects: 'this' })
    expect(scoped).toMatchObject({ isError: true, text: expect.stringContaining('no project') })
    expect((await h.call('set_skill_values', { name: 'tidy', values: {} })).isError).toBe(true)
    // Bookmarks are app-wide: the Private browsers' still.
    expect((await h.call('set_bookmark', { browser: 'private', name: 'Docs', url: 'https://docs.test' })).isError).toBe(false)
    expect(store.settings.privateBookmarks?.map((b) => b.name)).toEqual(['Docs'])
    expect(store.settings.projects[NO_PROJECT]).toBeUndefined()
  })
})

describe('a skill in this project', () => {
  const OTHER = '/work/blog'
  const scope = () => store.settings.skillProjects['builtin:write-skill']

  it('switches a skill off here only, the other projects keeping it, and on again', async () => {
    projects.set(OTHER, { name: 'Blog', path: OTHER, git: true })
    const h = await harness()
    const off = await h.call('set_skill_enabled', { name: 'write-skill', enabled: false, projects: 'this' })
    expect(off.isError).toBe(false)
    expect(off.text).toContain('in this project')
    expect(scope()).toEqual({ all: false, projects: [OTHER] })
    expect(store.settings.disabledSkills).toEqual([])
    await h.call('set_skill_enabled', { name: 'write-skill', enabled: true, projects: 'this' })
    expect(scope()).toEqual({ all: false, projects: [OTHER, PROJECT] })
  })

  it('asks even in a Full access chat when the skill leaves All projects, not once it has', async () => {
    projects.set(OTHER, { name: 'Blog', path: OTHER, git: true })
    const h = await harness({ permissionMode: 'bypass' })
    await h.call('set_skill_enabled', { name: 'write-skill', enabled: false, projects: 'this' })
    expect(h.approve).toHaveBeenCalledOnce()
    expect(h.approve.mock.calls[0][1]).toMatchObject({ change: expect.stringContaining('leaves All projects') })
    await h.call('set_skill_enabled', { name: 'write-skill', enabled: true, projects: 'this' })
    expect(h.approve).toHaveBeenCalledOnce()
  })

  it('is the skill’s own switch by default', async () => {
    const h = await harness()
    await h.call('set_skill_enabled', { name: 'write-skill', enabled: false })
    expect(store.settings.disabledSkills).toEqual(['builtin:write-skill'])
    expect(scope()).toBeUndefined()
  })

  it('refuses this project in No project', async () => {
    const h = await harness({ project: NO_PROJECT, worktree: false })
    expect(await h.call('set_skill_enabled', { name: 'write-skill', enabled: false, projects: 'this' })).toMatchObject({ isError: true, text: expect.stringContaining('no project') })
  })

  it('creates a skill for this project, and edit_skill gives it every project again', async () => {
    const h = await harness()
    await h.call('create_skill', { name: 'tidy', description: 'Tidy', body: 'Tidy up.' })
    const tidy = store.settings.skills.find((s) => s.name === 'tidy')!
    expect(store.settings.skillProjects[tidy.id]).toEqual({ all: false, projects: [PROJECT] })
    const edited = await h.call('edit_skill', { name: 'tidy', projects: 'all' })
    expect(edited.text).toContain('all projects')
    expect(store.settings.skillProjects[tidy.id]).toEqual({ all: true, projects: [PROJECT] })
  })
})

describe('set_new_session_folder', () => {
  it('switches new sessions to the project folder, asked even in a full-access chat', async () => {
    const h = await harness({ permissionMode: 'bypass' })
    const { text, isError } = await h.call('set_new_session_folder', { folder: 'project' })
    expect(isError).toBe(false)
    expect(store.settings.projects[PROJECT]?.worktrees).toBe(false)
    expect(h.approve).toHaveBeenCalledOnce()
    expect(h.approve.mock.calls[0][1]).toMatchObject({ scope: 'project', change: expect.stringContaining('project folder') })
    expect(text).toContain('This session stays where it is (a separate copy)')
    expect(text).toContain('renshi://settings/')
  })

  it('asks nothing when the value is already the one asked for', async () => {
    const h = await harness()
    const { text } = await h.call('set_new_session_folder', { folder: 'separate_copy' })
    expect(text).toContain('Nothing changed')
    expect(h.approve).not.toHaveBeenCalled()
  })

  it('refuses a project that is not a git repository', async () => {
    projects.set(PROJECT, { name: 'Shop', path: PROJECT, git: false })
    const h = await harness()
    const { text, isError } = await h.call('set_new_session_folder', { folder: 'project' })
    expect(isError).toBe(true)
    expect(text).toContain('not a git repository')
    expect(h.approve).not.toHaveBeenCalled()
  })

  it('leaves the settings as they were when the user declines', async () => {
    const h = await harness({ answer: false })
    const { text, isError } = await h.call('set_new_session_folder', { folder: 'project' })
    expect(isError).toBe(true)
    expect(text).toContain('declined')
    expect(store.settings.projects[PROJECT]?.worktrees).toBeUndefined()
  })

  it('get_project_settings names the Playwright configs of the session\'s folder, not only the project folder\'s', async () => {
    const deep = 'envs/dev/app/tests/e2e/playwright.config.ts'
    const h = await harness({ tests: { framework: 'playwright', configs: ['playwright.config.ts', deep] } })
    const { text } = await h.call('get_project_settings')
    expect(text).toContain(`Configs found in this session's folder: playwright.config.ts, ${deep}. The Testing app runs them`)
    const none = await (await harness()).call('get_project_settings')
    expect(none.text).toContain("No playwright.config found in this session's folder.")
  })

  it('is no longer USER ONLY in get_project_settings', async () => {
    const h = await harness()
    const { text } = await h.call('get_project_settings')
    expect(text).toContain('## Default for new sessions\n')
    expect(text).toContain('set_new_session_folder')
    expect(text).not.toContain('Only the user changes this')
  })
})

describe('the settings writer', () => {
  it('does not ask about a plain project change in a full-access chat, and asks in the others', async () => {
    const bypass = await harness({ permissionMode: 'bypass' })
    await bypass.call('set_project_pinned', { pinned: true })
    expect(bypass.approve).not.toHaveBeenCalled()
    expect(store.settings.projects[PROJECT]?.pinned).toBe(true)

    const ask = await harness({ permissionMode: 'ask' })
    await ask.call('set_project_pinned', { pinned: false })
    expect(ask.approve).toHaveBeenCalledOnce()
  })
})

describe('what the session is told of a change', () => {
  const REACHES = "This session's chats get it with the user's next message: no new chat needed."
  const ADDRESS = { address: 'https://shop.test', username: 'HTTP_USER', password: 'HTTP_PASSWORD' }

  it('says a change reaches its chats, for what they are given', async () => {
    store.settings.projects = { [PROJECT]: { environments: [{ id: 'staging', name: 'Staging' }, { id: 'prod', name: 'Production' }] } }
    const h = await harness({ environment: { id: 'staging', name: 'Staging' } })
    const calls: [string, Record<string, unknown>][] = [
      ['declare_variable', { name: 'API_KEY', description: 'The key' }],
      ['declare_variable', { name: 'TOKEN', description: 'The token', scope: 'project' }],
      ['set_http_sign_in', ADDRESS],
      ['remove_http_sign_in', { address: ADDRESS.address }],
      ['set_project_instructions', { instructions: 'Never pay.' }],
      ['set_app_repository', { path: '/work/app' }]
    ]
    for (const [tool, args] of calls) expect(await h.call(tool, args), tool).toMatchObject({ isError: false, text: expect.stringContaining(REACHES) })
  })

  it('does not for another environment, nor for what only new sessions use', async () => {
    store.settings.projects = { [PROJECT]: { environments: [{ id: 'staging', name: 'Staging' }, { id: 'prod', name: 'Production' }] } }
    const h = await harness({ environment: { id: 'staging', name: 'Staging' } })
    const calls: [string, Record<string, unknown>][] = [
      ['set_environment', { id: 'prod', url: 'https://shop.test' }],
      ['set_environment', { name: 'Preview' }],
      ['set_environment', { id: 'staging', makeDefault: true }],
      ['set_environment', { id: 'staging', name: 'Staging', url: '', branch: ' ' }],
      ['declare_variable', { name: 'API_KEY', description: 'The key', environment: 'prod' }],
      ['set_http_sign_in', { ...ADDRESS, environment: 'prod' }],
      ['set_setup_script', { script: 'pnpm install' }]
    ]
    for (const [tool, args] of calls) {
      const { text, isError } = await h.call(tool, args)
      expect(isError, tool).toBe(false)
      expect(text, tool).not.toContain('This session')
    }
  })

  const OLD = 'https://old.shop.test'
  const url = 'https://new.shop.test'
  const gets = (what: string) => `This session's chats get the changed ${what} with the user's next message: no new chat needed.`
  it.each([
    ['on its URL: follows it', { startUrl: OLD }, { url }, gets('URL')],
    ['on its URL, now cleared', { startUrl: OLD }, { url: '' }, gets('URL')],
    ['started on another URL', { startUrl: 'https://preview.shop.test' }, { url }, 'This session keeps the URL it was started on.'],
    ['in the project folder: follows the branch', { worktree: false }, { branch: 'develop' }, gets('branch')],
    ['in a worktree', {}, { branch: 'develop' }, "This session keeps its worktree's branch."],
    ['in a worktree on its URL', { startUrl: OLD }, { name: 'Preview', url, branch: 'develop' }, `${gets('name and URL')} This session keeps its worktree's branch.`],
    ['following neither', {}, { url, branch: 'develop' }, "This session keeps the URL it was started on and its worktree's branch."]
  ])('names the fields of its environment the session follows: %s', async (_, session, edit, said) => {
    store.settings.projects = { [PROJECT]: { environments: [{ id: 'staging', name: 'Staging', url: OLD, branch: 'main' }] } }
    const h = await harness({ environment: { id: 'staging', name: 'Staging' }, ...session })
    const { text, isError } = await h.call('set_environment', { id: 'staging', ...edit })
    expect(isError).toBe(false)
    expect(text).toContain(`. ${said} Settings: `)
  })
})

describe('declare_variable', () => {
  const SECRET = 'Fake-pass-1234'
  const staging = (env: EnvVar[]) => ({ environments: [{ id: 'staging', name: 'Staging', env }] })
  const declare = (h: Harness, args: Record<string, unknown>) =>
    h.call('declare_variable', { name: 'TEST_PASSWORD', description: 'Password of the test account', environment: 'Staging', ...args })
  const entry = () => store.settings.projects[PROJECT].environments![0].env![0]

  it.each(['bypass', 'ask'] as const)('refuses to make a saved secret visible in %s mode, without asking', async (permissionMode) => {
    store.settings.projects = { [PROJECT]: staging([{ key: 'TEST_PASSWORD', value: SECRET, description: '' }]) }
    const before = structuredClone(store.settings)
    const h = await harness({ permissionMode })
    const { text, isError } = await declare(h, { secret: false })
    expect(isError).toBe(true)
    expect(text).toContain('only the user can make it visible')
    expect(text).not.toContain(SECRET)
    expect(h.approve).not.toHaveBeenCalled()
    expect(store.settings).toEqual(before)
  })

  it('refuses it for a secret saved for every project, and for one another environment holds', async () => {
    store.settings.env = [{ key: 'TEST_PASSWORD', value: SECRET, description: '', secret: true }]
    store.settings.projects = { [PROJECT]: staging([]) }
    const h = await harness()
    expect((await declare(h, { secret: false })).isError).toBe(true)
    expect((await declare(h, { secret: false, scope: 'global' })).isError).toBe(true)

    store.settings.env = []
    store.settings.projects = {
      [PROJECT]: { environments: [{ id: 'staging', name: 'Staging' }, { id: 'prod', name: 'Production', env: [{ key: 'TEST_PASSWORD', value: SECRET, description: '' }] }] }
    }
    expect((await declare(h, { secret: false })).isError).toBe(true)
    expect(h.approve).not.toHaveBeenCalled()
  })

  it('refuses it when the name is secret through every project and another project holds a value', async () => {
    store.settings.env = [{ key: 'TEST_PASSWORD', value: '', description: '', secret: true }]
    store.settings.projects = { [PROJECT]: staging([]), '/work/other': { env: [{ key: 'TEST_PASSWORD', value: SECRET, description: '', secret: false }] } }
    const h = await harness()
    expect((await declare(h, { secret: false, scope: 'global' })).isError).toBe(true)
    expect(store.settings.env[0].secret).toBe(true)
  })

  it('refuses it when the value was saved while the user was being asked', async () => {
    store.settings.projects = { [PROJECT]: staging([{ key: 'TEST_PASSWORD', value: '', description: '', secret: true }]) }
    const h = await harness({ permissionMode: 'ask' })
    h.approve.mockImplementation(async () => {
      store.settings.projects = { [PROJECT]: staging([{ key: 'TEST_PASSWORD', value: SECRET, description: '', secret: true }]) }
      return true
    })
    expect((await declare(h, { secret: false })).isError).toBe(true)
    expect(entry()).toMatchObject({ value: SECRET, secret: true })
  })

  it('corrects a secret that never had a value, and says so when asking', async () => {
    store.settings.projects = { [PROJECT]: staging([{ key: 'TEST_PASSWORD', value: '', description: '', secret: true }]) }
    const h = await harness({ permissionMode: 'ask' })
    const { text, isError } = await declare(h, { secret: false })
    expect(isError).toBe(false)
    expect(entry().secret).toBe(false)
    expect(h.approve.mock.calls[0][1]).toMatchObject({ change: 'Describe variable TEST_PASSWORD in Staging and make it visible (not secret): Password of the test account' })
    expect(text).toContain('It has no value yet: do not type its name')
  })

  it('keeps a visible variable visible when secret is left out, and can make it secret', async () => {
    store.settings.projects = { [PROJECT]: staging([{ key: 'TEST_PASSWORD', value: 'qa', description: '', secret: false }]) }
    const h = await harness({ permissionMode: 'ask' })
    expect((await declare(h, {})).text).toContain('It already has a value')
    expect(entry()).toMatchObject({ value: 'qa', secret: false })
    await declare(h, { secret: true })
    expect(entry()).toMatchObject({ value: 'qa', secret: true })
    expect(h.approve.mock.calls[1][1]).toMatchObject({ change: 'Describe variable TEST_PASSWORD in Staging and make it secret: Password of the test account' })
  })

  it('declares a new variable as secret when secret is left out', async () => {
    store.settings.projects = { [PROJECT]: staging([]) }
    const h = await harness()
    const { text } = await declare(h, {})
    expect(entry()).toMatchObject({ key: 'TEST_PASSWORD', value: '', secret: true })
    expect(text).toContain('Add secret variable TEST_PASSWORD in Staging')
  })
})

describe('rename_browser_identity', () => {
  const identity = (id: string, name: string) => ({ id, name, createdAt: 0 })

  it('renames it after asking, as an app-wide change', async () => {
    store.settings = { ...store.settings, browserIdentities: [identity('i1', 'Admin')] }
    const h = await harness({ permissionMode: 'bypass' })
    const { text, isError } = await h.call('rename_browser_identity', { name: 'admin', new_name: '  Ops   admin ' })
    expect(isError).toBe(false)
    expect(store.settings.browserIdentities[0].name).toBe('Ops admin')
    expect(h.approve.mock.calls[0][1]).toMatchObject({ scope: 'app', change: 'Rename the browser identity "Admin" to "Ops admin" (every project)' })
    expect(text).toContain('identity%3Ai1')
  })

  it('errors on an unknown identity, without asking', async () => {
    store.settings = { ...store.settings, browserIdentities: [identity('i1', 'Admin')] }
    const h = await harness()
    const { text, isError } = await h.call('rename_browser_identity', { name: 'Customer', new_name: 'Buyer' })
    expect(isError).toBe(true)
    expect(text).toContain('No browser identity "Customer"')
    expect(h.approve).not.toHaveBeenCalled()
  })

  it("refuses another identity's name, without asking", async () => {
    store.settings = { ...store.settings, browserIdentities: [identity('i1', 'Admin'), identity('i2', 'Customer')] }
    const h = await harness()
    const { text, isError } = await h.call('rename_browser_identity', { name: 'Admin', new_name: 'customer' })
    expect(isError).toBe(true)
    expect(text).toContain('already an identity named "Customer"')
    expect(h.approve).not.toHaveBeenCalled()
    expect(store.settings.browserIdentities[0].name).toBe('Admin')
  })
})

describe('where the chats’ links open', () => {
  it('get_settings shows it on the Browser page as the user’s alone, without the identity: one not given to the project is invisible', async () => {
    const shown = async (linksOpenIn: Settings['linksOpenIn']) => {
      store.settings = { ...store.settings, browserIdentities: [{ id: 'id-77', name: 'Payroll', createdAt: 0 }], linksOpenIn }
      const { text } = await (await harness()).call('get_settings', { page: 'browser' })
      return text.split('\n').find((line) => line.includes('linksOpenIn'))
    }
    expect(await shown({ kind: 'main' })).toMatch(/linksOpenIn = the main browser.*USER ONLY/)
    for (const to of [{ kind: 'identity', identity: 'id-77' }, { kind: 'private', deleted: 'Payroll' }] as const) {
      const line = await shown(to)
      expect(line).toMatch(/Renshi's browser.*USER ONLY/)
      expect(line).not.toMatch(/Payroll|id-77/)
    }
  })

  it('change_setting cannot change it', async () => {
    const h = await harness()
    const { isError } = await h.call('change_setting', { key: 'linksOpenIn', value: { kind: 'private' } })
    expect(isError).toBe(true)
    expect(h.approve).not.toHaveBeenCalled()
  })
})

describe('app notifications', () => {
  const linear = { id: 'inst-1', app: 'vqa/linear', name: 'Linear', createdAt: 0, views: [] }

  it('get_settings shows the Notifications page: the preferences and each app’s switches', async () => {
    store.settings = { ...store.settings, apps: [linear] }
    const h = await harness()
    const { text } = await h.call('get_settings', { page: 'notifications' })
    expect(text).toContain('## Notifications')
    expect(text).toContain('notifyOnFinish')
    expect(text).toContain('Linear (vqa/linear): list on, banner off, sound off')
    expect(text).toMatch(/Saved views: \(none\): USER ONLY/)
  })

  it('set_app_notifications writes the switches under the app id, after asking', async () => {
    store.settings = { ...store.settings, apps: [linear] }
    const h = await harness()
    const { text, isError } = await h.call('set_app_notifications', { app: 'linear', banner: true, sound: false })
    expect(isError).toBe(false)
    expect(store.settings.notifications.apps['vqa/linear']).toEqual({ banner: true, sound: false })
    expect(h.approve.mock.calls[0][1]).toMatchObject({ scope: 'app', change: 'Notifications of Linear (every project): banner on, sound off' })
    expect(text).toContain('notify-apps')
  })

  it('errors on an unknown app or no switch, without asking', async () => {
    store.settings = { ...store.settings, apps: [linear] }
    const h = await harness()
    const unknown = await h.call('set_app_notifications', { app: 'Jira', list: false })
    expect(unknown.isError).toBe(true)
    expect(unknown.text).toContain('Installed: Linear (vqa/linear)')
    const none = await h.call('set_app_notifications', { app: 'vqa/linear' })
    expect(none.isError).toBe(true)
    expect(h.approve).not.toHaveBeenCalled()
  })
})

describe('set_view_order', () => {
  const view = (id: string, name: string) => ({ id, name, place: 'sidebar' as const, path: '/' })
  const apps = [
    { id: 'inst-1', app: 'vqa/linear', name: 'Linear', createdAt: 0, views: [view('v1', 'Issues'), view('v2', 'Cycles')] },
    { id: 'inst-2', app: 'vqa/github', name: 'GitHub', createdAt: 0, views: [view('v3', 'Pulls')] }
  ]

  it('get_settings lists the views under Apps, in their order, and the user-only app settings there', async () => {
    store.settings = { ...store.settings, apps, viewOrder: ['v3'] }
    const h = await harness()
    const { text } = await h.call('get_settings', { page: 'apps' })
    expect(text).toContain('1. Pulls (id v3, app GitHub, sidebar)\n  2. Issues (id v1, app Linear, sidebar)\n  3. Cycles')
    expect(text).toMatch(/- apps = .*USER ONLY/)
    expect(text).toMatch(/- appRepositories = .*USER ONLY/)
  })

  it('writes the order after asking', async () => {
    store.settings = { ...store.settings, apps }
    const h = await harness()
    const { isError } = await h.call('set_view_order', { views: ['v2', 'v3'] })
    expect(isError).toBe(false)
    expect(store.settings.viewOrder).toEqual(['v2', 'v3'])
    expect(h.approve.mock.calls[0][1]).toMatchObject({ scope: 'app', change: 'Order the app views: Cycles, Pulls (the others follow)' })
  })

  it('errors on an unknown view, without asking', async () => {
    store.settings = { ...store.settings, apps }
    const h = await harness()
    const { text, isError } = await h.call('set_view_order', { views: ['v1', 'nope'] })
    expect(isError).toBe(true)
    expect(text).toContain('No view "nope"')
    expect(text).toContain('Issues (id v1')
    expect(h.approve).not.toHaveBeenCalled()
  })
})

describe('set_app_setting', () => {
  const desk = { id: 'inst-1', app: 'acme/release-desk', name: 'Desk', createdAt: 0, views: [], settings: { app: { style: 'short' }, projects: { '/other': { branch: 'next' } } } }

  beforeEach(() => {
    vi.stubEnv('RENSHI_APPS_DIR', join(import.meta.dirname, '../../../features/apps/main/fixtures'))
    store.settings = { ...store.settings, apps: [desk] }
    return () => vi.unstubAllEnvs()
  })

  it('get_settings lists what an app declares, with the values of this project', async () => {
    const { text } = await (await harness()).call('get_settings', { page: 'apps' })
    expect(text).toContain('- Desk, branch = (not set) (Release branch; this project; ')
    expect(text).toContain('- Desk, style = short (Notes; every project; accepts one of short, full) renshi://settings/')
  })

  it('writes one for every project after asking, and says what it was', async () => {
    const h = await harness()
    const { text, isError } = await h.call('set_app_setting', { app: 'desk', setting: 'drafts', value: 'true' })
    expect(isError).toBe(false)
    expect(text).toContain('It was: off')
    expect(store.settings.apps[0].settings?.app).toEqual({ style: 'short', drafts: true })
    expect(h.approve.mock.calls[0][1]).toMatchObject({ scope: 'app', change: 'Desk, Show drafts (every project): on' })
    await h.call('set_app_setting', { app: 'desk', setting: 'style', value: null })
    expect(store.settings.apps[0].settings?.app).toEqual({ drafts: true })
  })

  it('refuses a value or a setting the app does not have, and a project’s in No project, without asking', async () => {
    const h = await harness()
    expect((await h.call('set_app_setting', { app: 'desk', setting: 'gone', value: 'x' })).text).toContain('Its settings: branch, style, greeting, drafts.')
    expect((await h.call('set_app_setting', { app: 'desk', setting: 'drafts', value: 'maybe' })).text).toContain('takes true or false')
    const none = await harness({ project: NO_PROJECT })
    expect((await none.call('set_app_setting', { app: 'desk', setting: 'branch', value: 'main' })).text).toContain('this session has none')
    for (const { approve } of [h, none]) expect(approve).not.toHaveBeenCalled()
    expect((await h.call('set_app_setting', { app: 'desk', setting: 'style', value: 'long' })).isError).toBe(true)
    expect(store.settings.apps[0].settings).toEqual(desk.settings)
  })
})

describe('set_browser_identity', () => {
  const withIdentity = (given: boolean, description?: string) => {
    store.settings.browserIdentities = [{ id: 'admin', name: 'Admin', createdAt: 0, ...(description && { description }) }]
    if (given) store.settings.projects[PROJECT] = { browserIdentities: [{ identity: 'admin' }] }
  }

  it('asks before giving an identity, even in a full-access chat, scoped to the project', async () => {
    withIdentity(false)
    const h = await harness({ permissionMode: 'bypass' })
    const { text, isError } = await h.call('set_browser_identity', { name: 'admin' })
    expect(isError).toBe(false)
    expect(h.approve).toHaveBeenCalledOnce()
    expect(h.approve.mock.calls[0][1]).toEqual({ change: 'Give Admin to this project', scope: 'project' })
    expect(store.settings.projects[PROJECT]?.browserIdentities).toEqual([{ identity: 'admin' }])
    expect(text).toContain('renshi://settings/')
    expect(text).toContain('identity%3Aadmin')
  })

  it('asks app-wide when it creates the identity or changes its description, with the text as detail', async () => {
    const h = await harness({ permissionMode: 'bypass' })
    await h.call('set_browser_identity', { name: 'Customer', description: ' A buyer ' })
    expect(h.approve.mock.calls[0][1]).toEqual({ change: 'Create Customer and give it to this project', scope: 'app', detail: 'A buyer' })
    const customer = store.settings.browserIdentities.find((i) => i.name === 'Customer')!
    expect(customer.description).toBe('A buyer')
    expect(store.settings.projects[PROJECT]?.browserIdentities).toEqual([{ identity: customer.id }])

    await h.call('set_browser_identity', { name: 'customer', description: 'A returning buyer' })
    expect(h.approve.mock.calls[1][1]).toEqual({ change: 'Describe Customer (every project)', scope: 'app', detail: 'A returning buyer' })
    expect(store.settings.browserIdentities.find((i) => i.id === customer.id)?.description).toBe('A returning buyer')
  })

  it('asks nothing when nothing changes', async () => {
    withIdentity(true, 'Shop admin')
    const h = await harness({ permissionMode: 'ask' })
    for (const args of [{ name: 'Admin' }, { name: 'Admin', description: 'Shop admin' }]) {
      const { text, isError } = await h.call('set_browser_identity', args)
      expect(isError).toBe(false)
      expect(text).toContain('Nothing changed')
    }
    expect(h.approve).not.toHaveBeenCalled()
  })

  it('changes nothing when the user declines', async () => {
    withIdentity(false)
    const before = structuredClone(store.settings)
    const h = await harness({ answer: false })
    const { text, isError } = await h.call('set_browser_identity', { name: 'Admin', description: 'Shop admin' })
    expect(isError).toBe(true)
    expect(text).toContain('declined')
    expect(h.approve.mock.calls[0][1]).toMatchObject({ change: 'Give Admin to this project and describe it (every project)', scope: 'app' })
    expect(store.settings).toEqual(before)
  })
})

describe('set_bookmark', () => {
  it('refuses an identity the project does not have', async () => {
    store.settings.browserIdentities = [{ id: 'admin', name: 'Admin', createdAt: 0 }]
    const h = await harness()
    const { text, isError } = await h.call('set_bookmark', { browser: 'Admin', name: 'Orders', url: 'https://shop.test/orders' })
    expect(isError).toBe(true)
    expect(text).toContain('neither "private" nor a browser identity of this project')
    expect(h.approve).not.toHaveBeenCalled()
  })
})
