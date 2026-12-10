import type { BrowserIdentity, IdentityPageSettings } from './types'

/**
 * What an identity's pages see (Settings → Browser → an identity): its language, time zone and light or dark. Unset is
 * the computer's. Applied by main to every tab open on the identity (browser.ts `setPageSettings`).
 */

/** The languages offered, as BCP 47 tags; any valid tag is accepted (the agent may set another). */
export const LANGUAGES = [
  'ar-SA', 'cs-CZ', 'da-DK', 'de-AT', 'de-CH', 'de-DE', 'el-GR', 'en-AU', 'en-CA', 'en-GB', 'en-IE', 'en-IN', 'en-US',
  'es-419', 'es-ES', 'es-MX', 'fi-FI', 'fr-BE', 'fr-CA', 'fr-CH', 'fr-FR', 'he-IL', 'hi-IN', 'hu-HU', 'id-ID', 'it-IT',
  'ja-JP', 'ko-KR', 'ms-MY', 'nb-NO', 'nl-BE', 'nl-NL', 'pl-PL', 'pt-BR', 'pt-PT', 'ro-RO', 'ru-RU', 'sk-SK', 'sv-SE',
  'th-TH', 'tr-TR', 'uk-UA', 'vi-VN', 'zh-CN', 'zh-TW'
]

const languageNames = new Intl.DisplayNames(['en'], { type: 'language', languageDisplay: 'standard' })

/** "French (France)". */
export function languageLabel(tag: string): string {
  try {
    return languageNames.of(tag) ?? tag
  } catch {
    return tag
  }
}

/** The canonical tag ("fr-fr" → "fr-FR"); throws a readable message for one that is not a language. */
export function checkLanguage(tag: string): string {
  try {
    const [canonical] = Intl.getCanonicalLocales(tag.trim())
    if (canonical) return canonical
  } catch {
    /* below */
  }
  throw new Error(`"${tag}" is not a language tag. Use one like fr-FR or en-GB.`)
}

/** The IANA name as Intl spells it ("europe/paris" → "Europe/Paris"); throws for an unknown zone. */
export function checkTimeZone(zone: string): string {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: zone.trim() }).resolvedOptions().timeZone
  } catch {
    throw new Error(`"${zone}" is not a time zone. Use an IANA name like Europe/Paris.`)
  }
}

/** Every time zone this computer knows, for the picker. */
export const timeZones = (): string[] => Intl.supportedValuesOf('timeZone')

/** "Europe/Paris (GMT+1)": the zone and its offset now. */
export function timeZoneLabel(zone: string): string {
  try {
    const offset = new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'shortOffset' })
      .formatToParts(new Date())
      .find((p) => p.type === 'timeZoneName')?.value
    return offset ? `${zone.replace(/_/g, ' ')} (${offset})` : zone
  } catch {
    return zone
  }
}

/** The language list for CDP's acceptLanguage: "fr-FR,fr" (Chromium adds the q-values to the header itself). */
export function acceptLanguage(tag: string): string {
  const base = tag.split('-')[0]
  return base && base !== tag ? `${tag},${base}` : tag
}

/** The page settings of an identity, only the ones set. */
export function identityPageSettings(identity: BrowserIdentity | undefined): IdentityPageSettings {
  if (!identity) return {}
  const { language, timeZone, colorScheme } = identity
  return { ...(language && { language }), ...(timeZone && { timeZone }), ...(colorScheme && { colorScheme }) }
}

/** "French (France), Europe/Paris, dark", for the agent; '' when nothing is set. */
export function describePageSettings(settings: IdentityPageSettings): string {
  return [
    settings.language && languageLabel(settings.language),
    settings.timeZone,
    settings.colorScheme && `${settings.colorScheme} mode`
  ]
    .filter(Boolean)
    .join(', ')
}
