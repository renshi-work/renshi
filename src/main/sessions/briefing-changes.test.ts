import { describe, expect, it } from 'vitest'
import { BUILTIN_SKILLS } from '../../features/skills/shared'
import type { ContextVariable } from '../../shared/core/context'
import { briefingChanges, briefingText, changesNote, withChanges, withoutSecrets, type Briefing, type SectionFacts, type SectionId } from './briefing-changes'

/** What an agent is told when a section's facts change, and only then (docs/adr/0010). `briefing.test.ts` has the facts the settings give. */

type Sections = { [K in keyof SectionFacts]?: SectionFacts[K] }

/** A briefing of sections saying "# <id>" over `text`, in the order they are given. */
const briefing = (facts: Sections, text = 'As it is.'): Briefing => ({
  sections: Object.entries(facts).map(([id, f]) => ({ id: id as SectionId, text: `\n# ${id}\n${text}\n`, facts: f }))
})
const tell = (known: Sections, now: Sections) => briefingChanges(briefing(known), briefing(now, 'New text.'))
const note = (known: Sections, now: Sections) => tell(known, now)[0]?.note
const pending = (known: Sections, now: Sections) => tell(known, now).flatMap((c) => c.pending)

const worktree: SectionFacts['workspace'] = { place: 'worktree', branch: 'ada/cart', shared: false }
const folder: SectionFacts['workspace'] = { place: 'folder', branch: 'develop', peers: [] }
const staging: SectionFacts['environment'] = { id: 'e1', name: 'Staging', branch: 'develop', url: 'https://staging.test' }
const cart = { slot: 2, name: 'Cart', agent: 'Codex' }
const chats: SectionFacts['chats'] = { slot: 1, name: 'Chat 1', others: [cart], browsers: true }
const secret: ContextVariable = { key: 'TOKEN', secret: true, source: 'project' }
const base: ContextVariable = { key: 'BASE_URL', secret: false, value: 'https://a.test', source: 'environment' }
const rules = { secret: 'Secrets are hidden.', empty: 'Never use an empty one.' }
const variables = (...list: ContextVariable[]): Sections => ({ variables: { variables: list, rules } })
const skill = { id: 's1', name: 'log-in', description: 'Sign in', invoke: '/renshi:log-in', missing: [], content: 'a' }
const everything: Sections = {
  browsers: { identities: [{ name: 'Admin', bookmarks: [{ name: 'Orders', url: 'https://a.test' }] }], privateBookmarks: [] },
  tools: { connectors: [{ name: 'linear', label: 'Linear' }] },
  user: { name: 'Ada' },
  workspace: folder,
  environment: staging,
  tests: { config: 'playwright.config.ts' },
  signIns: { signIns: [{ place: 'https://a.test', usernameVariable: 'U', passwordVariable: 'P' }] },
  chats,
  ...variables(secret, base),
  skills: { skills: [skill] },
  appRepository: { path: '/work/app' },
  instructions: { text: 'Dutch first.' }
}

describe('briefingChanges', () => {
  it('tells nothing of a reworded briefing, of a saved copy, nor of another order', () => {
    expect(tell(everything, everything)).toEqual([])
    const undefinedKeys = { ...everything, environment: { ...staging, id: undefined }, tools: { connectors: [{ name: 'linear', label: 'Linear', building: undefined }], pages: undefined } }
    expect(briefingChanges(JSON.parse(JSON.stringify(briefing(undefinedKeys))), briefing(undefinedKeys))).toEqual([])
    expect(tell(variables(secret, base), variables({ source: 'environment', value: 'https://a.test', secret: false, key: 'BASE_URL' }, secret))).toEqual([])
  })

  it('tells nothing of a section with wording only, changed, new or gone', () => {
    const wording = (text: string): Briefing => ({ sections: [{ id: 'settings', text }] })
    expect(briefingChanges(wording('a'), wording('b'))).toEqual([])
    expect(briefingChanges(wording('a'), { sections: [] })).toEqual([])
    expect(briefingChanges({ sections: [] }, wording('b'))).toEqual([])
  })

  it('is in the order of the briefing, each section gone included, and says so for every one', () => {
    const order = ['browsers', 'tools', 'user', 'workspace', 'environment', 'tests', 'signIns', 'chats', 'variables', 'skills', 'appRepository', 'instructions']
    for (const changes of [tell(everything, {}), tell({}, everything)]) {
      expect(changes.map((c) => c.section)).toEqual(order)
      expect(changes.filter((c) => !c.note)).toEqual([])
    }
  })

  it('a section the agent may have heard otherwise is said whole, even unchanged', () => {
    const unsure = (known: Sections, now: Sections, id: SectionId) => briefingChanges(briefing(known), briefing(now, 'New text.'), [id])
    expect(unsure({ instructions: { text: 'a' } }, { instructions: { text: 'a' } }, 'instructions')).toEqual([
      {
        section: 'instructions',
        note: 'The "Project instructions" section of your instructions now says this, in place of what it said before:\n<section>\n# instructions\nNew text.\n</section>',
        pending: [{ label: 'Project instructions' }]
      }
    ])
    // Not only the URL: the name may be another one for the agent too.
    expect(unsure({ environment: staging }, { environment: { ...staging, url: 'https://b.test' } }, 'environment')).toMatchObject([
      { note: expect.stringContaining('<section>'), pending: [{ label: 'Environment URL', detail: 'https://b.test' }], line: 'environment URL' }
    ])
    expect(unsure({}, {}, 'user')[0].note).toBe('The "The user" section of your instructions no longer applies.')
  })

  it('a branch: which chat it is now, and its own file', () => {
    expect(note({ chats }, { chats: { ...chats, slot: 3, name: 'Chat 1 2', others: [cart, { slot: 1, name: 'Chat 1', agent: 'Claude Code' }] } })).toContain('New text.')
    expect(tell({ context: { file: 'chat-1.md' } }, { context: { file: 'chat-3.md' } })).toMatchObject([{ section: 'context', pending: [], note: expect.stringContaining('New text.') }])
  })

  describe('workspace', () => {
    it('the branch, and who else works in the folder (by title)', () => {
      expect(note({ workspace: worktree }, { workspace: { ...worktree, branch: 'fix' } })).toBe('The worktree is now on "fix".')
      expect(note({ workspace: folder }, { workspace: { ...folder, branch: 'fix' } })).toBe('The folder is now on "fix".')
      const search = { title: 'Search', agent: 'Codex' }
      expect(tell({ workspace: folder }, { workspace: { ...folder, peers: [search] } })).toEqual([
        { section: 'workspace', note: '"Search" (Codex) started working in this folder.', pending: [{ label: 'Other sessions here', detail: '"Search" started' }] }
      ])
      expect(note({ workspace: { ...folder, peers: [search] } }, { workspace: folder })).toBe('"Search" stopped working in this folder.')
      expect(note({ workspace: { ...folder, peers: [search] } }, { workspace: { ...folder, peers: [{ ...search, agent: 'Codex and Copilot' }] } })).toBeUndefined()
    })

    it('a branch the environment is not deployed from', () => {
      const other: SectionFacts['workspace'] = { ...folder, branch: 'fix', deployed: 'develop' }
      expect(note({ workspace: folder }, { workspace: other })).toBe(
        'The folder is now on "fix".\nThe environment is deployed from "develop", not from this folder\'s branch: the code here may differ from what runs at its URL.'
      )
      expect(note({ workspace: other }, { workspace: folder })).toContain('no longer differs')
    })

    it('the new text when the rules change: who shares the copy, a folder that becomes a repository', () => {
      const shared = tell({ workspace: worktree }, { workspace: { ...worktree, shared: true } })
      expect(shared[0].note).toBe('The "Workspace" section of your instructions now says this, in place of what it said before:\n<section>\n# workspace\nNew text.\n</section>')
      expect(shared[0].line).toBeUndefined()
      expect(note({ workspace: { place: 'folder', peers: [] } }, { workspace: folder })).toContain('New text.')
    })
  })

  describe('environment', () => {
    it.each<[string, SectionFacts['environment'], string, object[], string]>([
      ['URL', { ...staging, url: 'https://b.test' }, "The environment's URL is now https://b.test.", [{ label: 'Environment URL', detail: 'https://b.test' }], 'environment URL'],
      ['URL gone', { ...staging, url: undefined }, 'The environment has no URL now.', [{ label: 'Environment URL', detail: 'removed' }], 'environment URL'],
      ['name', { ...staging, name: 'Test' }, 'The environment is now named "Test".', [{ label: 'Environment', detail: 'Test' }], 'environment'],
      ['branch', { ...staging, branch: 'main' }, 'The environment\'s code is now on the "main" branch.', [{ label: 'Environment', detail: 'branch main' }], 'environment'],
      ['another one', { ...staging, id: 'e2', name: 'Test' }, 'This session now runs against the "Test" environment.', [{ label: 'Environment', detail: 'Test' }], 'environment']
    ])('%s', (_name, now, text, listed, line) => {
      expect(tell({ environment: staging }, { environment: now })).toEqual([{ section: 'environment', note: text, pending: listed, line }])
    })

    it('another one that reads the same is no change', () => {
      expect(tell({ environment: staging }, { environment: { ...staging, id: 'e2' } })).toEqual([])
    })
  })

  describe('chats', () => {
    it('opened, renamed, on another agent, closed', () => {
      const bugs = { slot: 3, name: 'Bugs', agent: 'Copilot' }
      expect(tell({ chats }, { chats: { ...chats, others: [cart, bugs] } })).toEqual([
        { section: 'chats', note: 'Chat 3 "Bugs" (Copilot) was opened in this session.', pending: [{ label: 'Chat 3', detail: 'opened' }] }
      ])
      expect(note({ chats }, { chats: { ...chats, name: 'Login' } })).toBe('This chat is now named "Login".')
      expect(tell({ chats }, { chats: { ...chats, others: [{ slot: 2, name: 'Basket', agent: 'DeepSeek' }] } })[0]).toMatchObject({
        note: 'Chat 2 is now named "Basket".\nChat 2 ("Basket") now runs on DeepSeek.',
        pending: [{ label: 'Chat 2', detail: 'renamed to "Basket", now DeepSeek' }]
      })
      expect(note({ chats: { ...chats, others: [cart, bugs] } }, { chats })).toBe('Chat 3 ("Bugs") was closed.')
    })

    it('the first other one gives the section, the last one closed says there is none', () => {
      expect(note({}, { chats })).toBe('Your instructions now have this section too:\n<section>\n# chats\nNew text.\n</section>')
      expect(note({ chats }, {})).toBe('Chat 2 ("Cart") was closed.\nNo other chat is open in this session now.')
    })
  })

  describe('variables', () => {
    it.each<[string, ContextVariable[], ContextVariable[], string]>([
      ['added', [base], [base, secret], 'TOKEN (secret) was added.'],
      ['added, described', [secret], [secret, { ...base, description: 'The site\n' }], 'BASE_URL was added: it is `https://a.test`. Its description: "The site".'],
      ['added, empty', [base], [base, { ...secret, empty: true }], 'TOKEN (secret) was added, with no value yet.'],
      ['removed', [base, secret], [base], 'TOKEN was removed: it is not set any more.'],
      ['value', [base], [{ ...base, value: 'https://b.test' }], 'BASE_URL is now `https://b.test`.'],
      ['a long value, clipped', [base], [{ ...base, value: 'x'.repeat(300) }], `BASE_URL is now \`${'x'.repeat(200)}…\`.`],
      ['a value entered', [{ ...secret, empty: true }], [secret], 'TOKEN (secret) has a value now.'],
      ['a value taken out', [base], [{ ...base, value: '', empty: true }], 'BASE_URL has no value any more: it is not set.'],
      ['now a secret', [base], [{ key: 'BASE_URL', secret: true, source: 'environment' }], 'BASE_URL is now a secret: its value is not shown to you.'],
      ['no longer a secret', [secret], [{ ...secret, secret: false, value: 'v' }], 'TOKEN is no longer a secret.\nTOKEN is now `v`.'],
      ['description', [base], [{ ...base, description: 'The site' }], 'The description of BASE_URL is now "The site".']
    ])('%s', (_name, known, now, text) => {
      const [change] = tell(variables(...known), variables(...now))
      expect(change).toMatchObject({ note: text, line: 'variables' })
    })

    it('the rule a first secret or a first empty one needs goes with it, once', () => {
      const known = { variables: { variables: [base], rules: {} } }
      expect(note(known, { variables: { variables: [base, secret], rules: { secret: rules.secret } } })).toBe('TOKEN (secret) was added.\nSecrets are hidden.')
    })

    it('names them in the Context tab, short, never a value', () => {
      const many = Array.from({ length: 12 }, (_, i) => ({ ...base, key: `VARIABLE_${i}`, value: 'hidden' }))
      const [{ label, detail }] = pending(variables(base), variables(base, ...many))
      expect(label).toBe('Variables')
      expect(detail).toMatch(/^VARIABLE_0, VARIABLE_1, .*…$/)
      expect(detail!.length).toBeLessThanOrEqual(80)
    })

    it("where one is saved is no change, and Renshi's own are told without a line of their own", () => {
      expect(tell(variables(base), variables({ ...base, source: 'project' }))).toEqual([])
      const own: ContextVariable = { ...base, key: 'RENSHI_APP_URL', source: 'app', description: 'The URL' }
      expect(tell(variables(own), variables({ ...own, description: 'Reworded' }))).toEqual([])
      expect(tell(variables(own), variables({ ...own, value: 'https://b.test' }))).toEqual([{ section: 'variables', note: 'RENSHI_APP_URL is now `https://b.test`.', pending: [] }])
    })
  })

  describe('skills', () => {
    const skills = (...list: SectionFacts['skills']['skills']): Sections => ({ skills: { skills: list } })
    /** Of an agent that loads them itself: facts without a text. */
    const silent = (b: Briefing): Briefing => ({ sections: b.sections.map((s) => ({ ...s, text: '' })) })
    const loaded = (known: Sections, now: Sections) => briefingChanges(silent(briefing(known)), silent(briefing(now)))[0]?.note
    const other = { ...skill, id: 's2', name: 'pay', invoke: '/renshi:pay', description: 'Pay\nan order' }

    it('an agent that loads them itself: by the name it calls them', () => {
      expect(loaded(skills(skill), skills(skill, other))).toBe('The skill /renshi:pay was added: Pay an order')
      expect(loaded(skills(skill, other), skills(other))).toBe('The skill /renshi:log-in was removed: it is not available any more.')
      expect(loaded(skills(skill), skills({ ...skill, content: 'b', description: 'Log in' }))).toBe(
        'The skill /renshi:log-in was changed: load it again before you follow it. Its description is now: Log in'
      )
      expect(loaded({}, skills(skill))).toBe('The skill /renshi:log-in was added: Sign in')
      expect(loaded(skills(skill), {})).toContain('was removed')
    })

    it('an agent whose briefing lists them: the new list, or only which to read again', () => {
      expect(note(skills(skill), skills(skill, other))).toContain('<section>\n# skills\nNew text.\n</section>')
      expect(note(skills(skill), skills({ ...skill, content: 'b' }))).toBe('The skill /renshi:log-in was changed: read its SKILL.md again before you follow it.')
      expect(pending(skills(skill), skills(skill, other))).toEqual([{ label: 'Skills', detail: 'pay' }])
    })

    it('moved to a folder of the session (an app built in it brings some): the list again, nothing for the Context tab', () => {
      const moved: Sections = { skills: { skills: [skill], dir: '/plugins/own' } }
      expect(note(skills(skill), moved)).toContain('<section>\n# skills\nNew text.\n</section>')
      expect(pending(skills(skill), moved)).toEqual([])
      expect(loaded(skills(skill), moved)).toBeUndefined()
    })

    it("what the agent never sees, and an update of Renshi's own skills, are no change", () => {
      expect(tell(skills(skill), skills({ ...skill, id: 'x' }))).toEqual([])
      const own = { ...skill, id: BUILTIN_SKILLS[0].id }
      expect(tell(skills(own), skills({ ...own, content: 'b', description: 'Reworded' }))).toEqual([])
    })
  })

  describe('the others: the whole new text, or that it no longer applies', () => {
    it.each<[keyof SectionFacts, Sections, object, string | undefined]>([
      ['browsers', { browsers: { identities: [], privateBookmarks: [] } }, { label: 'Browsers' }, 'browsers'],
      ['tests', { tests: { config: 'e2e/playwright.config.ts' } }, { label: 'Playwright config', detail: 'e2e/playwright.config.ts' }, 'Playwright config'],
      ['signIns', { signIns: { signIns: [{ place: 'https://b.test', usernameVariable: 'U', passwordVariable: 'P' }] } }, { label: 'HTTP sign-in', detail: 'https://b.test' }, 'HTTP sign-in'],
      ['appRepository', { appRepository: { path: '/b' } }, { label: 'App repository', detail: '/b' }, 'app repository'],
      ['instructions', { instructions: { text: 'French first.' } }, { label: 'Project instructions' }, 'project instructions'],
      ['tools', { tools: { connectors: [{ name: 'jira', label: 'Jira' }] } }, { label: 'Tools', detail: 'Jira, Linear removed' }, 'tools'],
      ['tools', { tools: { connectors: everything.tools!.connectors, pages: 'Tickets' } }, { label: 'Installed apps' }, 'installed apps']
    ])('%s', (id, now, listed, line) => {
      const [change] = tell({ [id]: everything[id] }, now)
      expect(change).toMatchObject({ section: id, pending: [listed], line })
      expect(change.note).toMatch(/^The ".*" section of your instructions now says this, in place of what it said before:\n<section>\n[^]*New text\.\n<\/section>$/)
      expect(note({ [id]: everything[id] }, {})).toMatch(/^The ".*" section of your instructions no longer applies\.$/)
    })

    it('the connector of the app being built is not something the user set', () => {
      const building = { name: 'mine', label: 'Mine', building: true as const }
      expect(tell({ tools: { connectors: [] } }, { tools: { connectors: [building] } })[0]).not.toHaveProperty('line')
    })

    it("the user's name", () => {
      expect(tell({ user: { name: 'Ada' } }, { user: { name: 'Grace' } })).toEqual([
        { section: 'user', note: 'The person you are working with is now called Grace.', pending: [{ label: 'Your name', detail: 'Grace' }] }
      ])
    })
  })
})

describe('withoutSecrets', () => {
  it('drops the value of a variable that is a secret now, from its facts and its text', () => {
    const known: Briefing = { sections: [{ id: 'variables', text: '- BASE_URL: `https://a.test`', facts: variables(base).variables }] }
    const hidden = withoutSecrets(known, briefing(variables({ key: 'BASE_URL', secret: true, source: 'environment' })))
    expect(JSON.stringify(hidden)).not.toContain('a.test')
    expect(withoutSecrets(known, known)).toBe(known)
    expect(briefingChanges(hidden, briefing(variables({ ...base, value: 'https://b.test' })))[0].note).toContain('BASE_URL is now `https://b.test`.')
  })
})

describe('withChanges', () => {
  const known = briefing({ user: { name: 'Ada' }, workspace: worktree, instructions: { text: 'Dutch' } })
  const now = briefing({ workspace: { ...worktree, branch: 'fix' }, environment: staging, instructions: { text: 'French' } }, 'New text.')

  it('takes the sections told as they are now, in their place, and keeps the others as known', () => {
    const changes = briefingChanges(known, now)
    expect(changes.map((c) => c.section)).toEqual(['user', 'workspace', 'environment', 'instructions'])
    expect(withChanges(known, now, changes)).toEqual(now)
    const some = withChanges(known, now, changes.filter((c) => c.section === 'environment'))
    expect(some.sections.map((s) => s.id)).toEqual(['user', 'workspace', 'environment', 'instructions'])
    expect(briefingText(some)).toBe('# user\nAs it is.\n\n# workspace\nAs it is.\n\n# environment\nNew text.\n\n# instructions\nAs it is.\n')
    expect(briefingChanges(some, now).map((c) => c.section)).toEqual(['user', 'workspace', 'instructions'])
  })

  it('changed and back: nothing to tell when the agent was not told, the first value again when it was', () => {
    expect(briefingChanges(known, known)).toEqual([])
    const told = withChanges(known, now, briefingChanges(known, now))
    expect(changesNote(briefingChanges(told, known))).toContain('The worktree is now on "ada/cart".')
  })
})

describe('changesNote', () => {
  it('nothing, one short sentence on one line, else one per line under the opening', () => {
    expect(changesNote([])).toBe('')
    expect(changesNote(tell({ workspace: worktree }, { workspace: { ...worktree, branch: 'fix' } }))).toBe('Since your last message: the worktree is now on "fix".')
    expect(changesNote(tell(variables(base), variables(base, secret)))).toBe('Since your last message: TOKEN (secret) was added.')
    expect(changesNote(tell({ user: { name: 'Ada' }, workspace: worktree }, { user: { name: 'Grace' }, workspace: { ...worktree, branch: 'fix' } }))).toBe(
      'Since your last message, the app changed this (it replaces what you were told before):\nThe person you are working with is now called Grace.\nThe worktree is now on "fix".'
    )
  })
})
