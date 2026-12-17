import { describe, expect, it } from 'vitest'
import type { AppListing } from '../../shared'
import { appFactLine, appLicense, appPublisher, appSource, installListing, uninstallLine } from './app-facts'

const listing = (app: Partial<AppListing> & { id: string }): AppListing => ({ manifest: { name: 'App' }, included: false, owner: false, history: [], ...app })
const acme = { id: 'acme', name: 'acme/renshi-apps', url: 'https://github.com/acme/renshi-apps' }

describe('the facts of an app', () => {
  it('included: Neocap SRL, included with Renshi, its license', () => {
    const app = listing({ id: 'vqa/linear', included: true, author: 'Neocap SRL', manifest: { name: 'Linear', license: 'Apache-2.0' } })
    expect(appSource(app)).toEqual({ kind: 'included', text: 'Included with Renshi' })
    expect(appPublisher(app)).toBe('Neocap SRL')
    expect(appFactLine(app)).toEqual(['Neocap SRL', 'Included with Renshi', 'Apache-2.0'])
  })

  it('the user’s own, never shared: you, not shared, no license', () => {
    const app = listing({ id: 'you/release-notes', owner: true })
    expect(appSource(app)).toEqual({ kind: 'own', text: 'Yours, not shared' })
    expect(appPublisher(app)).toBe('You')
    expect(appLicense(app)).toBe('No license')
    expect(appFactLine(app)).toEqual(['You · not shared', 'No license'])
  })

  it('shared by the user: their name and the repository', () => {
    const app = listing({ id: 'acme/standup', owner: true, author: 'Sam Rivera', repository: acme })
    expect(appSource(app)).toEqual({ kind: 'repository', text: 'acme/renshi-apps', repository: acme })
    expect(appFactLine(app)).toEqual(['Sam Rivera', 'acme/renshi-apps', 'No license'])
  })

  it('from a repository, under MIT', () => {
    const app = listing({ id: 'acme/flaky-tests', author: 'Mara Keller', repository: acme, manifest: { name: 'Flaky tests', license: 'MIT' } })
    expect(appFactLine(app)).toEqual(['Mara Keller', 'acme/renshi-apps', 'MIT'])
  })

  it('names nobody when no publisher is known', () => {
    const app = listing({ id: 'acme/bugs', author: '  ', repository: acme })
    expect(appPublisher(app)).toBeUndefined()
    expect(appFactLine(app)[0]).toBe('Unknown publisher')
  })

  it('says "LICENSE file" when only a file says, or package.json points to one', () => {
    expect(appLicense(listing({ id: 'acme/a', licenseFile: true }))).toBe('LICENSE file')
    expect(appLicense(listing({ id: 'acme/a', manifest: { name: 'A', license: 'SEE LICENSE IN LICENSE.md' } }))).toBe('LICENSE file')
    expect(appLicense(listing({ id: 'acme/a', licenseFile: true, manifest: { name: 'A', license: 'MIT' } }))).toBe('MIT')
  })

  it('an installed app of a repository no longer followed: "Git repository"', () => {
    const app = listing({ id: 'gone/flaky-tests', author: 'Mara Keller' })
    expect(appSource(app)).toEqual({ kind: 'repository', text: 'Git repository' })
    expect(appFactLine(app)).toEqual(['Mara Keller', 'Git repository', 'No license'])
  })
})

describe('installListing', () => {
  const linear = listing({ id: 'vqa/linear', included: true })
  it('takes the app’s listing', () => {
    expect(installListing('vqa/linear', [linear], { name: 'Linear' })).toBe(linear)
  })

  it('makes one for the user’s own app not listed yet, and none for any other', () => {
    expect(installListing('you/notes', [linear], { name: 'Notes', license: 'MIT' })).toEqual({ id: 'you/notes', manifest: { name: 'Notes', license: 'MIT' }, included: false, owner: true, history: [] })
    expect(installListing('you/notes', [linear], null)).toBeUndefined()
    expect(installListing('acme/flaky', [linear], { name: 'Flaky' })).toBeUndefined()
  })
})

describe('what Uninstall says', () => {
  const testing = { places: ['sessions' as const], repository: true, single: true, mcp: { tests: { tools: 'mcp/tests.ts' } } }
  it('an app in sessions with tools and skills that keeps what it saved', () => {
    expect(uninstallLine(testing, { views: 1, skills: 2, others: false })).toBe('Its tab, its tools and its skills go with it. What it saved is kept.')
    expect(uninstallLine({ ...testing, mcp: undefined }, { views: 2, skills: 1, others: false })).toBe('Its tabs and its skill go with it. What it saved is kept.')
  })
  it('any other app: its views, its data and its keys; the other installations stay', () => {
    expect(uninstallLine({}, { views: 0, skills: 0, others: false })).toBe('Its views, its data and its keys go with it.')
    expect(uninstallLine({ mcp: { default: { url: 'https://mcp.linear.app/mcp' } } }, { views: 3, skills: 1, others: true })).toBe(
      'Its views, its tools, its skill, its data and its keys go with it. The other installations of the app stay.'
    )
  })
})
