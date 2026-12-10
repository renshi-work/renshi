import { hostAllowed } from '../../shared'

/**
 * Whether the agent's `call_app_api` call only reads, so it needs no question: a GET or HEAD, or a GraphQL POST whose
 * every operation (one object or a batch), decoded, holds neither `mutation` nor `subscription`; and in both cases to
 * one of the app's own key hosts. Anything else asks (except in Full access).
 */
export function isReadOnlyCall(call: { verb: string; url: string; body?: string }, hosts: string[], site: (name: string) => string | undefined = () => undefined): boolean {
  let url: URL
  try {
    // Plain keys (a site) say where it goes; a secret's placeholder is only a stand-in here.
    url = new URL(call.url.replace(/\{\{(?:basic:[A-Za-z_]\w*:)?([A-Za-z_]\w*)\}\}/g, (_all, name: string) => site(name) ?? 'x'))
  } catch {
    return false
  }
  if (!hostAllowed(hosts, url, site)) return false
  const verb = call.verb.toUpperCase()
  if (verb === 'GET' || verb === 'HEAD') return true
  return verb === 'POST' && isGraphqlQuery(call.body)
}

/** A GraphQL request body that only queries: decoded first, so an escaped `mutation` is still a mutation. */
function isGraphqlQuery(body: string | undefined): boolean {
  let parsed: unknown
  try {
    parsed = JSON.parse(body ?? '')
  } catch {
    return false
  }
  const operations = Array.isArray(parsed) ? parsed : [parsed]
  return (
    operations.length > 0 &&
    operations.every((op) => {
      const query = op && typeof op === 'object' ? (op as { query?: unknown }).query : undefined
      return typeof query === 'string' && !/\b(mutation|subscription)\b/i.test(query)
    })
  )
}
