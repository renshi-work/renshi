import { describe, expect, it, vi } from 'vitest'
import type { AgentQuestion } from '../../../shared/core/agents'
import { EXTENSION_ASK_ANSWERS, type ExtensionAsk, type ExtensionConsent, type IdentityExtension } from '../shared'
import { extensionAsksOf, requestBrowserExtension, type ExtensionAskHost } from './extension-asks'
import type { BrowserExtensions, ExtensionSettingsAction } from './extensions'
import type { BrowserSettings } from './identities/types'

const PROJECT = '/work/harbour-ops'
const RD = 'fmkadmapgofadopljbjfkapdkoienihi'
const OP = 'aeblfdkhhhdcdjpifhhbdiojplfjncoa'

const record = (id: string, name: string, more: Partial<IdentityExtension> = {}): IdentityExtension => ({
  id,
  name,
  version: '1.0',
  source: { kind: 'store' },
  addedAt: 0,
  granted: [],
  ...more
})

function setup(opts: { extensions?: IdentityExtension[]; answer?: string | null; consent?: Partial<ExtensionConsent>; noWindow?: boolean } = {}) {
  const settings: BrowserSettings = {
    browserIdentities: [
      { id: 'work', name: 'Work', createdAt: 0, extensions: opts.extensions },
      { id: 'root', name: 'Root', createdAt: 0 }
    ],
    projects: { [PROJECT]: { browserIdentities: [{ identity: 'work' }] } }
  }
  const cards: { input: ExtensionAsk; question: AgentQuestion }[] = []
  const applied: ExtensionSettingsAction[] = []
  const deps = {
    prepare: vi.fn(async (identity: string) => ({
      token: 't1',
      consent: {
        identity: { id: identity, name: 'Work' },
        projects: ['harbour-ops'],
        extension: { id: RD, name: 'React DevTools', version: '7.0.1', source: 'store' as const, icon: 'data:image/png;base64,AA' },
        can: ['Read and change your data on every site you open in Work'],
        gaps: [],
        support: 'full' as const,
        ...opts.consent
      }
    })),
    install: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
    apply: (action: ExtensionSettingsAction) => void applied.push(action),
    projectNames: () => ['harbour-ops', 'harbourline-website'],
    icon: vi.fn(async () => 'data:image/png;base64,OP'),
    track: vi.fn()
  }
  const host: ExtensionAskHost = {
    settings: () => settings,
    project: () => PROJECT,
    extensions: () => (opts.noWindow ? null : deps),
    askCard: async (input, question) => {
      cards.push({ input, question })
      return opts.answer === undefined ? null : opts.answer
    }
  }
  return { host, deps, cards, applied, settings }
}

const signal = new AbortController().signal

describe('request_browser_extension', () => {
  it('refuses an identity the project lacks, anything but a store link or id, and asks nothing', async () => {
    const { host, deps, cards } = setup()
    await expect(requestBrowserExtension(host, { identity: 'Root', extension: RD }, signal)).rejects.toThrow('No identity "Root" in this project. Its identities: Work.')
    await expect(requestBrowserExtension(host, { identity: 'work', extension: '/Users/me/code/my-ext' }, signal)).rejects.toThrow(/not a Chrome Web Store link/)
    await expect(requestBrowserExtension(host, { identity: 'work', extension: 'https://evil.test/detail/x/' + RD }, signal)).rejects.toThrow(/not a Chrome Web Store link/)
    await expect(requestBrowserExtension(setup({ noWindow: true }).host, { identity: 'Work', extension: RD }, signal)).rejects.toThrow(/not available now/)
    expect(deps.prepare).not.toHaveBeenCalled()
    expect(cards).toEqual([])
  })

  it('asks to add one with the card of 5f, the agent’s choice last', async () => {
    const { host, deps, cards } = setup({ answer: EXTENSION_ASK_ANSWERS.add.agents })
    const said = await requestBrowserExtension(host, { identity: 'work', extension: `https://chromewebstore.google.com/detail/react-developer-tools/${RD}`, agents: true }, signal)
    expect(deps.prepare).toHaveBeenCalledWith('work', { kind: 'store', link: RD })
    expect(cards[0].input).toEqual({
      extensionAsk: true,
      kind: 'add',
      identity: { id: 'work', name: 'Work' },
      extension: { id: RD, name: 'React DevTools', version: '7.0.1', icon: 'data:image/png;base64,AA' },
      can: ['Read and change your data on every site you open in Work']
    })
    expect(cards[0].question).toMatchObject({ question: 'Add React DevTools to Work?', freeform: false })
    expect(cards[0].question.options.map((o) => o.label)).toEqual(['Don’t add', 'Add for me only', 'Add and let agents use it'])
    expect(deps.install).toHaveBeenCalledWith('t1', { agents: true })
    expect(said).toMatch(/^Added <untrusted source="extension name">React DevTools<\/untrusted> to Work, and you can use it/)
  })

  it('adds it for the user only, or nothing on no, a skip or an abort', async () => {
    const mine = setup({ answer: EXTENSION_ASK_ANSWERS.add.mine })
    expect(await requestBrowserExtension(mine.host, { identity: 'Work', extension: RD }, signal)).toMatch(/for the user only: it stays hidden/)
    expect(mine.deps.install).toHaveBeenCalledWith('t1', { agents: false })
    // Asked for the user only: that answer is the card's main button.
    expect(mine.cards[0].question.options.map((o) => o.label)).toEqual(['Don’t add', 'Add and let agents use it', 'Add for me only'])

    for (const answer of [EXTENSION_ASK_ANSWERS.add.no, null, 'Something the user typed']) {
      const { host, deps } = setup({ answer })
      expect(await requestBrowserExtension(host, { identity: 'Work', extension: RD }, signal)).toMatch(/nothing changed|was not added/)
      expect(deps.install).not.toHaveBeenCalled()
      expect(deps.cancel).toHaveBeenCalledWith('t1')
    }
  })

  it('shows what does not work, refuses what cannot load, and drops the download when adding fails', async () => {
    const gap = { what: 'Unlocking with the 1Password app or Touch ID.', why: 'Renshi can’t connect an extension to another app.' }
    const gaps = setup({ consent: { gaps: [gap], support: 'partial' } })
    await requestBrowserExtension(gaps.host, { identity: 'Work', extension: RD }, signal)
    expect(gaps.cards[0].input.gaps).toEqual([gap])

    const refused = setup({ consent: { refused: 'It is a manifest v2 extension, which Chrome no longer runs.' } })
    expect(await requestBrowserExtension(refused.host, { identity: 'Work', extension: RD }, signal)).toBe(
      '<untrusted source="extension name">React DevTools</untrusted> can\'t be added: It is a manifest v2 extension, which Chrome no longer runs.'
    )
    expect(refused.cards).toEqual([])
    expect(refused.deps.cancel).toHaveBeenCalledWith('t1')

    const failing = setup({ answer: EXTENSION_ASK_ANSWERS.add.mine })
    failing.deps.install.mockRejectedValueOnce(new Error('The download was cut.'))
    await expect(requestBrowserExtension(failing.host, { identity: 'Work', extension: RD }, signal)).rejects.toThrow('The download was cut.')
    expect(failing.deps.cancel).toHaveBeenCalledWith('t1')
  })

  it('asks to use one already there with the warning of 5g, and only a yes turns the switch on', async () => {
    const yes = setup({ extensions: [record(OP, '1Password')], answer: EXTENSION_ASK_ANSWERS.agents.yes })
    expect(await requestBrowserExtension(yes.host, { identity: 'Work', extension: OP }, signal)).toMatch(/^The user let agents use <untrusted source="extension name">1Password<\/untrusted> on Work/)
    expect(yes.deps.prepare).not.toHaveBeenCalled()
    expect(yes.cards[0].input).toMatchObject({
      kind: 'agents',
      extension: { id: OP, name: '1Password', icon: 'data:image/png;base64,OP' },
      warning: { title: 'An agent could sign in with your passwords' }
    })
    expect(yes.cards[0].question.question).toBe('Let agents use 1Password in Work?')
    expect(yes.cards[0].question.options.map((o) => o.label)).toEqual(['Don’t allow', 'Let agents use it'])
    expect(yes.applied).toEqual([{ type: 'extension.set', identity: 'work', id: OP, change: { agents: true } }])
    expect(yes.deps.track).toHaveBeenCalledWith('extension_agents_changed', { on: true, asked: true })

    const other = setup({ extensions: [record(RD, 'React DevTools')], answer: EXTENSION_ASK_ANSWERS.agents.no })
    expect(await requestBrowserExtension(other.host, { identity: 'Work', extension: RD }, signal)).toMatch(/keeps <untrusted source="extension name">React DevTools<\/untrusted> hidden from agents/)
    expect(other.cards[0].input.warning).toBeUndefined()
    expect(other.cards[0].input.can[0]).toMatch(/^React DevTools stays in the browsers a chat controls/)
    expect(other.applied).toEqual([])
    for (const answer of [null, 'Let agents use it, but only today']) {
      const t = setup({ extensions: [record(RD, 'React DevTools')], answer })
      await requestBrowserExtension(t.host, { identity: 'Work', extension: RD }, signal)
      expect(t.applied).toEqual([])
    }
  })

  it('applies a yes only to the extension the card showed: changed meanwhile, nothing changes', async () => {
    const cases: [Partial<IdentityExtension> | null, RegExp][] = [
      [{ version: '2.0', granted: ['history'] }, /changed on Work while the user was answering \(another version\): nothing changed/],
      [{ granted: ['tabs'] }, /another version/],
      [{ off: true }, /it is off now/],
      [{ pendingUpdate: { version: '2.0', asks: ['history'] } }, /it is off now/],
      [{ agents: true }, /already on Work and you can use it/],
      [null, /no longer on Work: nothing changed/]
    ]
    for (const [change, words] of cases) {
      const t = setup({ extensions: [record(OP, '1Password')], answer: EXTENSION_ASK_ANSWERS.agents.yes })
      const ask = t.host.askCard
      t.host.askCard = async (input, question, signal) => {
        const answer = await ask(input, question, signal)
        const identity = t.settings.browserIdentities[0]
        identity.extensions = change ? identity.extensions!.map((e) => ({ ...e, ...change })) : []
        return answer
      }
      expect(await requestBrowserExtension(t.host, { identity: 'Work', extension: OP }, signal)).toMatch(words)
      expect(t.applied).toEqual([])
      expect(t.deps.track).not.toHaveBeenCalled()
    }
  })

  it('says so when it can use it already, or when only the user can turn it on', async () => {
    const cases: [Partial<IdentityExtension>, RegExp][] = [
      [{ agents: true }, /already on Work and you can use it/],
      [{ off: true, agents: true }, /turned off by the user. Only the user can turn it on/],
      [{ off: true, pendingUpdate: { version: '2.0', asks: ['history'] } }, /its update waits for the user to review/]
    ]
    for (const [more, words] of cases) {
      const { host, cards, applied } = setup({ extensions: [record(RD, 'React DevTools', more)] })
      expect(await requestBrowserExtension(host, { identity: 'Work', extension: RD }, signal)).toMatch(words)
      expect(cards).toEqual([])
      expect(applied).toEqual([])
    }
  })
})

describe('extensionAsksOf', () => {
  it('tells the installer an agent asked, and drops a token already gone quietly', async () => {
    const installer = { install: vi.fn(async () => {}), cancel: vi.fn(async () => Promise.reject(new Error('gone'))) }
    const deps = extensionAsksOf({ installer, host: { track: vi.fn() } } as unknown as BrowserExtensions)
    await deps.install('t', { agents: true })
    expect(installer.install).toHaveBeenCalledWith('t', { agents: true, asked: true })
    await expect(deps.cancel('t')).resolves.toBeUndefined()
  })
})
