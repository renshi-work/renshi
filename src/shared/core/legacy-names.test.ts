import { describe, expect, it } from 'vitest'
import { LEGACY_NAMES, renameLegacyText } from './legacy-names'

const OLD_VAR = LEGACY_NAMES.envPrefix
const OLD_SKILL = `/${LEGACY_NAMES.slug}:`

describe('the old names', () => {
  it('are not the new ones (a bulk rename of the codebase must not reach them)', () => {
    expect(LEGACY_NAMES.slug).not.toBe('renshi')
    expect(LEGACY_NAMES.envPrefix).not.toBe('RENSHI_')
    expect(LEGACY_NAMES.dataFolders).not.toContain('Renshi')
    expect(LEGACY_NAMES.envPrefix).toBe(`${LEGACY_NAMES.slug.toUpperCase()}_`)
  })
})

describe('renameLegacyText', () => {
  it('renames the app’s variables of either earlier name', () => {
    expect(renameLegacyText(`cd $${OLD_VAR}ROOT_PATH && pnpm dev --cwd "\${${OLD_VAR}WORKSPACE_PATH}"`)).toBe('cd $RENSHI_ROOT_PATH && pnpm dev --cwd "${RENSHI_WORKSPACE_PATH}"')
    expect(renameLegacyText(`Open $${OLD_VAR}APP_URL on %${OLD_VAR}ENVIRONMENT%, then $OC_APP_URL`)).toBe('Open $RENSHI_APP_URL on %RENSHI_ENVIRONMENT%, then $RENSHI_APP_URL')
  })

  it('leaves the user’s own variables and longer names alone', () => {
    const text = `$${OLD_VAR}TOKEN $MY_${OLD_VAR}ROOT_PATH $${OLD_VAR}ROOT_PATHS`
    expect(renameLegacyText(text)).toBe(text)
  })

  it('renames the app’s skill commands and nothing that only looks like one', () => {
    expect(renameLegacyText(`Run ${OLD_SKILL}draft-test-cases, then (${OLD_SKILL}run-tests).\n${OLD_SKILL}report`)).toBe('Run /renshi:draft-test-cases, then (/renshi:run-tests).\n/renshi:report')
    const text = `https://x.test${OLD_SKILL}a ~/${LEGACY_NAMES.slug}:b ${OLD_SKILL} alone`
    expect(renameLegacyText(text)).toBe(text)
  })

  it('leaves current text and nothing as they are, so it runs at every load', () => {
    const once = renameLegacyText(`$${OLD_VAR}APP_URL ${OLD_SKILL}x`)
    expect(renameLegacyText(once)).toBe(once)
    expect(renameLegacyText(undefined)).toBeUndefined()
    expect(renameLegacyText('')).toBe('')
  })
})
