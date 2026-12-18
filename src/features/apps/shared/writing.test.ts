import { describe, expect, it } from 'vitest'
import { settingProblem, settingValue, withSetting } from './setting-values'
import { appFields, WRITING_AGENT_SETTING, writingAgentField, writingAgentOf, writingDefaultLabel } from './writing'

describe('the writing help setting', () => {
  const own = { id: 'size', label: 'Size', type: 'text' as const }

  it('is added after the app’s own fields only for an app with write', () => {
    expect(appFields({ fields: [own] }).map((f) => f.id)).toEqual(['size'])
    expect(appFields({ fields: [own], write: true }).map((f) => f.id)).toEqual(['size', WRITING_AGENT_SETTING])
    // An app with its own settings page (`settings: true`) has no fields: Renshi's alone.
    expect(appFields({ write: true }).map((f) => f.id)).toEqual([WRITING_AGENT_SETTING])
    expect(appFields(undefined)).toEqual([])
  })

  it('offers Claude Code and Copilot, unset meaning Renshi’s default', () => {
    const field = writingAgentField(writingDefaultLabel('copilot'))
    expect(field).toMatchObject({ type: 'choice', label: 'Writing help', empty: 'Renshi’s default (Copilot)' })
    expect(field.choices).toEqual([
      { value: 'claude', label: 'Claude Code' },
      { value: 'copilot', label: 'Copilot' }
    ])
    expect(writingDefaultLabel(undefined)).toBe('Renshi’s default')
  })

  it('is checked and read as the app’s own settings are', () => {
    const manifest = { name: 'Mail', write: true }
    expect(settingProblem(manifest, WRITING_AGENT_SETTING, undefined, 'copilot')).toBeUndefined()
    expect(settingProblem(manifest, WRITING_AGENT_SETTING, undefined, 'codex')).toBe('"codex" is not a choice of "Writing help".')
    expect(settingProblem(manifest, WRITING_AGENT_SETTING, undefined, null)).toBeUndefined()
    expect(settingProblem({ name: 'Notes' }, WRITING_AGENT_SETTING, undefined, 'claude')).toBe('Notes has no setting "renshi.writingAgent".')
    const values = withSetting(undefined, WRITING_AGENT_SETTING, undefined, 'copilot')
    expect(settingValue(writingAgentField(), values, undefined)).toBe('copilot')
    expect(writingAgentOf(values)).toBe('copilot')
    expect(writingAgentOf({ app: { [WRITING_AGENT_SETTING]: 'codex' } })).toBeUndefined()
    expect(writingAgentOf(undefined)).toBeUndefined()
  })
})
