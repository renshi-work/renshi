import { describe, expect, it } from 'vitest'
import { pluginCardLine, pluginsElsewhereLine } from './plugins-elsewhere'
import { pluginPillIn, pluginsInMessage } from './in-message'

const pill = { kind: 'plugin-ref' }
const file = { kind: 'file-ref' }

describe('the line under the box for a plugin pill', () => {
  it('shows while a plugin pill is there and the agent cannot call plugins, naming that agent', () => {
    expect(pluginsElsewhereLine('claude', [file, pill])).toBe('Plugins are for Codex: Claude Code gets the name only')
    expect(pluginsElsewhereLine('copilot', [pill])).toBe('Plugins are for Codex: Copilot gets the name only')
    expect(pluginsElsewhereLine('deepseek', [pill])).toBe('Plugins are for Codex: DeepSeek gets the name only')
  })
  it('is not there on Codex, nor without a plugin pill', () => {
    expect(pluginsElsewhereLine('codex', [pill])).toBeNull()
    expect(pluginsElsewhereLine('claude', [file])).toBeNull()
    expect(pluginsElsewhereLine('claude', [])).toBeNull()
  })
})

describe("a plugin pill's card", () => {
  it('says Codex uses it only on an agent that calls plugins, else what the line under the box says', () => {
    expect(pluginCardLine('codex')).toEqual({ text: 'Codex uses it for this message', uses: true })
    expect(pluginCardLine('claude')).toEqual({ text: 'Plugins are for Codex: Claude Code gets the name only', uses: false })
    expect(pluginCardLine(undefined).uses).toBe(false)
  })
})

describe('the plugins a message holds', () => {
  const ref = (id: string, plugin: string) => ({ kind: 'plugin-ref', id, plugin: { id: plugin } })
  const attached = [file, ref('r1', 'notion@m'), ref('r2', 'kit@m')]
  it('gives their ids, and the pill of one', () => {
    expect(pluginsInMessage(attached)).toEqual(new Set(['notion@m', 'kit@m']))
    expect(pluginPillIn(attached, 'kit@m')).toBe('r2')
    expect(pluginPillIn(attached, 'other@m')).toBeUndefined()
  })
})
