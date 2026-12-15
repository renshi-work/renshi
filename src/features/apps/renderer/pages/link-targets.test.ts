import { describe, expect, it } from 'vitest'
import type { AppInstallation, AppListing, AppPageDef } from '../../shared'
import { lastUsedByItem, linkInstallations, linkTargets, MAX_USED_LINKS, rememberUsed, type UsedLink } from './link-targets'

const app = (id: string, name: string, pages?: AppPageDef[]) => ({ id, manifest: { name, pages }, included: true, owner: false, history: [] }) as AppListing
const installation = (id: string, of: string, name: string, keyValues?: Record<string, string>): AppInstallation => ({ id, app: of, name, createdAt: 0, keyValues, views: [] })

const apps = [
  app('vqa/linear', 'Linear', [{ name: 'Issue', path: '/issues/:key', url: 'https://linear.app/*/issue/:key/*' }]),
  app('vqa/jira', 'Jira', [{ name: 'Ticket', path: '/tickets/:key', url: '{{SITE}}/browse/:key' }]),
  app('you/triage', 'Triage', [{ name: 'Issue', path: '/triage/:key', url: 'https://linear.app/*/issue/:key/*' }]),
  app('you/notes', 'Notes')
]
const linear = installation('l1', 'vqa/linear', 'Linear')
const acme = installation('l2', 'vqa/linear', 'Linear · Acme')
const sandbox = installation('l3', 'vqa/linear', 'Sandbox')
const ISSUE = 'https://linear.app/acme/issue/ENG-12/fix-the-login'

const targets = (installations: AppInstallation[], href: string, used: UsedLink[] = []) => {
  const known = linkInstallations(installations, apps)
  return linkTargets(known, lastUsedByItem(known, used), href).map((t) => [t.installation.id, t.path, t.label])
}

describe('linkTargets', () => {
  it('finds the installations whose app declares the link, none for any other', () => {
    expect(targets([linear], ISSUE)).toEqual([['l1', '/issues/ENG-12', undefined]])
    expect(targets([linear], 'https://linear.app/acme/inbox')).toEqual([])
    expect(targets([installation('n', 'you/notes', 'Notes'), installation('x', 'gone/app', 'Gone')], ISSUE)).toEqual([])
    expect(linkInstallations([linear], null)).toEqual([])
  })

  it('reads each installation\'s own plain keys', () => {
    const globex = installation('j2', 'vqa/jira', 'Globex', { SITE: 'https://globex.atlassian.net' })
    const jira = installation('j1', 'vqa/jira', 'Acme', { SITE: 'https://acme.atlassian.net' })
    // Only one of the two opens it: its name tells nothing apart.
    expect(targets([jira, globex], 'https://globex.atlassian.net/browse/WEB-3')).toEqual([['j2', '/tickets/WEB-3', undefined]])
  })

  it('names the installations of an app that has several for the link, by what their names add to the app\'s', () => {
    expect(targets([linear, acme, sandbox], ISSUE).map((t) => t[2])).toEqual([undefined, 'Acme', 'Sandbox'])
    expect(targets([linear, installation('t', 'you/triage', 'My triage')], ISSUE).map((t) => t[2])).toEqual([undefined, undefined])
    expect(targets([linear, installation('l4', 'vqa/linear', 'Linearity')], ISSUE).map((t) => t[2])).toEqual([undefined, 'Linearity'])
  })

  it('puts the installation the agent last used for the item first, whatever the rest of the address says', () => {
    const used = rememberUsed([], 'l3', ['https://linear.app/acme/issue/ENG-12'])
    expect(targets([linear, acme, sandbox], ISSUE, used).map((t) => t[0])).toEqual(['l3', 'l1', 'l2'])
    expect(targets([linear, acme, sandbox], 'https://linear.app/acme/issue/ENG-13', used).map((t) => t[0])).toEqual(['l1', 'l2', 'l3'])
    expect(targets([linear, acme, sandbox], ISSUE, rememberUsed(used, 'l2', [ISSUE])).map((t) => t[0])).toEqual(['l2', 'l1', 'l3'])
  })
})

describe('what the connectors named', () => {
  it('says the same while the answers are the same', () => {
    const known = linkInstallations([linear, acme], apps)
    const other = 'https://linear.app/acme/issue/ENG-13'
    const once = rememberUsed([], 'l2', [ISSUE, other])
    const json = JSON.stringify(lastUsedByItem(known, once))
    expect(JSON.stringify(lastUsedByItem(known, rememberUsed(once, 'l2', [ISSUE])))).toBe(json)
    // The first in settings order used last: as if none had been.
    expect(lastUsedByItem(known, rememberUsed([], 'l1', [ISSUE]))).toEqual({})
    // Nothing to choose between, or a link the connector's own installation does not open.
    expect(lastUsedByItem(linkInstallations([acme], apps), once)).toEqual({})
    expect(lastUsedByItem(known, rememberUsed([], 'elsewhere', [ISSUE]))).toEqual({})
  })

  it('keeps each item once and the newest only', () => {
    expect(rememberUsed([], 'l1', [])).toEqual([])
    const once = rememberUsed([], 'l1', [ISSUE, ISSUE])
    expect(once).toHaveLength(1)
    expect(rememberUsed(once, 'l1', [])).toBe(once)
    const many = rememberUsed(once, 'l2', Array.from({ length: MAX_USED_LINKS }, (_, i) => `https://linear.app/acme/issue/ENG-${i}`))
    expect(many).toHaveLength(MAX_USED_LINKS)
    expect(many.some((u) => u.installationId === 'l1')).toBe(false)
  })
})
