import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppleEngine } from '../../engine'
import { resolveLocale } from './locale'
import { lineSplitter, parseHelperLine } from './protocol'
import { createAppleSpeech } from './speech'

const FAKE = join(import.meta.dirname, 'testing', 'fake-helper.mjs')

let engines: AppleEngine[] = []

function engine(config: object = {}): AppleEngine {
  process.env.FAKE_SPEECH = JSON.stringify(config)
  const made = createAppleSpeech({ command: process.execPath, args: [FAKE] })
  engines.push(made)
  return made
}

afterEach(() => {
  for (const made of engines) made.dispose()
  engines = []
  delete process.env.FAKE_SPEECH
})

describe('resolveLocale', () => {
  const locales = ['de-DE', 'en-GB', 'en-US', 'fr-BE', 'fr-CA', 'fr-FR', 'pt-BR', 'pt-PT', 'zh-CN', 'zh-TW']

  it('takes an offered locale as is, in any case or separator', () => {
    expect(resolveLocale('fr-CA', locales, 'en-US')).toBe('fr-CA')
    expect(resolveLocale('fr_be', locales, 'en-US')).toBe('fr-BE')
  })

  it('gives a bare language the system locale when it is of that language, else its usual region', () => {
    expect(resolveLocale('fr', locales, 'fr-BE')).toBe('fr-BE')
    expect(resolveLocale('fr', locales, 'en-US')).toBe('fr-FR')
    expect(resolveLocale('en', locales, 'fr-BE')).toBe('en-US')
    expect(resolveLocale('pt', locales)).toBe('pt-BR')
    expect(resolveLocale('zh', locales)).toBe('zh-CN')
  })

  it('takes a locale it does not offer as its language', () => {
    expect(resolveLocale('fr-LU', locales, 'en-US')).toBe('fr-FR')
    expect(resolveLocale('de-AT', locales)).toBe('de-DE')
  })

  it('uses the system locale for auto, and nothing for a language it lacks', () => {
    expect(resolveLocale(undefined, locales, 'fr-BE')).toBe('fr-BE')
    expect(resolveLocale('auto', locales, 'en-GB')).toBe('en-GB')
    expect(resolveLocale('auto', locales)).toBe('de-DE')
    expect(resolveLocale('nl', locales, 'en-US')).toBeUndefined()
  })
})

describe('the protocol', () => {
  it('reads whole lines across chunks and skips what is not a message', () => {
    const lines: string[] = []
    const split = lineSplitter((line) => lines.push(line))
    split('{"type":"rea')
    split('dy"}\nnoise\n{"type":"partial","text":"a"}\n{"ty')
    expect(lines).toEqual(['{"type":"ready"}', 'noise', '{"type":"partial","text":"a"}'])
    expect(lines.map(parseHelperLine)).toEqual([{ type: 'ready' }, undefined, { type: 'partial', text: 'a' }])
    expect(parseHelperLine('{broken')).toBeUndefined()
  })
})

describe('createAppleSpeech', () => {
  it('is unavailable without a helper, and refuses to start', async () => {
    const none = createAppleSpeech(undefined)
    await none.refresh()
    expect(none.status()).toEqual({ available: false, locales: [] })
    await expect(none.start({ onPartial: () => {} })).rejects.toThrow('dictation:engine-failed')
  })

  it('reads the locales and the system locale, and says when they change', async () => {
    const apple = engine({ systemLocale: 'fr-BE' })
    const onChange = vi.fn()
    apple.onChange(onChange)
    await apple.refresh()
    expect(apple.status()).toEqual({ available: true, locales: ['en-US', 'fr-BE', 'fr-FR'], systemLocale: 'fr-BE' })
    expect(onChange).toHaveBeenCalledTimes(1)
    await apple.refresh()
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('is unavailable when the helper says so', async () => {
    const apple = engine({ available: false })
    await apple.refresh()
    expect(apple.status().available).toBe(false)
    await expect(apple.start({ onPartial: () => {} })).rejects.toThrow('dictation:engine-failed')
  })

  it('streams the audio, passes each new partial on once, and finishes with the final text', async () => {
    const apple = engine()
    const partials: string[] = []
    const session = await apple.start({ language: 'fr', onPartial: (text) => partials.push(text) })
    session.feed(new Float32Array(1600))
    session.feed(new Float32Array(800).subarray(0, 400))
    const text = await session.finish()
    expect(text).toBe('fr-FR: 2000 samples')
    expect(partials.at(-1)).toBe('heard 2000')
    expect(new Set(partials).size).toBe(partials.length)
  })

  it('listens in the system locale when no language is given', async () => {
    const apple = engine({ systemLocale: 'fr-BE' })
    const session = await apple.start({ onPartial: () => {} })
    expect(await session.finish()).toBe('fr-BE: 0 samples')
  })

  it('refuses a language Apple Speech lacks before running anything', async () => {
    const apple = engine()
    await expect(apple.start({ language: 'nl', onPartial: () => {} })).rejects.toThrow('dictation:language')
  })

  it('shows the speech pack while macOS fetches it, then clears it', async () => {
    const apple = engine({ pack: [0, 0.5, 1] })
    const packs: unknown[] = []
    apple.onChange(() => packs.push(apple.status().pack))
    const session = await apple.start({ language: 'fr-BE', onPartial: () => {} })
    expect(packs).toContainEqual({ locale: 'fr-BE', state: 'downloading', progress: 0.5 })
    expect(apple.status().pack).toBeUndefined()
    session.cancel()
  })

  it('rejects pack-failed and keeps the failure in the status', async () => {
    const apple = engine({ pack: [0.1], fail: 'pack-failed' })
    await expect(apple.start({ language: 'fr-FR', onPartial: () => {} })).rejects.toThrow('dictation:pack-failed')
    expect(apple.status().pack).toEqual({ locale: 'fr-FR', state: 'failed', error: 'The network went away.' })
  })

  it('maps the helper errors and a crash to the dictation errors', async () => {
    await expect(engine({ fail: 'language' }).start({ language: 'en-US', onPartial: () => {} })).rejects.toThrow('dictation:language')
    await expect(engine({ crash: true }).start({ language: 'en-US', onPartial: () => {} })).rejects.toThrow('dictation:engine-failed')
    const session = await engine({ fail: 'failed' }).start({ language: 'en-US', onPartial: () => {} })
    await expect(session.finish()).rejects.toThrow('dictation:engine-failed')
  })

  it('cancels at once: no more partials, and finish refuses', async () => {
    const apple = engine({ hang: true })
    const onPartial = vi.fn()
    const session = await apple.start({ language: 'en-US', onPartial })
    session.cancel()
    session.feed(new Float32Array(16))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(onPartial).not.toHaveBeenCalled()
    await expect(session.finish()).rejects.toThrow('dictation:engine-failed')
  })
})
