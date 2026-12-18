import { describe, expect, it } from 'vitest'
import { addingLine, consentWords, gapsLine, projectExtensions, removeWords } from './extension-copy'
import type { ExtensionConsent } from './extensions'

const OP = 'aeblfdkhhhdcdjpifhhbdiojplfjncoa'
const consent = (over: Partial<ExtensionConsent> = {}): ExtensionConsent => ({
  identity: { id: 'work', name: 'Work' },
  projects: ['harbour-ops', 'harbourline-website'],
  extension: { id: OP, name: '1Password', version: '8.11.4', source: 'store' },
  can: ['Read and change your data on every site you open in Work'],
  gaps: [],
  support: 'full',
  ...over
})
const UNLOCK = { what: 'Unlocking with the 1Password app or Touch ID.', why: 'Renshi can’t connect an extension to another app.', works: 'Signing in to your account.' }

describe('the consent’s words (2b, 2f, 4k)', () => {
  it('asks once, names the identity and its projects, says agents can’t use it', () => {
    const words = consentWords(consent())
    expect(words.title).toBe('Add 1Password to Work?')
    expect(words.source).toBe('1Password 8.11.4, from the Chrome Web Store.')
    expect(words.scope).toBe('It runs in every Work browser, in harbour-ops and harbourline-website. Agents can’t use it unless you say so.')
    expect(words.callout).toBeUndefined()
    expect(words.action).toBe('Add extension')
    expect(consentWords(consent({ projects: [], extension: { ...consent().extension, source: 'unpacked' } })).scope).toBe(
      'It runs in every Work browser. Agents can’t use it unless you say so.'
    )
  })

  it('warns of one feature that doesn’t work (2b), and of most of it with “Add anyway” (2f)', () => {
    const one = consentWords(consent({ gaps: [UNLOCK], support: 'partial' }))
    expect(one.callout).toMatchObject({ tone: 'warning', title: 'One feature of this extension doesn’t work in Renshi', lines: [] })
    expect(one.action).toBe('Add extension')
    const most = consentWords(consent({ gaps: [{ ...UNLOCK, works: 'Its settings and your library of recordings.' }], support: 'most-missing' }))
    expect(most.callout?.title).toBe('Most of this extension doesn’t work in Renshi')
    expect(most.callout?.lines).toEqual(['What is left: its settings and your library of recordings.'])
    expect(most.action).toBe('Add anyway')
  })

  it('refuses what cannot load, with no way to add it', () => {
    const words = consentWords(consent({ refused: 'It is a Manifest V2 extension, which Chrome no longer runs.', support: 'none' }))
    expect(words.action).toBeNull()
    expect(words.scope).toBe('')
    expect(words.callout).toMatchObject({ tone: 'destructive', lines: ['It is a Manifest V2 extension, which Chrome no longer runs.'] })
  })

  it('reviews an update that asks for more', () => {
    const words = consentWords(consent({ update: true, can: ['Read your bookmarks'] }))
    expect(words.title).toBe('Update 1Password in Work?')
    expect(words.canLabel).toBe('Now it also asks to')
    expect(words.action).toBe('Update and turn on')
  })

  it('says agents can use one they can, with the warning (4f)', () => {
    const words = consentWords(consent({ update: true, agents: true, can: ['Read your bookmarks'] }))
    expect(words.scope).toBe('It runs in every Work browser, in harbour-ops and harbourline-website. Agents can use it, in the browsers a chat controls too.')
    expect(words.notices).toEqual([expect.objectContaining({ tone: 'warning', title: 'An agent could sign in with your passwords' })])
    expect(consentWords(consent({ update: true, can: [] })).notices).toEqual([])
    const other = consentWords(consent({ update: true, agents: true, extension: { ...consent().extension, id: 'b'.repeat(32), name: 'Dark Reader' } }))
    expect(other.notices[0]).toMatchObject({ title: 'Agents can use it', lines: [expect.stringContaining('Dark Reader stays in the browsers a chat controls')] })
  })

  it('names an unpacked folder, and warns when agents work there', () => {
    const unpacked = { ...consent().extension, name: 'Fake Vault', version: '1.0.0', source: 'unpacked' as const, folder: '~/code/fake-vault' }
    const words = consentWords(consent({ extension: unpacked, workFolder: 'harbour-ops' }))
    expect(words.source).toBe('Fake Vault 1.0.0, unpacked from ~/code/fake-vault: not from the Chrome Web Store.')
    expect(words.notices).toEqual([
      {
        tone: 'warning',
        title: 'An agent could change this extension',
        gaps: [],
        lines: ['Its folder is inside harbour-ops, where agents work. What they change there runs in every Work browser once it loads again.']
      }
    ])
    expect(consentWords(consent({ extension: unpacked, update: true })).source).toBe(
      'Fake Vault 1.0.0 in ~/code/fake-vault asks for more than when you added it. It stays off until you say yes.'
    )
  })
})

describe('rows and lists', () => {
  it('counts what doesn’t work', () => {
    expect(gapsLine(1)).toBe('1 feature doesn’t work in Renshi')
    expect(gapsLine(3)).toBe('3 features don’t work in Renshi')
  })

  it('says how far an adding is (4d)', () => {
    expect(addingLine()).toBe('Adding')
    expect(addingLine(0.4 * 1024 * 1024, 1.1 * 1024 * 1024)).toBe('Adding · 0.4 of 1.1 MB')
    expect(addingLine(2 * 1024 * 1024)).toBe('Adding · 2.0 MB')
  })

  it('says what a removal takes, and what a password manager keeps (4j)', () => {
    expect(removeWords({ id: OP, name: '1Password' }, 'Work')).toEqual({
      title: 'Remove 1Password from Work?',
      body: 'What it keeps on this computer goes with it. Your 1Password account and its vaults are not touched; added again, it asks you to sign in.'
    })
    expect(removeWords({ id: 'eimadpbcbfnmbkopoojfekhnkhdbieeh', name: 'Dark Reader' }, 'Work').body).toBe('What it keeps on this computer goes with it.')
  })

  it('lists on the project page what agents can use, then what is hidden, then what is off (6c)', () => {
    const list = projectExtensions([{ name: 'op' }, { name: 'bw', off: true as const }, { name: 'rd', agents: true as const }, { name: 'dr' }])
    expect(list.map(({ extension, words }) => `${extension.name}: ${words}`)).toEqual([
      'rd: Agents can use it',
      'op: Hidden from agents',
      'dr: Hidden from agents',
      'bw: Off'
    ])
  })
})
