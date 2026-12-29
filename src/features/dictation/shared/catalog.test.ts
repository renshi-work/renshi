import { describe, expect, it } from 'vitest'
import { appleLocaleFor, effectiveLanguage } from './catalog'

const LOCALES = ['en-US', 'fr-BE', 'fr-CA', 'fr-FR']

describe('effectiveLanguage', () => {
  it('Apple Speech: a locale it offers as is (any case, _ or -), auto the system locale', () => {
    expect(effectiveLanguage('apple', 'fr-FR', LOCALES, 'en-US')).toBe('fr-FR')
    expect(effectiveLanguage('apple', 'fr_ca', LOCALES, 'en-US')).toBe('fr-CA')
    expect(effectiveLanguage('apple', 'auto', LOCALES, 'en-US')).toBe('en-US')
    expect(effectiveLanguage('apple', 'auto', LOCALES)).toBe('en-US')
  })

  it('Apple Speech: a bare language listens in the system’s region when it is of that language, else its first', () => {
    expect(effectiveLanguage('apple', 'fr', LOCALES, 'fr-BE')).toBe('fr-BE')
    expect(effectiveLanguage('apple', 'fr', LOCALES, 'en-US')).toBe('fr-BE')
    expect(effectiveLanguage('apple', 'fr', ['en-US', 'fr-CA', 'fr-FR'], 'en-US')).toBe('fr-CA')
    // A language it does not have counts as auto.
    expect(effectiveLanguage('apple', 'ja', LOCALES, 'en-US')).toBe('en-US')
  })

  it('a downloaded model: its one language, the picked one it offers, else detect or its first', () => {
    expect(effectiveLanguage('parakeet-unified-en-0.6b', 'fr', [])).toBe('en')
    expect(effectiveLanguage('parakeet-tdt-0.6b-v3', 'fr', [])).toBe('fr')
    expect(effectiveLanguage('parakeet-tdt-0.6b-v3', 'auto', [])).toBeUndefined()
    expect(effectiveLanguage('canary-180m-flash', 'ja', [])).toBe('en')
  })
})

describe('appleLocaleFor', () => {
  it('is undefined when Apple Speech has nothing of that language', () => {
    expect(appleLocaleFor('nl', LOCALES, 'fr-BE')).toBeUndefined()
    expect(appleLocaleFor('fr-LU', LOCALES, 'fr-FR')).toBe('fr-FR')
  })
})
