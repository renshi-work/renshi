import { generationOf, majorOf, odooClient, type Fetch } from './client'
import { OdooError } from './types'

/**
 * The install dialog's questions (`describeKeys`) and the key check (`checkKeys`), with the fetch given: server.ts
 * passes `@renshi/server`'s, a test its own.
 */

/** What `describeKeys` answers the install dialog (the framework's `KeysDescription`). */
export interface KeysDescription {
  show?: string[]
  fill?: Record<string, string>
  choices?: Record<string, string[]>
  hints?: Record<string, string>
  line?: string
  problem?: { key: string; line: string }
}

const ALL = ['ODOO_SITE', 'ODOO_LOGIN', 'ODOO_DATABASE', 'ODOO_API_KEY']
const NOT_ODOO = { key: 'ODOO_SITE', line: 'No Odoo at this address.' }
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/

/** The address typed, as an origin: https, except on this computer. */
export function siteOrigin(typed: string): string | undefined {
  const text = typed.trim()
  if (!text) return undefined
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `http://${text}`)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
    return LOCAL.test(url.hostname) ? url.origin : `https://${url.host}`
  } catch {
    return undefined
  }
}

/** Odoo Online names the database after the address: "acme" for acme.odoo.com. */
const onlineName = (origin: string) => /^https:\/\/([a-z0-9-]+)\.odoo\.com$/i.exec(origin)?.[1]

async function rpc(fetch: Fetch, url: string, params: unknown): Promise<{ result?: any; error?: any } | undefined> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', method: 'call', id: 1, params }) })
    if (!res.ok) return undefined
    const answer = await res.json().catch(() => undefined)
    return answer && typeof answer === 'object' && answer.jsonrpc === '2.0' ? answer : undefined
  } catch {
    return undefined
  }
}

/**
 * What the dialog asks, once an address is typed (the plain values typed so far, no secret). 19 and later: the
 * address and the key (and the database when the address serves several); 18 and earlier: all four, the database
 * filled in; a version hidden: all four, Login and Database marked "Odoo 18 and earlier"; not an Odoo: a problem.
 */
export async function describeKeysWith(fetch: Fetch, values: Record<string, string>): Promise<KeysDescription> {
  const site = siteOrigin(values.ODOO_SITE ?? '')
  if (!site) return { problem: NOT_ODOO }
  const info = await rpc(fetch, `${site}/web/webclient/version_info`, {})
  // An older route that also answers without a key, where a proxy keeps the web client's to itself.
  const common = info?.result ? undefined : await rpc(fetch, `${site}/jsonrpc`, { service: 'common', method: 'version', args: [] })
  const major = majorOf((info?.result ?? common?.result)?.server_version_info)
  const listed = await rpc(fetch, `${site}/web/database/list`, {})
  const databases: string[] = Array.isArray(listed?.result) ? listed.result.filter((d: unknown) => typeof d === 'string') : []

  if (!major) {
    // Something answered Odoo's way (a refused list is still JSON-RPC): an Odoo that hides its version.
    if (!info && !common && !listed) return { problem: NOT_ODOO }
    const hint = 'Odoo 18 and earlier'
    return { show: ALL, hints: { ODOO_LOGIN: hint, ODOO_DATABASE: hint }, ...database(site, databases) }
  }
  const line = `Odoo ${major}`
  if (generationOf(major) === 'json2') {
    const several = databases.length > 1
    return { show: several ? ['ODOO_SITE', 'ODOO_DATABASE', 'ODOO_API_KEY'] : ['ODOO_SITE', 'ODOO_API_KEY'], line, ...(several && { choices: { ODOO_DATABASE: databases } }) }
  }
  return { show: ALL, line, ...database(site, databases) }
}

/** The database to fill in: the name before .odoo.com, else the only one listed; a choice when several are. */
function database(site: string, listed: string[]): Pick<KeysDescription, 'fill' | 'choices'> {
  const online = onlineName(site)
  const one = online && (!listed.length || listed.includes(online)) ? online : listed.length === 1 ? listed[0] : undefined
  return { ...(one && { fill: { ODOO_DATABASE: one } }), ...(listed.length > 1 && { choices: { ODOO_DATABASE: listed } }) }
}

/** Renshi's check of all the keys together: who they open, or which one is at fault. */
export async function checkKeysWith(fetch: Fetch): Promise<{ ok: boolean; account?: string; user?: string; key?: string; line?: string }> {
  const client = odooClient(fetch, { known: async () => undefined, remember: () => {} })
  try {
    const me = await client.who(true)
    const base = String(await client.call('res.users', 'get_base_url', { ids: [me.uid] }).catch(() => ''))
    return { ok: true, account: URL.parse(base)?.host ?? base, user: me.name }
  } catch (err) {
    if (!(err instanceof OdooError)) throw err
    if (err.kind === 'noapi') return { ok: false, key: 'ODOO_API_KEY', line: 'This Odoo plan has no API.' }
    if (err.kind === 'auth') return { ok: false, ...(err.key && { key: err.key }) }
    // The address answers, but no Odoo is there.
    if (err.kind === 'other' || err.kind === 'missing') return { ok: false, key: 'ODOO_SITE' }
    throw err
  }
}
