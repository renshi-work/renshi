import { describe, expect, it } from 'vitest'
import { agentAccessWarning, extensionAgentWords, nameList } from './extension-copy'
import { hiddenFromAgents, isExtensionAsk } from './extensions'

describe('extensions’ shared words and rules', () => {
  it('hides an extension in a controlled browser unless agents can use it', () => {
    expect(hiddenFromAgents({}, true)).toBe(true)
    expect(hiddenFromAgents({ agents: true }, true)).toBe(false)
    expect(hiddenFromAgents({}, false)).toBe(false)
  })

  it('warns harder for a password manager (4f) than for another extension (4g)', () => {
    const op = agentAccessWarning({ id: 'aeblfdkhhhdcdjpifhhbdiojplfjncoa', name: '1Password' }, 'Work', ['harbour-ops', 'harbourline-website'])
    expect(op.heading).toBe('An agent could sign in with your passwords')
    expect(op.scope).toBe('For every chat that controls a Work browser, in harbour-ops and harbourline-website. You can turn it off here at any time.')
    const rd = agentAccessWarning({ id: 'fmkadmapgofadopljbjfkapdkoienihi', name: 'React DevTools' }, 'Work', [])
    expect(rd.heading).toBeUndefined()
    expect(rd.lines[0]).toMatch(/^React DevTools stays in the browsers a chat controls/)
  })

  it('says on the project page what agents meet (6c)', () => {
    expect(extensionAgentWords({ agents: true })).toBe('Agents can use it')
    expect(extensionAgentWords({})).toBe('Hidden from agents')
    expect(extensionAgentWords({ off: true, agents: true })).toBe('Off')
    expect(nameList(['a', 'b', 'c'])).toBe('a, b and c')
  })

  it('knows its ask card', () => {
    expect(isExtensionAsk({ extensionAsk: true })).toBe(true)
    expect(isExtensionAsk({ routineAsk: true })).toBe(false)
    expect(isExtensionAsk(null)).toBe(false)
  })
})
