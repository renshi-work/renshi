import { describe, expect, it } from 'vitest'
import { speechModel } from '../shared'
import { languageRow, modelLanguages, modelLine } from './voice-words'

const line = (id: Parameters<typeof speechModel>[0], status: Parameters<typeof modelLine>[1], mac = true, recommended = false) => {
  const { lead, rest } = modelLine(speechModel(id), status, { mac, recommended, userLanguage: 'fr-BE' })
  return lead + rest
}

describe('the model rows’ grey line', () => {
  it('says the status first, then the size and the languages', () => {
    expect(line('parakeet-tdt-0.6b-v3', { state: 'ready' })).toBe('On this Mac · 740 MB · 25 languages, French included')
    expect(line('parakeet-unified-en-0.6b', { state: 'downloading', received: 312_000_000, total: 731_357_568 })).toBe('Downloading · 312 of 731 MB · English')
    expect(line('cohere-transcribe-2-nano', { state: 'absent' })).toBe('Not on this Mac · 528 MB · 14 languages, French included')
    expect(line('canary-180m-flash', { state: 'ready' })).toBe('On this Mac · 218 MB · English, German, Spanish, French')
    expect(line('parakeet-tdt-0.6b-v3', { state: 'damaged' })).toBe('Missing or damaged · download again, 740 MB · 25 languages, French included')
  })

  it('says "this computer" off macOS, and "recommended" once when asked', () => {
    expect(line('parakeet-tdt-0.6b-v3', { state: 'ready' }, false, true)).toBe('On this computer · 740 MB · 25 languages, French included · recommended')
  })

  it('names the user’s language only when the model has it', () => {
    expect(modelLanguages(speechModel('cohere-transcribe-2-nano'), 'sv-SE')).toBe('14 languages')
  })
})

describe('the Language row', () => {
  const apple = { locales: ['en-US', 'fr-BE', 'fr-FR', 'nl-NL'], systemLocale: 'fr-BE' }

  it('Apple Speech: the system language first, then its languages, the system’s first', () => {
    const row = languageRow('apple', 'auto', apple)
    expect(row.options.map((o) => o.label)).toEqual(['System language · French (Belgium)', 'French (Belgium)', 'French (France)', 'Dutch', 'English'])
    expect(row.value).toBe('auto')
    expect(languageRow('apple', 'nl-NL', apple).value).toBe('nl-NL')
    // A bare language, picked for a model: the system's locale when it is of that language, else its first.
    expect(languageRow('apple', 'fr', apple).value).toBe('fr-BE')
    expect(languageRow('apple', 'nl', apple).value).toBe('nl-NL')
    expect(languageRow('apple', 'ja', apple).value).toBe('auto')
  })

  it('a model that detects leads with Detect automatically', () => {
    const row = languageRow('parakeet-tdt-0.6b-v3', 'auto', apple)
    expect(row.options[0]).toEqual({ value: 'auto', label: 'Detect automatically' })
    expect(row.options).toHaveLength(26)
    expect(languageRow('parakeet-tdt-0.6b-v3', 'fr', apple).value).toBe('fr')
  })

  it('a model that does not detect shows its first language for auto', () => {
    const row = languageRow('canary-180m-flash', 'auto', apple)
    expect(row.options.map((o) => o.value)).toEqual(['en', 'de', 'es', 'fr'])
    expect(row.value).toBe('en')
  })

  it('a one-language model is disabled and says why', () => {
    expect(languageRow('parakeet-unified-en-0.6b', 'fr', apple)).toMatchObject({ value: 'en', disabledReason: 'This model only understands English.' })
  })
})
