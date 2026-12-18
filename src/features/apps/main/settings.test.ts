import { describe, expect, it } from 'vitest'
import type { AppInstallation, AppsSettingsPart } from '../shared'
import { appSettingsPatch } from './settings'

const jira: AppInstallation = {
  id: 'i1',
  app: 'you/jira-lite',
  name: 'Jira',
  createdAt: 1,
  views: [],
  keys: ['JIRA_SITE', 'JIRA_TOKEN'],
  keyValues: { JIRA_SITE: 'https://acme.atlassian.net' },
  keyChecks: { JIRA_TOKEN: { ok: true, account: 'acme' } },
  keyHosts: { JIRA_TOKEN: ['{{JIRA_SITE}}'] }
}
const settings = { apps: [jira], appRepositories: [], viewOrder: [] } as unknown as AppsSettingsPart

describe('app.rename', () => {
  it('changes the name and nothing else: keys, their hosts and checks stay', () => {
    const { apps } = appSettingsPatch(settings, { type: 'app.rename', installation: 'i1', name: '  Jira · Acme ' })
    expect(apps).toEqual([{ ...jira, name: 'Jira · Acme' }])
  })

  it('refuses an installation that is gone', () => {
    expect(() => appSettingsPatch(settings, { type: 'app.rename', installation: 'nope', name: 'x' })).toThrow(/not installed/)
  })
})

describe('app.preview.alerts', () => {
  const id = 'artifact:s1:a1'
  it("keeps a preview's own switches, general and per kind, beside its keys", () => {
    const withKeys = { ...settings, appPreviews: { [id]: { sessionId: 's1', artifactId: 'a1', keys: ['K'] } } } as AppsSettingsPart
    const first = appSettingsPatch(withKeys, { type: 'app.preview.alerts', id, patch: { banner: true } })
    const next = appSettingsPatch({ ...withKeys, ...first }, { type: 'app.preview.alerts', id, kind: 'mention', patch: { sound: false } })
    expect(next.appPreviews?.[id]).toEqual({ sessionId: 's1', artifactId: 'a1', keys: ['K'], alerts: { banner: true, kinds: { mention: { sound: false } } } })
    // An installation's switches are not touched.
    expect(next).not.toHaveProperty('notifications')
  })

  it('refuses what is not a preview', () => {
    expect(() => appSettingsPatch(settings, { type: 'app.preview.alerts', id: 'i1', patch: { list: false } })).toThrow(/Not a preview/)
  })
})

describe("an app's servers", () => {
  const tools = [{ name: 'save_issue' }]
  const older = { ...jira, connector: { tools, access: { save_issue: 'allow' as const }, agents: { claude: 'ours' as const } } }
  const apply = (part: AppsSettingsPart, action: Parameters<typeof appSettingsPatch>[1]) => ({ ...part, ...appSettingsPatch(part, action) })

  it('keep the choices made when an app had one, and write that one where an older Renshi reads it', () => {
    const next = apply({ ...settings, apps: [older] }, { type: 'app.connector.access', installation: 'i1', server: 'default', access: { save_issue: 'off', unknown: 'allow' } })
    const state = { tools, access: { save_issue: 'off' }, agents: { claude: 'ours' } }
    expect(next.apps[0]).toMatchObject({ connectors: { default: state }, connector: state })
  })

  it('change one at a time, the others as they were', () => {
    const several = { ...jira, connectors: { default: { tools }, sentry: { tools, access: { save_issue: 'off' as const } } } }
    const off = apply({ ...settings, apps: [several] }, { type: 'app.connector.off', installation: 'i1', server: 'sentry', off: true })
    expect(off.apps[0].connectors).toEqual({ default: { tools }, sentry: { tools, access: { save_issue: 'off' }, off: true } })
    const on = apply(off, { type: 'app.connector.off', installation: 'i1', server: 'sentry', off: false })
    expect(on.apps[0].connectors).toEqual(several.connectors)
    const picked = apply(on, { type: 'app.connector.agent', installation: 'i1', server: 'sentry', provider: 'codex', use: 'ours' })
    expect(picked.apps[0].connectors?.sentry.agents).toEqual({ codex: 'ours' })
    expect(picked.apps[0].connectors?.default).toEqual({ tools })
  })

  it("are a preview's too, and refused under what is not a name", () => {
    const id = 'artifact:s1:a1'
    const next = apply(settings, { type: 'app.connector.off', installation: id, server: 'releases', off: true })
    expect(next.appPreviews?.[id]).toEqual({ sessionId: 's1', artifactId: 'a1', connectors: { releases: { off: true } }, connector: undefined })
    for (const server of ['', '__proto__', 'Linear', 'a/b', 'x'.repeat(21)]) expect(() => appSettingsPatch(settings, { type: 'app.connector.off', installation: 'i1', server, off: true })).toThrow(/Not a server's name/)
    expect(() => appSettingsPatch(settings, { type: 'app.connector.seen', installation: 'nope', server: 'default' })).toThrow(/not installed/)
  })
})

describe('app.views.pin', () => {
  const view = (id: string, place: 'sessions' | 'sidebar', projects?: string[]) => ({ id, name: id, path: '/', place, ...(projects && { projects }) })
  const testing = { ...jira, id: 'i2', app: 'vqa/testing', views: [view('all', 'sessions'), view('shop', 'sessions', ['/shop']), view('side', 'sidebar')] }
  const facts = (repository?: boolean) => ({ manifest: () => ({ repository }) as never, project: (path: string) => ({ path, name: path, addedAt: 1, git: path !== '/notes' }) })
  const pin = (projects: string[], repository?: boolean) => appSettingsPatch({ ...settings, apps: [testing] }, { type: 'app.views.pin', projects }, facts(repository))

  it('keeps a view in "All projects" to those there before, so a new project starts without it', () => {
    expect(pin(['/shop', '/notes']).apps?.[0].views).toEqual([view('all', 'sessions', ['/shop', '/notes', 'no-project']), view('shop', 'sessions', ['/shop']), view('side', 'sidebar')])
  })

  it('leaves out the projects the app cannot be in', () => {
    expect(pin(['/shop', '/notes'], true).apps?.[0].views[0].projects).toEqual(['/shop'])
  })

  it('changes nothing for a first project, nor when no view is in "All projects"', () => {
    expect(pin([])).toEqual({})
    expect(pin(['no-project'])).toEqual({})
    expect(appSettingsPatch({ ...settings, apps: [jira] }, { type: 'app.views.pin', projects: ['/shop'] }, facts())).toEqual({})
  })
})

describe("app.setting: Renshi's own for an app with write", () => {
  const facts = (write: boolean) => ({ manifest: () => ({ id: 'you/jira-lite', name: 'Jira', version: '1.0.0', ...(write && { write: true }) }) as never, project: () => undefined })

  it('keeps the writing agent an app with write is given', () => {
    const { apps } = appSettingsPatch(settings, { type: 'app.setting', installation: 'i1', id: 'renshi.writingAgent', value: 'copilot' }, facts(true))
    expect(apps?.[0].settings).toEqual({ app: { 'renshi.writingAgent': 'copilot' } })
  })

  it('refuses it for an app without write, and an agent that does not write', () => {
    expect(() => appSettingsPatch(settings, { type: 'app.setting', installation: 'i1', id: 'renshi.writingAgent', value: 'copilot' }, facts(false))).toThrow(/has no setting/)
    expect(() => appSettingsPatch(settings, { type: 'app.setting', installation: 'i1', id: 'renshi.writingAgent', value: 'codex' }, facts(true))).toThrow(/not a choice/)
  })
})
