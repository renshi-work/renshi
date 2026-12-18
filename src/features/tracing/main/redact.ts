import { isSecretUrlParam, paramName } from '../../../shared/core/url-secrets'

/** What a masked value becomes. */
const MASK = '‹secret›'

/** Values shorter than this are left alone: masking them would hide ordinary words. */
const MIN_SECRET = 4

/** A URL in free text: a scheme, `://`, then up to the first space or quote. */
const URL_IN_TEXT = /[a-z][a-z0-9+.-]*:\/\/[^\s"'<>`]+/gi

/** A URL's `user:password@`: the password is everything after the colon, up to the `@`. */
const CREDENTIALS = /^([a-z][a-z0-9+.-]*:\/\/[^\s/?#@:]*):([^\s/?#@]+)@/i

/** The `name=value` pairs of a query or fragment, with what comes before each. */
const PAIR = /([?&#;])([^=&#;?\s]+)=([^&#;\s]*)/g

/** `url` with its password and the values of its secret parameters masked. */
function maskUrl(url: string): string {
  const withoutPassword = url.replace(CREDENTIALS, `$1:${MASK}@`)
  const names = [...withoutPassword.matchAll(PAIR)].map((m) => paramName(m[2]))
  return withoutPassword.replace(PAIR, (pair, before: string, name: string, value: string) =>
    value && isSecretUrlParam(paramName(name), names) ? `${before}${name}=${MASK}` : pair
  )
}

/**
 * `text` with every secret masked: the given `secrets` (secret variables, keys Renshi holds), URL passwords and secret
 * query parameters. Runs before the cut to `MAX_VALUE`, so a key the cut would split is masked whole.
 */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  // Longest first, so a secret containing another is masked whole.
  const values = [...new Set(secrets)].filter((s) => s.length >= MIN_SECRET).sort((a, b) => b.length - a.length)
  let out = text
  for (const value of values) out = out.split(value).join(MASK)
  return out.replace(URL_IN_TEXT, maskUrl)
}
