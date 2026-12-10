/**
 * One definition of "a secret in a URL": the query (or query-like fragment) parameters that carry credentials. The
 * browser history drops them before a visit is stored, Playwright MCP redacts them in what it shows the agent
 * (`redactUrlParams`), and the agent traces mask them.
 */
export const SECRET_URL_PARAMS = [
  'access_token',
  'id_token',
  'refresh_token',
  'token',
  'auth',
  'password',
  'secret',
  'api_key',
  'apikey',
  'key',
  'sig',
  'signature',
  'x-amz-signature',
  'x-amz-credential',
  'x-goog-signature'
] as const

const SECRET = new Set<string>(SECRET_URL_PARAMS)

function paramName(pair: string): string {
  const name = pair.split('=', 1)[0]
  try {
    return decodeURIComponent(name.replace(/\+/g, ' ')).toLowerCase()
  } catch {
    return name.toLowerCase()
  }
}

/**
 * Whether the parameter `name` is a secret among the `names` of its query. `code` only counts beside a `state` (an OAuth
 * callback's one-time code): alone it is too often a country or a promo code.
 */
function isSecret(name: string, names: string[]): boolean {
  return SECRET.has(name) || (name === 'code' && names.includes('state'))
}

/** A query (`a=1&b=2`, without `?`) with its secret parameters dropped, every other byte as it was. */
function keptQuery(query: string): string {
  const pairs = query.split('&')
  const names = pairs.map(paramName)
  return pairs.filter((_, i) => !isSecret(names[i], names)).join('&')
}

/** `url` without its secret parameters (query and a query-like fragment); unchanged when it has none or is not a URL. */
export function withoutUrlSecrets(url: string): string {
  try {
    new URL(url)
  } catch {
    return url
  }
  const hashAt = url.indexOf('#')
  const beforeHash = hashAt < 0 ? url : url.slice(0, hashAt)
  const fragment = hashAt < 0 ? undefined : url.slice(hashAt + 1)
  const queryAt = beforeHash.indexOf('?')
  const path = queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt)
  const query = queryAt < 0 ? undefined : beforeHash.slice(queryAt + 1)
  const keptSearch = query === undefined ? undefined : keptQuery(query)
  const keptFragment = fragment === undefined || !fragment.includes('=') ? fragment : keptQuery(fragment)
  if (keptSearch === query && keptFragment === fragment) return url
  return `${path}${keptSearch ? `?${keptSearch}` : ''}${keptFragment ? `#${keptFragment}` : ''}`
}

/** `text` with the value of every secret parameter of a query in it (after `?` or `#`) replaced by `mask`. */
export function maskUrlSecrets(text: string, mask: string): string {
  return text.replace(/[?#][^\s"'<>`]*/g, (run) => {
    const names = run.split(/[?#&]/).filter(Boolean).map(paramName)
    return run.replace(/([?#&])([^=?#&]+)=([^?#&]*)/g, (pair, sep: string, name: string) =>
      isSecret(paramName(name), names) ? `${sep}${name}=${mask}` : pair
    )
  })
}
