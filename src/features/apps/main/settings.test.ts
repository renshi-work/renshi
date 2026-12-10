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
