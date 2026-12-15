import { describe, expect, it, vi } from 'vitest'
import { ANALYST_PROFILE_ID, GENERAL_PROFILE_ID, NO_PROFILE_ID, QA_PROFILE_ID } from '../../shared/profiles'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import type { ChatId } from '../../shared/core/ids'
import type { ChatMeta, SessionMeta } from '../../shared/core/sessions'
import type { EnvVar } from '../../shared/core/projects'
import type { Settings } from '../../shared/app-settings'

/**
 * The briefing a chat's agent gets, byte for byte, per profile shape. Its hash (`ChatMeta.briefingHash`) decides
 * whether an agent process restarts, so a change here must be on purpose: update the snapshots with `vitest -u` only
 * when the new text is what the agent should read.
 */

const PROJECT = '/work/shop'

const settings: Settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  userName: 'Ada',
  env: [{ key: 'GLOBAL_TOKEN', value: 'g-secret', description: 'Token for the shared test service' }],
  browserIdentities: [
    { id: 'id-admin', name: 'Admin', createdAt: 0, bookmarks: [{ id: 'b1', name: 'Orders', url: 'https://staging.shop.test/admin/orders', description: 'Back office' }] },
    { id: 'id-customer', name: 'Customer', createdAt: 0 },
    { id: 'id-root', name: 'Root', createdAt: 0 }
  ],
  privateBookmarks: [{ id: 'b2', name: 'Sign up', url: 'https://staging.shop.test/signup' }],
  projects: {
    [PROJECT]: {
      environments: [
        {
          id: 'env-staging',
          name: 'Staging',
          branch: 'develop',
          url: 'staging.shop.test',
          env: [
            { key: 'ADMIN_EMAIL', value: 'admin@shop.test', secret: false, description: 'The admin account' },
            { key: 'ADMIN_PASSWORD', value: 'hunter2' }
          ],
          httpSignIns: [{ id: 's1', address: 'https://staging.shop.test', username: 'ADMIN_EMAIL', password: 'ADMIN_PASSWORD' }]
        }
      ],
      defaultEnvironment: 'env-staging',
      env: [{ key: 'API_BASE', value: 'https://api.shop.test', secret: false }],
      instructions: 'Always test in Dutch first.',
      browserIdentities: [
        { identity: 'id-admin', description: 'Signed in as the shop admin.', agentAccess: 'allow' },
        { identity: 'id-customer', agentAccess: 'ask' },
        { identity: 'id-root', agentAccess: 'never' }
      ]
    }
  }
}

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', getAppPath: () => '/tmp/renshi-test', isPackaged: false } }))
vi.mock('../settings/store', () => ({ getSettings: () => settings }))
vi.mock('../projects/projects', () => ({ getProject: () => ({ path: PROJECT, name: 'shop', addedAt: 0, git: true, tests: { framework: 'playwright', configs: ['playwright.config.ts'] } }) }))
// The briefing names the OS and shell: fixed, so the snapshots read the same on every machine.
vi.mock('../platform', async (original) => ({ ...(await original<object>()), isMac: true, isWindows: false, isLinux: false, osName: () => 'macOS' }))
vi.stubEnv('SHELL', '/bin/zsh')

const { chatBriefing } = await import('./briefing')

/** The installed apps' connectors the chat's agent gets (ChatHost.agent.connectors). */
const connectors = [{ installationId: 'i1', label: 'Linear · Acme', name: 'linear_acme', url: '' }]

const chat = (slot: number, profile: string, extra: Partial<ChatMeta> = {}): ChatMeta => ({
  id: `s1-c${slot}` as ChatId,
  sessionId: 's1',
  name: `Chat ${slot}`,
  autoName: true,
  slot,
  provider: 'claude',
  permissionMode: 'ask',
  status: 'idle',
  createdAt: 0,
  lastActiveAt: 0,
  profile,
  ...extra
})

/** A separate copy with two open chats (the second one a Codex chat), on the Staging environment. */
const session = (first: ChatMeta): SessionMeta => ({
  id: 's1',
  title: 'Checkout',
  project: PROJECT,
  cwd: '/home/ada/renshi/worktrees/shop/checkout',
  worktree: { branch: 'ada/checkout', base: 'origin/develop' },
  files: 'session',
  environment: { id: 'env-staging', name: 'Staging' },
  startUrl: 'https://staging.shop.test',
  createdAt: 0,
  updatedAt: 0,
  chats: [first, chat(2, GENERAL_PROFILE_ID, { name: 'Fix the cart', provider: 'codex' })],
  activeChat: first.id
})

// The snapshots hold POSIX paths (CI runs on Linux).
describe.skipIf(process.platform === 'win32')('chatBriefing', () => {
  it.each([
    ['qa', QA_PROFILE_ID],
    ['general', GENERAL_PROFILE_ID],
    ['functional-analyst', ANALYST_PROFILE_ID],
    ['no-profile', NO_PROFILE_ID]
  ])('%s', async (name, profile) => {
    const first = chat(1, profile)
    await expect(chatBriefing(session(first), first, { peers: [] }, connectors)).toMatchFileSnapshot(`__snapshots__/briefing-${name}.md`)
  })

  it('qa in the project folder, as Codex, with another session working there', async () => {
    const first = chat(1, QA_PROFILE_ID, { provider: 'codex' })
    const meta: SessionMeta = { ...session(first), cwd: PROJECT, worktree: undefined, chats: [first] }
    const folder = { branch: 'feature/cart', peers: [{ title: 'Search', agent: 'Claude Code' }] }
    await expect(chatBriefing(meta, first, folder, connectors)).toMatchFileSnapshot('__snapshots__/briefing-qa-project-folder-codex.md')
  })

  it('tells Claude a profile without the browser has none, and nobody else', () => {
    const browser = (profile: string, provider: ChatMeta['provider'] = 'claude') => {
      const first = chat(1, profile, { provider })
      return chatBriefing(session(first), first, { peers: [] }, connectors).split('# Browser\n')[1]?.split('\n\n')[0]
    }
    const general = browser(GENERAL_PROFILE_ID)
    expect(general).toContain('You have no browser in this chat')
    expect(general).toContain('suggest a new chat with a profile that has it')
    expect(browser(QA_PROFILE_ID)).toContain('Do not start any other browser')
    expect(browser(QA_PROFILE_ID)).not.toContain('You have no browser')
    expect(browser(NO_PROFILE_ID)).toBeUndefined()
    for (const provider of ['codex', 'copilot', 'deepseek'] as const) expect(browser(GENERAL_PROFILE_ID, provider)).toBeUndefined()
  })

  it('in a separate copy, names the branch checked out now, and the hash taken without it stays the same', () => {
    const first = chat(1, QA_PROFILE_ID)
    const meta = session(first)
    const workspace = (text: string) => text.split('# Workspace\n')[1].split('\n')[0]
    expect(workspace(chatBriefing(meta, first, { branch: 'ada/checkout', peers: [] }, connectors))).toContain('on branch "ada/checkout" created from origin/develop.')
    expect(workspace(chatBriefing(meta, first, { branch: 'fix-login', peers: [] }, connectors))).toContain(
      'on branch "fix-login" (the session started on "ada/checkout", created from origin/develop).'
    )
    const moved = { ...meta, worktree: { ...meta.worktree!, checkedOut: 'fix-login' } }
    expect(chatBriefing(moved, first, { peers: [] }, connectors)).toBe(chatBriefing(meta, first, { peers: [] }, connectors))
  })

  describe('variables without a value', () => {
    const variables = (profile: string, env: EnvVar[]) => {
      const project = settings.projects[PROJECT]
      const before = { env: settings.env, project: structuredClone(project) }
      settings.env = []
      project.env = []
      project.environments![0] = { ...project.environments![0], env, httpSignIns: [] }
      const first = chat(1, profile)
      const text = chatBriefing(session(first), first, { peers: [] }, connectors).split('# Variables\n')[1].split('\n# ')[0]
      settings.env = before.env
      settings.projects[PROJECT] = before.project
      return text
    }
    const empty: EnvVar = { key: 'TEST_PASSWORD', value: '', description: 'Password of the test account', secret: true }

    it('are marked, secret or not, and never given as the example', () => {
      const text = variables(QA_PROFILE_ID, [empty, { key: 'BASE_URL', value: '', description: '', secret: false }, { key: 'API_TOKEN', value: 'Fake-token-1', description: '' }])
      expect(text).toContain('- `TEST_PASSWORD` (secret, no value yet): Password of the test account')
      expect(text).toContain('- `BASE_URL` (no value yet)')
      expect(text).toContain('the text "API_TOKEN"')
      expect(text).toContain('never type its name into a page')
      expect(text).toContain('get_project_settings')
      expect(text).not.toContain('Fake-token-1')
    })

    it('leave no example when no secret has a value', () => {
      const text = variables(QA_PROFILE_ID, [empty])
      expect(text).not.toContain('for example the text')
      expect(text).toContain('never type its name into a page')
    })

    it('point to Project settings in a chat without the settings tools', () => {
      const text = variables(NO_PROFILE_ID, [empty])
      expect(text).toContain('Project settings → Variables')
      expect(text).not.toContain('get_project_settings')
    })
  })
})
