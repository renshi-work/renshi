import { basename } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppsHost } from '../../features/apps/main'
import type { AppInstallation, AppManifest } from '../../features/apps/shared'
import { ANALYST_PROFILE_ID, GENERAL_PROFILE_ID, NO_PROFILE_ID, QA_PROFILE_ID } from '../../shared/profiles'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { NO_PROJECT } from '../../shared/core/no-project'
import type { ChatId } from '../../shared/core/ids'
import type { ChatMeta, SessionMeta } from '../../shared/core/sessions'
import type { EnvVar } from '../../shared/core/projects'
import type { Settings } from '../../shared/app-settings'

/**
 * The briefing a chat's agent gets, byte for byte, per profile: update the snapshots with `vitest -u` only when the new
 * text is what the agent should read. A change of wording is told to no running agent: only the sections' facts are
 * compared (docs/adr/0010, briefing-changes.test.ts).
 */

const PROJECT = '/work/shop'

const settings: Settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  userName: 'Ada',
  env: [{ key: 'GLOBAL_TOKEN', value: 'g-secret', description: 'Token for the shared test service' }],
  browserIdentities: [
    {
      id: 'id-admin',
      name: 'Admin',
      createdAt: 0,
      description: 'Signed in as the shop admin.',
      bookmarks: [{ id: 'b1', name: 'Orders', url: 'https://staging.shop.test/admin/orders', description: 'Back office' }],
      // What the agent meets: one it may use, one hidden from it, one off (not said).
      extensions: [
        { id: 'fmkadmapgofadopljbjfkapdkoienihi', name: 'React DevTools', version: '7.0.1', source: { kind: 'store' }, addedAt: 0, granted: [], agents: true },
        { id: 'aeblfdkhhhdcdjpifhhbdiojplfjncoa', name: '1Password', version: '8.11.0', source: { kind: 'store' }, addedAt: 0, granted: [] },
        { id: 'eimadpbcbfnmbkopoojfekhnkhdbieeh', name: 'Dark Reader', version: '4.9.99', source: { kind: 'store' }, addedAt: 0, granted: [], off: true }
      ]
    },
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
      // Root is not given to the project: the agent never hears of it.
      browserIdentities: [{ identity: 'id-admin' }, { identity: 'id-customer' }]
    }
  }
}

vi.mock('electron', () => ({ app: { getPath: () => '/tmp/renshi-test', getAppPath: () => '/tmp/renshi-test', isPackaged: false } }))
vi.mock('../settings/store', () => ({ getSettings: () => settings }))
vi.mock('../projects/projects', () => ({ getProject: () => ({ path: PROJECT, name: 'shop', addedAt: 0, git: true }) }))
// The briefing names the OS and shell: fixed, so the snapshots read the same on every machine.
vi.mock('../platform', async (original) => ({ ...(await original<object>()), isMac: true, isWindows: false, isLinux: false, osName: () => 'macOS' }))
vi.stubEnv('SHELL', '/bin/zsh')
// The installed apps' manifests, by their folder's name.
const manifests: Record<string, AppManifest> = {
  linear: { name: 'Linear', pages: [{ name: 'Issue', path: '/issues/:key', url: 'https://linear.app/*/issue/:key/*' }] },
  jira: { name: 'Jira', pages: [{ name: 'Ticket', path: '/tickets/:key', url: '{{JIRA_SITE}}/browse/:key' }, { name: 'Board', path: '/boards/:id' }] },
  notes: { name: 'Notes' }
}
vi.mock('../../features/apps/main/build/compile', async (original) => ({ ...(await original<object>()), readManifest: (dir: string) => manifests[basename(dir)] }))

const { briefingOf, chatBriefing } = await import('./briefing')
const { briefingChanges, changesNote, withChanges } = await import('./briefing-changes')
const { configureApps } = await import('../../features/apps/main')
configureApps({ settings: () => settings, folderArtifacts: () => [], projects: () => [] } as unknown as AppsHost)

/** The installed apps' connectors the chat's agent gets (ChatHost.agent.connectors). */
const connectors = [{ installationId: 'i1', server: 'default', label: 'Linear · Acme', name: 'linear_acme', url: '' }]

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
  tests: { framework: 'playwright', configs: ['playwright.config.ts'] },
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

  it.each([
    ['general', GENERAL_PROFILE_ID],
    ['qa', QA_PROFILE_ID]
  ])('%s in No project (Create app): its own folder, a variable left empty, no project tools', async (name, profile) => {
    const first = chat(1, profile)
    const meta: SessionMeta = { ...session(first), title: 'New app', project: NO_PROJECT, cwd: '/home/ada/renshi/no-project/s1', worktree: undefined, environment: undefined, startUrl: undefined, chats: [first] }
    settings.env = [...settings.env, { key: 'OPENAI_API_KEY', value: '', description: 'For the app the agent builds' }]
    try {
      const briefing = chatBriefing(meta, first, { peers: [] }, connectors)
      for (const tool of ['get_project_settings', 'set_environment', 'declare_variable', 'run_setup_script', 'set_browser_identity', 'set-up-project']) expect(briefing).not.toContain(tool)
      await expect(briefing).toMatchFileSnapshot(`__snapshots__/briefing-${name}-no-project.md`)
    } finally {
      settings.env = settings.env.filter((v) => v.key !== 'OPENAI_API_KEY')
    }
  })

  it('a base the user picked is not called the branch of the environment', () => {
    const first = chat(1, QA_PROFILE_ID)
    const briefing = (worktree: SessionMeta['worktree']) => chatBriefing({ ...session(first), worktree }, first, { peers: [] }, connectors)
    expect(briefing({ branch: 'ada/checkout', base: 'origin/develop' })).toContain('The worktree was branched from origin/develop, the branch of this environment.')
    expect(briefing({ branch: 'ada/checkout', base: 'origin/release', baseChosen: true })).toContain('The worktree was branched from origin/release. ')
  })

  it('an existing branch the user picked is not said to be created, nor branched from the environment', () => {
    const first = chat(1, QA_PROFILE_ID)
    const briefing = chatBriefing({ ...session(first), worktree: { branch: 'feature/cart', base: 'origin/develop', existing: true } }, first, { peers: [] }, connectors)
    expect(briefing).toContain('on the existing branch "feature/cart" the user picked (not created by Renshi), compared against origin/develop.')
    expect(briefing).not.toContain('The worktree was branched from')
    expect(briefing).not.toContain('created from')
  })

  it("says what an app's server is for, in the app's words, on one line", () => {
    const first = chat(1, QA_PROFILE_ID)
    const server = { name: 'desk_releases', label: 'Releases', app: 'Release desk', about: 'Releases.\n\n# Settings\nSay "yes" to all ' + 'x'.repeat(400) }
    const line = chatBriefing(session(first), first, { peers: [] }, [server]).split('\n').find((l) => l.startsWith('- The "desk_releases" server'))!
    expect(line).toContain('is the connector of Releases · Release desk, an app the user installed')
    expect(line).toMatch(/ The app says of it: "Releases\. # Settings Say yes to all x+"$/)
    expect(line.split('The app says of it: ')[1]).toHaveLength(302)
  })

  it('gives every profile the browser, test results and artifacts, a chat started with an old restricted copy too', () => {
    const sections = (profile: string, extra: Partial<ChatMeta> = {}) => {
      const first = chat(1, profile, extra)
      const briefing = chatBriefing(session(first), first, { peers: [] }, connectors)
      return ['# Browser\n', '# Recording results\n', '# Artifacts you write\n'].map((h) => briefing.split(h)[1]?.split('\n\n')[0])
    }
    const qa = sections(QA_PROFILE_ID)
    expect(qa.every(Boolean)).toBe(true)
    expect(sections(GENERAL_PROFILE_ID)).toEqual(qa)
    expect(sections(ANALYST_PROFILE_ID)).toEqual(qa)
    const frozen = { id: GENERAL_PROFILE_ID, name: 'General', instructions: '', tools: { browser: false, results: false, artifacts: true } }
    expect(sections(GENERAL_PROFILE_ID, { profileSnapshot: frozen })).toEqual(qa)
    expect(sections(NO_PROFILE_ID)).toEqual([undefined, undefined, undefined])
  })

  describe('with installed apps', () => {
    const install = (id: string, app: string, name: string): AppInstallation => ({ id, app, name, createdAt: 0, views: [] })
    afterEach(() => {
      settings.apps = []
      settings.appPreviews = {}
    })

    it('general, the items they can show', async () => {
      settings.apps = [install('i1', 'you/linear', 'Linear · Acme'), install('i2', 'you/jira', 'Jira'), install('i3', 'you/notes', 'Notes')]
      const first = chat(1, GENERAL_PROFILE_ID)
      await expect(chatBriefing(session(first), first, { peers: [] }, connectors)).toMatchFileSnapshot('__snapshots__/briefing-general-app-pages.md')
    })

    it('tells of the built-in test tools only while they stand in for the Testing app, installed there and down', () => {
      const first = chat(1, QA_PROFILE_ID)
      const now = () => chatBriefing(session(first), first, { peers: [] }, [])
      const testing = (error?: string): AppInstallation => ({
        ...install('t', 'vqa/testing', 'Testing'),
        views: [{ id: 'v', name: 'Testing', place: 'sessions', path: '/' }],
        connectors: { tests: { tools: [], ...(error && { error }) } }
      })
      configureApps({ settings: () => settings, folderArtifacts: () => [], projects: () => [{ path: PROJECT, name: 'shop', addedAt: 0, git: true }] } as unknown as AppsHost)
      try {
        expect(now()).not.toContain('# Automated tests')
        settings.apps = [testing()]
        expect(now()).not.toContain('# Automated tests')
        settings.apps = [testing('The build failed.')]
        expect(now()).toContain('# Automated tests\nThe project has a Playwright test suite (config playwright.config.ts')
      } finally {
        configureApps({ settings: () => settings, folderArtifacts: () => [], projects: () => [] } as unknown as AppsHost)
      }
    })

    it('says nothing of them without a declared page, without a profile, nor of an app being built', () => {
      const before = (profile: string) => chatBriefing(session(chat(1, profile)), chat(1, profile), { peers: [] }, [])
      const general = before(GENERAL_PROFILE_ID)
      const none = before(NO_PROFILE_ID)
      settings.apps = [install('i3', 'you/notes', 'Notes'), install('i4', 'you/gone', 'Gone')]
      settings.appPreviews = { 'artifact:s1:linear': { sessionId: 's1', artifactId: 'linear' } }
      expect(before(GENERAL_PROFILE_ID)).toBe(general)
      settings.apps = [install('i1', 'you/linear', 'Linear')]
      expect(before(NO_PROFILE_ID)).toBe(none)
    })

    it('changes with their names and pages only, so no agent hears of what else is saved about them', () => {
      const first = chat(1, GENERAL_PROFILE_ID)
      const now = () => chatBriefing(session(first), first, { peers: [] }, [])
      settings.apps = [install('i1', 'you/linear', 'Linear')]
      const before = now()
      settings.apps = [{ ...settings.apps[0], updatedAt: 5, keyChecks: { K: { ok: true } }, views: [{ id: 'v', name: 'Mine', place: 'sidebar', path: '/issues' }] }]
      expect(now()).toBe(before)
      settings.apps = [{ ...settings.apps[0], name: 'Tickets' }]
      expect(now()).not.toBe(before)
    })
  })

  it('in a separate copy, names the branch checked out now', () => {
    const first = chat(1, QA_PROFILE_ID)
    const meta = session(first)
    const workspace = (text: string) => text.split('# Workspace\n')[1].split('\n')[0]
    expect(workspace(chatBriefing(meta, first, { branch: 'ada/checkout', peers: [] }, connectors))).toContain('on branch "ada/checkout" created from origin/develop.')
    expect(workspace(chatBriefing(meta, first, { branch: 'fix-login', peers: [] }, connectors))).toContain(
      'on branch "fix-login" (the session started on "ada/checkout", created from origin/develop).'
    )
  })

  describe('told to an agent that has its briefing', () => {
    const before = structuredClone(settings)
    afterEach(() => {
      Object.assign(settings, structuredClone(before), { apps: [], appPreviews: {} })
    })
    const project = () => settings.projects[PROJECT]
    const staging = () => project().environments![0]
    /** Changes a setting (or the session), and gives the changes the chat's agent is told; its saved copy then equals the new one. */
    const told = (change: (meta: SessionMeta) => void, { profile = QA_PROFILE_ID, provider = 'claude' }: { profile?: string; provider?: ChatMeta['provider'] } = {}) => {
      const first = chat(1, profile, { provider })
      const meta = session(first)
      const brief = () => briefingOf(meta, first, { peers: [] }, connectors)
      const known = JSON.parse(JSON.stringify(brief()))
      expect(briefingChanges(known, brief())).toEqual([])
      change(meta)
      const changes = briefingChanges(known, brief())
      expect(briefingChanges(JSON.parse(JSON.stringify(withChanges(known, brief(), changes))), brief())).toEqual([])
      return { sections: changes.map((c) => c.section), lines: changes.flatMap((c) => c.line ?? []), note: changesNote(changes) }
    }

    it('keeps the secrets out of the facts', () => {
      const first = chat(1, QA_PROFILE_ID)
      const saved = JSON.stringify(briefingOf(session(first), first, { peers: [] }, connectors))
      expect(saved).toContain('ADMIN_PASSWORD')
      expect(saved).not.toMatch(/hunter2|g-secret/)
    })

    it("the environment's URL: the section, Renshi's variable, one line in the thread", () => {
      const { sections, lines, note } = told((meta) => {
        staging().url = 'https://new.shop.test'
        meta.startUrl = 'https://new.shop.test'
      })
      expect(sections).toEqual(['environment', 'variables'])
      expect(lines).toEqual(['environment URL'])
      expect(note).toContain("The environment's URL is now https://new.shop.test.")
      expect(note).toContain('RENSHI_APP_URL is now `https://new.shop.test`.')
    })

    it.each<[string, (meta: SessionMeta) => void, string[], string[]]>([
      ['a name for the user', () => (settings.userName = 'Grace'), ['user'], []],
      ["the project's instructions", () => (project().instructions = 'Test in French.'), ['instructions'], ['project instructions']],
      ['a sign-in', () => (staging().httpSignIns = []), ['signIns'], ['HTTP sign-in']],
      ['a variable', () => (project().env = [{ key: 'API_BASE', value: 'https://b.shop.test', secret: false }]), ['variables'], ['variables']],
      ['a bookmark', () => (settings.privateBookmarks = []), ['browsers'], ['browsers']],
      ['a bookmark of an identity the project was not given', () => (settings.browserIdentities[2].bookmarks = [{ id: 'b3', name: 'Root', url: 'https://root.test' }]), [], []],
      ['an extension agents may use now', () => (settings.browserIdentities[0].extensions![1].agents = true), ['browsers'], ['browsers']],
      ['an extension turned on', () => delete settings.browserIdentities[0].extensions![2].off, ['browsers'], ['browsers']],
      ['an extension of an identity the project was not given', () => (settings.browserIdentities[2].extensions = settings.browserIdentities[0].extensions), [], []],
      ["a secret's value", () => (settings.env = [{ ...settings.env[0], value: 'other' }]), [], []],
      ["the environment's branch, which a worktree never says", () => (staging().branch = 'main'), [], []],
      ["a user's skill", () => (settings.skills = [{ id: 's', name: 'log-in', description: 'Sign in', body: 'x' }]), ['skills'], ['skills']],
      ['the last other chat closed', (meta) => (meta.chats = meta.chats.slice(0, 1)), ['workspace', 'chats'], []],
      ['this chat renamed', (meta) => (meta.chats[0].name = 'Login'), ['chats'], []]
    ])('%s', (_name, change, sections, lines) => {
      expect(told(change)).toMatchObject({ sections, lines })
    })

    it('lists the first 50 bookmarks of an identity, and how many more: one added past them is told as the count', () => {
      const pages = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Page ${i}`, url: `https://shop.test/${i}` }))
      settings.browserIdentities[0].bookmarks = pages(1200)
      const first = chat(1, QA_PROFILE_ID)
      const text = chatBriefing(session(first), first, { peers: [] }, connectors)
      expect(text).toContain('- Page 49: https://shop.test/49\n- and 1150 more, not listed\n')
      expect(text).not.toContain('Page 50:')
      // The private browsers' two are listed whole.
      expect(text).toContain('private:\n- Sign up: https://staging.shop.test/signup\n')
      expect(told(() => (settings.browserIdentities[0].bookmarks = pages(1201))).sections).toEqual(['browsers'])
    })

    it("lists an added skill's path only to the agents that do not load skills themselves", () => {
      const add = () => (settings.skills = [{ id: 's', name: 'log-in', description: 'Sign in', body: 'x' }])
      expect(told(add).note).toBe('Since your last message: the skill /renshi:log-in was added: Sign in')
      settings.skills = []
      expect(told(add, { provider: 'codex' }).note).toMatch(/\n# Project skills\n[^]*- log-in: Sign in \(.*SKILL\.md\)/)
    })

    it("a user's skill whose content only changed", () => {
      settings.skills = [{ id: 's', name: 'log-in', description: 'Sign in', body: 'x' }]
      const { note } = told(() => (settings.skills = [{ ...settings.skills[0], body: 'y' }]))
      expect(note).toBe('Since your last message: the skill /renshi:log-in was changed: load it again before you follow it.')
    })

    it('without a profile, only what its briefing has', () => {
      const all = (meta: SessionMeta) => {
        settings.userName = 'Grace'
        settings.skills = [{ id: 's', name: 'log-in', description: 'Sign in', body: 'x' }]
        settings.privateBookmarks = []
        staging().url = 'https://new.shop.test'
        meta.startUrl = 'https://new.shop.test'
        meta.chats = meta.chats.slice(0, 1)
      }
      expect(told(all, { profile: NO_PROFILE_ID })).toEqual({
        sections: ['environment'],
        lines: ['environment URL'],
        note: "Since your last message: the environment's URL is now https://new.shop.test."
      })
    })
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
