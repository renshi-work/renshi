import { describe, expect, it, vi } from 'vitest'
import type { AppItem, AppKeyDef } from '../shared'

// apps.ts reaches window and localStorage through the modules it loads.
vi.stubGlobal('window', { api: new Proxy({}, { get: () => () => undefined }), addEventListener: () => undefined })
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined })
const { appItemInstallationLabel, keyConnectedLine, keyRefusedLine } = await import('./apps')

const item = (app: string, installation?: string) => ({ app: { id: app, name: 'Linear' }, installation: installation && { id: installation, name: installation } }) as unknown as AppItem
const installation = (id: string, app: string) => ({ id, app, name: id, createdAt: 0, views: [] })

describe('appItemInstallationLabel', () => {
  it('names the installation only where the app has several', () => {
    const one = { apps: [installation('Linear', 'vqa/linear')] }
    const two = { apps: [installation('Linear', 'vqa/linear'), installation('Linear · Acme', 'vqa/linear')] }
    expect(appItemInstallationLabel(one, item('vqa/linear', 'Linear'))).toBeUndefined()
    expect(appItemInstallationLabel(two, item('vqa/linear', 'Linear · Acme'))).toBe('Linear · Acme')
    expect(appItemInstallationLabel(two, item('vqa/linear'))).toBeFalsy()
  })
})

describe('key lines', () => {
  it('says what a key is connected to, with what the check told', () => {
    expect(keyConnectedLine({ ok: true, account: 'Acme', user: 'Mara Keller' })).toBe('Connected to Acme as Mara Keller')
    expect(keyConnectedLine({ ok: true, account: 'Acme' })).toBe('Connected to Acme')
    expect(keyConnectedLine({ ok: true, user: 'Mara' })).toBe('Connected as Mara')
    expect(keyConnectedLine({ ok: true })).toBe('Connected')
  })

  const linear: AppKeyDef = { name: 'LINEAR_API_KEY', label: 'Linear API key', service: 'Linear' }
  const site: AppKeyDef = { name: 'JIRA_SITE', label: 'Site', format: 'site', secret: false, service: 'Jira' }
  const email: AppKeyDef = { name: 'JIRA_EMAIL', label: 'Email', secret: false, service: 'Jira' }
  const token: AppKeyDef = { name: 'JIRA_TOKEN', label: 'API token', service: 'Jira' }

  it('words a refusal as it was always worded', () => {
    expect(keyRefusedLine(linear, false)).toBe('Linear did not accept this key.')
    expect(keyRefusedLine(linear, true)).toBe('Linear no longer accepts this key')
    expect(keyRefusedLine({ name: 'KEY' }, false)).toBe('This key was not accepted.')
    expect(keyRefusedLine(site, false)).toBe('No Jira at this site.')
    expect(keyRefusedLine(token, false, [site, email, token])).toBe('Jira did not accept this email and token. The token may have expired.')
    expect(keyRefusedLine(token, true, [site, email, token])).toBe('Jira no longer accepts this token')
    expect(keyRefusedLine(email, false, [site, email, token])).toBe('Jira did not accept this email.')
  })
})
