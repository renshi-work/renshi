import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { STARTER_PROFILES, withLegacyTools } from '../../shared/profiles'
import { settingsFromFile } from './load'

const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, 'fixtures', `${name}.json`), 'utf8')) as Record<string, unknown>
const FIXTURES = ['early-file', 'legacy-projects', 'current', 'before-renshi']
const starterIds = STARTER_PROFILES.map((p) => p.id)

describe('settingsFromFile', () => {
  it('gives the defaults for an empty file', () => {
    expect(settingsFromFile({})).toEqual(DEFAULT_SETTINGS)
  })

  it('starts a new install on no model: each agent’s CLI default, once read', () => {
    const fresh = settingsFromFile({})
    expect(fresh.loadout).toEqual([])
    expect(Object.values(fresh.agents).map((a) => a.model)).toEqual(['', '', '', ''])
  })

  it('keeps the models a file saved, as picked', () => {
    const saved = settingsFromFile({ agents: { codex: { model: 'gpt-6-sol', effort: 'low' } }, loadout: [{ provider: 'codex', model: 'gpt-6-sol', effort: 'low', fast: false }] })
    expect(saved.agents.codex).toMatchObject({ model: 'gpt-6-sol', effort: 'low' })
    expect(saved.loadout).toEqual([{ provider: 'codex', model: 'gpt-6-sol', effort: 'low', fast: false }])
  })

  describe('the default permission mode', () => {
    it('is Auto on a new install', () => {
      expect(settingsFromFile({})).toMatchObject({ defaultPermissionMode: 'auto', autoPermissionDefault: true })
    })

    it('moves a file saved before Auto was the default from Ask first to Auto, once', () => {
      const once = settingsFromFile({ defaultPermissionMode: 'ask' })
      expect(once).toMatchObject({ defaultPermissionMode: 'auto', autoPermissionDefault: true })
      expect(settingsFromFile(JSON.parse(JSON.stringify(once)) as Record<string, unknown>).defaultPermissionMode).toBe('auto')
    })

    it('keeps Ask first chosen after the move', () => {
      const migrated = settingsFromFile({ defaultPermissionMode: 'ask' })
      const chosen = JSON.parse(JSON.stringify({ ...migrated, defaultPermissionMode: 'ask' })) as Record<string, unknown>
      expect(settingsFromFile(chosen).defaultPermissionMode).toBe('ask')
    })

    it('keeps any other mode saved before', () => {
      for (const mode of ['acceptEdits', 'bypass'] as const) expect(settingsFromFile({ defaultPermissionMode: mode }).defaultPermissionMode).toBe(mode)
    })
  })

  it.each(FIXTURES)('leaves an already loaded file as it is (%s): the migrations run at every launch', (name) => {
    const once = settingsFromFile(fixture(name))
    expect(settingsFromFile(JSON.parse(JSON.stringify(once)) as Record<string, unknown>)).toEqual(once)
  })

  it('gives tracing its defaults when the saved value is not one it knows', () => {
    expect(settingsFromFile({ tracing: 'on' }).tracing).toEqual(DEFAULT_SETTINGS.tracing)
    expect(settingsFromFile({ tracing: { enabled: 'yes', tool: 'jaeger' } }).tracing).toEqual(DEFAULT_SETTINGS.tracing)
    expect(DEFAULT_SETTINGS.tracing.enabled).toBe(false)
  })

  it('gives each installed app a short name once: what its connector was called, which a rename leaves alone', () => {
    const app = (id: string, name: string) => ({ id, app: 'vqa/linear', name, createdAt: 0, views: [] })
    const once = settingsFromFile({ apps: [app('a', 'Linear · Acme'), app('b', 'Linear · Acme')] })
    expect(once.apps.map((a) => a.slug)).toEqual(['linear-acme', 'linear-acme-2'])
    const renamed = { ...once, apps: once.apps.map((a) => ({ ...a, name: 'Other' })) }
    expect(settingsFromFile(JSON.parse(JSON.stringify(renamed)) as Record<string, unknown>).apps.map((a) => a.slug)).toEqual(['linear-acme', 'linear-acme-2'])
  })

  it('keeps fields it does not know (a newer Renshi wrote them)', () => {
    expect(settingsFromFile(fixture('current'))).toMatchObject({ theme: 'system', futureField: { from: 'a newer Renshi' } })
  })

  describe('an early file', () => {
    const settings = settingsFromFile(fixture('early-file')) as ReturnType<typeof settingsFromFile> & Record<string, unknown>

    it('drops the Downloads copy folder', () => {
      expect(settings).not.toHaveProperty('downloads')
    })

    it('turns the finished-session sound into its two settings', () => {
      expect(settings).toMatchObject({ soundOnFinish: true, notificationSound: 'Ping' })
    })

    it('turns the yes-or-no notifications into the app notification settings', () => {
      expect(settings.notifications).toEqual({ apps: {}, views: [] })
    })

    it('puts the built-in profiles first when the default was one of them, then the user’s own', () => {
      expect(settings.profiles.map((p) => p.id)).toEqual([...starterIds, 'own-1'])
      expect(settings.defaultProfile).toBe('builtin:general')
      expect(settings.starterProfiles).toEqual(starterIds)
    })

    it('renames the old tool and variable names in skill bodies', () => {
      expect(settings.skills[0]!.body).toBe('Call set_project_instructions, then read $RENSHI_APP_URL.')
    })

    it('moves a skill’s projects to every skill’s, the same projects selected, and every project for the others', () => {
      expect(settings.skills.map((s) => 'projects' in s)).toEqual([false, false])
      expect(settings.skillProjects).toEqual({ 'skill-2': { all: false, projects: ['/work/shop', '/work/blog'] } })
    })

    it('moves views from the Inbox to the sidebar, after the ones already there', () => {
      expect(settings.apps[0]!.views.map((v) => [v.id, v.place])).toEqual([
        ['view-side', 'sidebar'],
        ['view-inbox', 'sidebar']
      ])
      expect(settings.viewOrder).toEqual(['view-side', 'view-inbox'])
    })

    it('keeps the Inbox’s own fields for older versions', () => {
      expect(settings.inboxLayout).toBe('split')
    })
  })

  describe('projects saved before environments and variables', () => {
    const { projects } = settingsFromFile(fixture('legacy-projects'))

    it('turns an App URL and base branch into a Default environment', () => {
      const shop = projects['/work/shop']!
      expect(shop.environments).toEqual([{ id: 'default', name: 'Default', url: 'https://shop.test', branch: 'develop' }])
      expect(shop).not.toHaveProperty('startUrl')
      expect(shop).not.toHaveProperty('baseBranch')
    })

    it('renames OC_* in scripts and instructions', () => {
      expect(projects['/work/shop']).toMatchObject({
        setupScript: 'cd $RENSHI_ROOT_PATH && pnpm install',
        runScript: 'pnpm dev --cwd $RENSHI_WORKSPACE_PATH',
        instructions: 'The app runs at $RENSHI_APP_URL.'
      })
    })

    it('turns typed sign-in credentials into environment variables, around the names already taken', () => {
      const [staging] = projects['/work/admin']!.environments!
      expect(staging!.httpSignIns).toEqual([
        { id: 's1', address: 'https://staging.admin.test', username: 'HTTP_USERNAME_2', password: 'HTTP_PASSWORD' },
        { id: 's2', address: 'https://api.admin.test', username: 'API_USER', password: 'API_PASS' }
      ])
      expect(staging!.env).toEqual([
        { key: 'HTTP_USERNAME_2', value: 'basic-user', description: 'HTTP sign-in username for https://staging.admin.test', secret: false },
        { key: 'HTTP_PASSWORD', value: 'basic-pass', description: 'HTTP sign-in password for https://staging.admin.test' }
      ])
    })
  })

  describe('a file saved before the rename to Renshi', () => {
    const settings = settingsFromFile(fixture('before-renshi'))

    it('renames the app’s variables and skills’ commands in scripts and instructions', () => {
      expect(settings.projects['/work/shop']).toMatchObject({
        setupScript: 'cd "$RENSHI_ROOT_PATH" && pnpm install',
        runScript: 'pnpm dev --cwd $RENSHI_WORKSPACE_PATH',
        instructions: 'Run /renshi:smoke on $RENSHI_ENVIRONMENT. Clones live in ~/vqa/repos.'
      })
    })

    it('renames them in the user’s skills and profiles, and leaves the user’s own variables alone', () => {
      expect(settings.skills[0]).toMatchObject({ description: 'After /renshi:draft-test-cases', body: 'Open $RENSHI_APP_URL and keep $VQA_TOKEN as it is.' })
      expect(settings.profiles.find((p) => p.id === 'own-1')!.instructions).toBe('Start with /renshi:draft-test-cases, then open $RENSHI_APP_URL.')
    })
  })

  describe('profiles', () => {
    it('starts a file without profiles with the starter profiles', () => {
      expect(settingsFromFile({ theme: 'dark' }).profiles).toEqual(STARTER_PROFILES.map(withLegacyTools))
    })

    it('keeps a deleted starter profile deleted', () => {
      const settings = settingsFromFile(fixture('current'))
      expect(settings.profiles.map((p) => p.id)).toEqual(['builtin:qa'])
      expect(settingsFromFile(JSON.parse(JSON.stringify(settings)) as Record<string, unknown>).profiles.map((p) => p.id)).toEqual(['builtin:qa'])
    })

    it('adds a starter profile the file was never given, once, after the user’s own', () => {
      const file = { starterProfiles: ['builtin:qa', 'builtin:general'], defaultProfile: 'own-1', profiles: [{ id: 'own-1', name: 'Mine', description: '', instructions: '', tools: { browser: true, results: true, artifacts: true } }] }
      const ids = settingsFromFile(file).profiles.map((p) => p.id)
      expect(ids).toEqual(['own-1', ...starterIds.filter((id) => !['builtin:qa', 'builtin:general'].includes(id))])
    })

    it('loads profiles saved with the old tool switches, turns them all on, and rewrites General’s old description', () => {
      const general = {
        id: 'builtin:general',
        name: 'General',
        description: 'A coding assistant for the project, without the browser or test reporting.',
        instructions: 'Help.',
        tools: { browser: false, results: false, artifacts: true }
      }
      const own = { id: 'own-1', name: 'Mine', description: 'Mine, as I wrote it.', instructions: '', tools: { browser: false, results: false, artifacts: false } }
      const profiles = settingsFromFile({ starterProfiles: starterIds, profiles: [general, own] }).profiles
      // Older versions still read `tools`: written back all on, never read by this one.
      const on = { browser: true, results: true, artifacts: true }
      expect(profiles).toEqual([
        { id: 'builtin:general', name: 'General', description: 'A coding assistant for the project.', instructions: 'Help.', tools: on },
        { id: 'own-1', name: 'Mine', description: 'Mine, as I wrote it.', instructions: '', tools: on }
      ])
      // Loading it again changes nothing.
      expect(settingsFromFile(JSON.parse(JSON.stringify({ starterProfiles: starterIds, profiles })) as Record<string, unknown>).profiles).toEqual(profiles)
    })

    it('writes every profile with all the tools older versions read, starters and new ones included', () => {
      const on = { browser: true, results: true, artifacts: true }
      for (const file of [{}, { starterProfiles: ['builtin:qa'], profiles: [] }, { defaultProfile: 'builtin:qa' }]) {
        const { profiles } = settingsFromFile(file)
        expect(profiles.length).toBeGreaterThan(0)
        for (const p of profiles) expect((p as unknown as { tools: unknown }).tools).toEqual(on)
      }
    })

    it('falls back to the default profile when none is saved', () => {
      expect(settingsFromFile({ defaultProfile: '' }).defaultProfile).toBe(DEFAULT_SETTINGS.defaultProfile)
    })
  })

  describe('where links open', () => {
    const browserIdentities = [{ id: 'work', name: 'Work', createdAt: 1 }]
    const linksOpenIn = (saved?: unknown) => settingsFromFile({ browserIdentities, ...(saved !== undefined && { linksOpenIn: saved }) }).linksOpenIn

    it('is the main browser in a file saved before the setting, or one that makes no sense', () => {
      for (const saved of [undefined, null, 'work', {}, { kind: 'chrome' }, { kind: 'identity' }]) expect(linksOpenIn(saved)).toEqual({ kind: 'main' })
    })

    it('is kept as chosen', () => {
      for (const saved of [{ kind: 'main' }, { kind: 'private' }, { kind: 'private', deleted: 'Admin' }, { kind: 'identity', identity: 'work' }]) expect(linksOpenIn(saved)).toEqual(saved)
    })

    it('is Private when the identity is gone (an older Renshi deleted it), and stays so', () => {
      const once = linksOpenIn({ kind: 'identity', identity: 'gone' })
      expect(once).toEqual({ kind: 'private', deleted: '' })
      expect(linksOpenIn(once)).toEqual(once)
    })
  })

  describe('browser identities given to projects (Allow / Ask / Never before)', () => {
    const identities = [
      { id: 'admin', name: 'Admin', createdAt: 1 },
      { id: 'customer', name: 'Customer', createdAt: 1 }
    ]
    const file = (projects: Record<string, unknown>, browserIdentities: unknown[] = identities) => ({ browserIdentities, projects })
    const lookups: string[] = []
    const lastUse = (visits: Record<string, number>) => (identity: string) => {
      lookups.push(identity)
      return visits
    }

    it('gives Allow and Ask identities, takes Never out, and unsets an emptied list', () => {
      const { projects } = settingsFromFile(
        file({
          '/a': { browserIdentities: [{ identity: 'admin', agentAccess: 'allow' }, { identity: 'customer', agentAccess: 'ask' }] },
          '/b': { browserIdentities: [{ identity: 'admin', agentAccess: 'never' }] }
        })
      )
      expect(projects['/a'].browserIdentities).toEqual([{ identity: 'admin' }, { identity: 'customer' }])
      expect(projects['/b'].browserIdentities).toBeUndefined()
    })

    it('keeps a single text, and identical texts, as the identity’s description', () => {
      const { browserIdentities } = settingsFromFile(
        file({
          '/a': { browserIdentities: [{ identity: 'admin', agentAccess: 'ask', description: ' Shop admin ' }, { identity: 'customer', agentAccess: 'ask', description: 'Buyer' }] },
          '/b': { browserIdentities: [{ identity: 'admin', agentAccess: 'allow', description: 'Shop admin' }, { identity: 'customer', agentAccess: 'never' }] }
        })
      )
      expect(browserIdentities.map((i) => i.description)).toEqual(['Shop admin', 'Buyer'])
    })

    it('keeps the text of the project that browsed on the identity last when texts differ, else the first project’s', () => {
      const projects = {
        '/a': { browserIdentities: [{ identity: 'admin', agentAccess: 'ask', description: 'Admin of A' }] },
        '/b': { browserIdentities: [{ identity: 'admin', agentAccess: 'ask', description: 'Admin of B' }] },
        '/c': { browserIdentities: [{ identity: 'admin', agentAccess: 'ask' }] }
      }
      lookups.length = 0
      expect(settingsFromFile(file(projects), lastUse({ '/a': 10, '/b': 20, '/c': 30 })).browserIdentities[0].description).toBe('Admin of B')
      expect(lookups).toEqual(['admin'])
      expect(settingsFromFile(file(projects), lastUse({})).browserIdentities[0].description).toBe('Admin of A')
      expect(settingsFromFile(file(projects)).browserIdentities[0].description).toBe('Admin of A')
    })

    it('keeps an identity’s own description', () => {
      const { browserIdentities } = settingsFromFile(
        file({ '/a': { browserIdentities: [{ identity: 'admin', agentAccess: 'ask', description: 'Old' }] } }, [{ ...identities[0], description: 'Own' }])
      )
      expect(browserIdentities[0].description).toBe('Own')
    })

    it('leaves a migrated file as it is, without reading the history', () => {
      const once = settingsFromFile(
        file({
          '/a': { browserIdentities: [{ identity: 'admin', agentAccess: 'ask', description: 'A' }] },
          '/b': { browserIdentities: [{ identity: 'admin', agentAccess: 'ask', description: 'B' }] }
        }),
        lastUse({ '/b': 1 })
      )
      expect(once.browserIdentities[0].description).toBe('B')
      lookups.length = 0
      expect(settingsFromFile(JSON.parse(JSON.stringify(once)) as Record<string, unknown>, lastUse({ '/a': 1 }))).toEqual(once)
      expect(lookups).toEqual([])
    })

    it('migrates the legacy fixture', () => {
      const settings = settingsFromFile(fixture('legacy-projects'))
      expect(settings.projects['/work/shop'].browserIdentities).toEqual([{ identity: 'admin' }])
      expect(settings.browserIdentities[0].description).toBe('Shop admin')
    })
  })
})
