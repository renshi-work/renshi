import { appleLocaleFor, detectsLanguage, engineLanguages, speechModel, type DictationEngineId, type ModelStatus, type SpeechModel } from '../shared'

/**
 * The words of Settings → Voice, plain functions (tested in Node). Language names are English, the language of the
 * interface, as in the design ("French (Belgium)"); `uiLocale` changes that in one place.
 */
const uiLocale = 'en'

/** "740 MB": decimal megabytes, as the download sizes are read. */
export const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`

/** Where it is: "this Mac" on macOS, "this computer" elsewhere. */
export const here = (mac: boolean) => (mac ? 'this Mac' : 'this computer')

const names = () => new Intl.DisplayNames([uiLocale], { type: 'language', languageDisplay: 'standard' })

/** A language code's name: `fr` "French", `fr-BE` "French (Belgium)". */
export function languageName(code: string): string {
  try {
    return names().of(code) ?? code
  } catch {
    return code
  }
}

/** A model's languages in its grey line: up to four by name, else how many (and the user's own, when it is one). */
export function modelLanguages(model: SpeechModel, userLanguage: string): string {
  if (model.languages.length <= 4) return model.languages.map(languageName).join(', ')
  const own = userLanguage.split('-')[0].toLowerCase()
  const count = `${model.languages.length} languages`
  return model.languages.includes(own) ? `${count}, ${languageName(own)} included` : count
}

/** A model row's grey line: its status first (`lead`, said once; `alarm` when it is a problem), then the rest. */
export function modelLine(model: SpeechModel, status: ModelStatus, options: { mac: boolean; recommended: boolean; userLanguage: string }): { lead: string; rest: string; alarm: boolean } {
  const size = megabytes(model.file.size)
  const languages = modelLanguages(model, options.userLanguage)
  const tail = options.recommended ? ' · recommended' : ''
  switch (status.state) {
    case 'ready':
      return { lead: `On ${here(options.mac)}`, rest: ` · ${size} · ${languages}${tail}`, alarm: false }
    case 'downloading':
      return { lead: 'Downloading', rest: ` · ${Math.round(status.received / 1e6)} of ${size} · ${languages}${tail}`, alarm: false }
    case 'damaged':
      return { lead: 'Missing or damaged', rest: ` · download again, ${size} · ${languages}${tail}`, alarm: true }
    case 'failed':
      return { lead: 'Download failed', rest: ` · try again, ${size} · ${languages}${tail}`, alarm: true }
    case 'absent':
      return { lead: `Not on ${here(options.mac)}`, rest: ` · ${size} · ${languages}${tail}`, alarm: false }
  }
}

/** Apple Speech's grey line. */
export const APPLE_LINE = 'Built into macOS 26, recommended · no download · the languages macOS offers'

/** "Detect automatically" / Apple Speech's system language: the `auto` value of the Language list. */
export const AUTO = 'auto'

export interface LanguageChoice {
  value: string
  label: string
}

/**
 * The Language row: its options for the engine, the value shown, and whether it is disabled (a one-language model,
 * with the reason as its description).
 */
export function languageRow(
  engine: DictationEngineId,
  language: string,
  apple: { locales: string[]; systemLocale?: string }
): { options: LanguageChoice[]; value: string; disabledReason?: string } {
  const offered = engineLanguages(engine, apple.locales)
  if (engine === 'apple') {
    const system = apple.systemLocale ?? offered[0]
    const systemBase = system?.split('-')[0]
    const bases = new Map<string, number>()
    for (const locale of offered) bases.set(locale.split('-')[0], (bases.get(locale.split('-')[0]) ?? 0) + 1)
    // A language macOS offers in one region reads as the language alone; several regions each name theirs.
    const label = (locale: string) => ((bases.get(locale.split('-')[0]) ?? 0) > 1 ? languageName(locale) : languageName(locale.split('-')[0]))
    const sorted = [...offered].sort((a, b) => {
      const own = Number(b.split('-')[0] === systemBase) - Number(a.split('-')[0] === systemBase)
      return own || label(a).localeCompare(label(b))
    })
    const options = [{ value: AUTO, label: system ? `System language · ${languageName(system)}` : 'System language' }, ...sorted.map((value) => ({ value, label: label(value) }))]
    // A bare language (picked for a model: `fr`) shows the locale it listens in.
    return { options, value: (language !== AUTO && appleLocaleFor(language, offered, apple.systemLocale)) || AUTO }
  }
  const options = offered.map((value) => ({ value, label: languageName(value) }))
  if (offered.length === 1) return { options, value: offered[0], disabledReason: `This model only understands ${languageName(offered[0])}.` }
  if (detectsLanguage(engine)) return { options: [{ value: AUTO, label: 'Detect automatically' }, ...options], value: offered.includes(language) ? language : AUTO }
  return { options, value: offered.includes(language) ? language : offered[0] }
}

/** The model's name, or Apple Speech. */
export const engineName = (engine: DictationEngineId) => (engine === 'apple' ? 'Apple Speech' : speechModel(engine).name)
