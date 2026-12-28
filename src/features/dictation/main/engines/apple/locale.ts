/** The region a bare language means when the system's own locale is of another language (`fr` → `fr-FR`). */
const USUAL_REGION: Record<string, string> = { en: 'US', pt: 'BR', zh: 'CN', yue: 'CN', ja: 'JP', ko: 'KR' }

const canonical = (code: string) => code.trim().replace(/_/g, '-').toLowerCase()
const language = (code: string) => canonical(code).split('-')[0]

/**
 * The Apple Speech locale to listen in: `requested` when offered (any case, `_` or `-`), else one of its language
 * (`fr`, or an unsupported `fr-LU`: the system locale when it is French, then `fr-FR`, then the first French one);
 * nothing given or `auto`: the system locale, else the first. Undefined when Apple Speech has none for it.
 */
export function resolveLocale(requested: string | undefined, locales: string[], systemLocale?: string): string | undefined {
  if (!requested || requested === 'auto') return systemLocale ?? locales[0]
  const exact = locales.find((l) => canonical(l) === canonical(requested))
  if (exact) return exact
  const lang = language(requested)
  const same = locales.filter((l) => language(l) === lang)
  if (same.length === 0) return undefined
  if (systemLocale && same.includes(systemLocale)) return systemLocale
  const usual = `${lang}-${(USUAL_REGION[lang] ?? lang).toLowerCase()}`
  return same.find((l) => canonical(l) === usual) ?? same[0]
}
