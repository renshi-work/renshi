import { describe, expect, it } from 'vitest'
import { freeName, nameProblem, slugOfName, withSlugs } from './names'
import type { AppInstallation } from './types'

const app = (id: string, name: string, more: Partial<AppInstallation> = {}): AppInstallation => ({ id, app: `acme/${id}`, name, createdAt: 0, views: [], ...more })

describe('short names', () => {
  it('are made from the name as typed', () => {
    expect(slugOfName('Jira · Acme')).toBe('jira-acme')
    expect(slugOfName('Équipe 2')).toBe('equipe-2')
    expect(slugOfName('日本')).toBe('app')
    expect(slugOfName(`${'a'.repeat(39)} b`)).toBe('a'.repeat(39))
  })

  it('are given once to the apps installed before, the one with a connector keeping the name agents call it by', () => {
    const given = withSlugs([app('a', 'Linear'), app('b', 'Linear', { connector: {} }), app('c', 'Linear'), app('d', 'Odoo', { slug: 'erp' })])
    expect(given.map((a) => a.slug)).toEqual(['linear-2', 'linear', 'linear-3', 'erp'])
    expect(withSlugs(given)).toBe(given)
  })

  it('stay when the app is renamed, so a new app may not take them', () => {
    expect(nameProblem('Linear', [app('a', 'Tickets', { slug: 'linear' })])).toBe('Tickets is already installed. Choose another name.')
    expect(nameProblem('Tickets', [app('a', 'Tickets', { slug: 'linear' })])).toBeUndefined()
  })
})

describe('the name the dialog starts with', () => {
  it("is the app's, then the first number free", () => {
    expect(freeName('Linear', 'acme/a', [])).toBe('Linear')
    expect(freeName('Linear', 'acme/a', [app('a', 'Linear'), app('b', 'Linear 2')])).toBe('Linear 3')
    // Another app's: said under the field rather than worked around.
    expect(freeName('Linear', 'acme/z', [app('a', 'Linear')])).toBe('Linear')
  })

  it('stops where the number no longer fits in the short form', () => {
    const name = 'L'.repeat(80)
    expect(freeName(name, 'acme/a', [app('a', name)])).toContain(name)
  })
})
