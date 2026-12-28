import { describe, expect, it } from 'vitest'
import { pluginsElsewhereLine } from './plugins-elsewhere'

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
