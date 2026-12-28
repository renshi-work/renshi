import { OdooError, type Generation } from './types'

/**
 * Odoo over HTTP, one `call(model, method, named)` for both of its external APIs, the same for the pages (`@renshi/app`'s
 * fetch), server.ts (`@renshi/server`'s) and a Node test (a fetch that fills the keys itself):
 *
 * - JSON-2 (19 and later): `POST {site}/json/2/<model>/<method>`, the key as `Authorization: bearer`, `X-Odoo-Database`
 *   when the address serves several databases; the body is the named arguments, `ids` and `context`.
 * - JSON-RPC (18 and earlier): `POST {site}/jsonrpc`, `common.authenticate(db, login, key)` once for the uid, then
 *   `object.execute_kw(db, uid, key, model, method, args, kwargs)`. The database, login and key go in the body: Renshi
 *   fills `{{ODOO_DATABASE}}`, `{{ODOO_LOGIN}}` and `{{ODOO_API_KEY}}` there (the manifest's `inBody`).
 *
 * Renshi fills every `{{NAME}}` of the keys that say `inBody`, wherever it is in a body: no other text the app puts there
 * (titles, notes, search words) may carry `{{`, so `body` writes each `{` that follows another as `{`.
 */

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

/** What the app learnt about this Odoo and this key, kept between launches (server.ts's memory table). */
export interface Known {
  generation: Generation
  /** "17.0", "saas~18.3", "19.0". */
  version: string
  major: number
  uid: number
  partnerId: number
  name: string
  companyIds: number[]
  inbox: boolean
}

export interface Memory {
  known(): Promise<Known | undefined>
  remember(known: Known | null): unknown
}

/** Renshi fills these in: the app never sees the address's key, login or database. */
export const SITE = '{{ODOO_SITE}}'
const KEY = '{{ODOO_API_KEY}}'
const DATABASE = '{{ODOO_DATABASE}}'
const LOGIN = '{{ODOO_LOGIN}}'

/** How long what was learnt holds before it is asked again (a user may join a company). */
const CHECKED = 30 * 60_000

const REFUSED = 'Odoo no longer accepts this key'
/** No key entered yet: Trouble says so, not that Odoo refused it. */
export const NOT_CONNECTED = 'Odoo is not connected yet'
const UNREACHABLE = 'Could not reach Odoo'
const NOT_ODOO = 'No Odoo at this address'
const NO_API = 'This Odoo plan has no API'

/**
 * JSON for a request body: no `{{` survives in it, so Renshi fills nothing the app did not mean. `{` only follows `{` inside
 * a string (an object's `{` is followed by `"` or `}`), where `{` reads the same.
 */
export const body = (value: unknown) => JSON.stringify(value).replace(/\{(?=\{)/g, '\\u007b')

/** Odoo's answer to version_info: 17 → [17, 0, 0, 'final', 0, ''], saas → ['saas~18', 3, …]. */
export function majorOf(info: unknown): number | undefined {
  const first = Array.isArray(info) ? info[0] : undefined
  const n = typeof first === 'number' ? first : Number(/(\d+)/.exec(String(first ?? ''))?.[1])
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** JSON-2 came with 19 (Odoo Online's saas~18.x builds before it answer JSON-RPC only). */
export const generationOf = (major: number): Generation => (major >= 19 ? 'json2' : 'jsonrpc')

export type Client = ReturnType<typeof odooClient>

/** Named arguments of the ORM methods the app calls, as execute_kw's positional args and kwargs (JSON-RPC). */
const POSITIONAL: Record<string, string[]> = {
  search_read: ['domain'],
  search_count: ['domain'],
  search: ['domain'],
  read: ['ids'],
  read_group: ['domain', 'fields', 'groupby'],
  // saas~18.2 and later (the agents' read_group asks it from 19).
  formatted_read_group: ['domain', 'groupby', 'aggregates'],
  create: ['vals_list'],
  write: ['ids', 'vals'],
  unlink: ['ids'],
  fields_get: ['allfields'],
  name_search: ['name'],
  // Methods of the model without arguments (`@api.model`).
  get_available_models: [],
  context_get: []
}

/** `ids` go first for every other method (a method on records: message_post, action_feedback…). */
function executeKw(method: string, named: Record<string, unknown>): { args: unknown[]; kwargs: Record<string, unknown> } {
  const positional = POSITIONAL[method] ?? (named.ids !== undefined ? ['ids'] : [])
  const args = positional.map((name) => named[name] ?? (name === 'domain' ? [] : name === 'allfields' ? [] : undefined))
  const kwargs = Object.fromEntries(Object.entries(named).filter(([name, value]) => !positional.includes(name) && value !== undefined))
  return { args, kwargs }
}

export function odooClient(fetch: Fetch, memory: Memory) {
  async function post(path: string, text: string, headers: Record<string, string> = {}): Promise<Response> {
    try {
      return await fetch(`${SITE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: text })
    } catch (err) {
      // Renshi's own words when a key was never entered.
      if (/No key \w+ yet/.test(String(err))) throw new OdooError('auth', NOT_CONNECTED)
      throw new OdooError('offline', UNREACHABLE)
    }
  }

  /** JSON-RPC's envelope; `params` is JSON already (its keys' placeholders written in by the caller). */
  async function rpc(path: string, params: string): Promise<any> {
    const res = await post(path, `{"jsonrpc":"2.0","method":"call","id":1,"params":${params}}`)
    if (res.status === 404) throw new OdooError('other', NOT_ODOO)
    if (res.status === 429) throw new OdooError('busy', 'Odoo is busy, try again in a moment')
    if (res.status >= 500) throw new OdooError('offline', UNREACHABLE)
    const answer = await res.json().catch(() => {
      throw new OdooError('other', NOT_ODOO)
    })
    if (answer?.jsonrpc !== '2.0') throw new OdooError('other', NOT_ODOO)
    if (answer.error) throw rpcFailure(answer.error)
    // A method that returns nothing comes back without `result`.
    return answer.result
  }

  /** The Odoo's version, asked without a key. */
  async function version(): Promise<{ version: string; major: number } | undefined> {
    try {
      const info = await rpc('/web/webclient/version_info', '{}')
      const major = majorOf(info?.server_version_info)
      return major ? { version: String(info.server_version ?? major), major } : undefined
    } catch (err) {
      if (err instanceof OdooError && err.kind === 'offline') throw err
      return undefined
    }
  }

  // ---- JSON-2 ----

  async function json2(model: string, method: string, named: Record<string, unknown>): Promise<any> {
    const res = await post(`/json/2/${model}/${method}`, body(named), { Authorization: `bearer ${KEY}`, 'X-Odoo-Database': DATABASE })
    const text = await res.text()
    let answer: any
    try {
      answer = text ? JSON.parse(text) : null
    } catch {
      if (res.ok || res.status === 404) throw new OdooError('other', NOT_ODOO)
      answer = null
    }
    if (res.ok) return answer
    throw json2Failure(res.status, answer)
  }

  // ---- JSON-RPC ----

  async function authenticate(): Promise<number> {
    const uid = await rpc('/jsonrpc', `{"service":"common","method":"authenticate","args":["${DATABASE}","${LOGIN}","${KEY}",{}]}`).catch((err) => {
      // Odoo opens the database first: a name it does not have fails there, before the key is looked at.
      if (err instanceof OdooError && err.kind === 'other' && /OperationalError|KeyError|database/i.test(err.said.join(' '))) {
        throw new OdooError('auth', 'Odoo has no database of this name', err.said, 'ODOO_DATABASE')
      }
      throw err
    })
    if (typeof uid !== 'number' || !uid) throw new OdooError('auth', REFUSED)
    return uid
  }

  async function jsonrpc(uid: number, model: string, method: string, named: Record<string, unknown>): Promise<any> {
    const { args, kwargs } = executeKw(method, named)
    return rpc('/jsonrpc', `{"service":"object","method":"execute_kw","args":["${DATABASE}",${uid},"${KEY}",${body(model)},${body(method)},${body(args)},${body(kwargs)}]}`)
  }

  // ---- who: once, then kept ----

  async function learn(): Promise<Known> {
    const found = await version()
    let generation: Generation | undefined = found && generationOf(found.major)
    // A proxy hides the version: JSON-2 answers for itself, or not at all.
    if (!generation) generation = await json2('res.users', 'context_get', {}).then(
      () => 'json2' as const,
      (err) => {
        if (err instanceof OdooError && err.kind === 'auth') throw err
        return 'jsonrpc' as const
      }
    )
    const uid = generation === 'json2' ? Number((await json2('res.users', 'context_get', {}))?.uid) : await authenticate()
    if (!uid) throw new OdooError('auth', REFUSED)
    const ask = (model: string, method: string, named: Record<string, unknown>) => (generation === 'json2' ? json2(model, method, named) : jsonrpc(uid, model, method, named))
    const [user] = await ask('res.users', 'read', { ids: [uid], fields: ['name', 'partner_id', 'company_ids', 'notification_type'] })
    if (!user) throw new OdooError('auth', REFUSED)
    // An archived company is refused in a context: only those Odoo still lists.
    const companies: { id: number }[] = await ask('res.company', 'search_read', { domain: [['id', 'in', user.company_ids]], fields: ['id'] })
    const major = found?.major ?? (generation === 'json2' ? 19 : 18)
    return {
      generation,
      version: found?.version ?? String(major),
      major,
      uid,
      partnerId: user.partner_id[0],
      name: user.name,
      companyIds: companies.map((c) => c.id).filter((id) => user.company_ids.includes(id)),
      inbox: user.notification_type === 'inbox'
    }
  }

  let known: { at: number; as: Promise<Known> } | undefined
  let started = false
  /**
   * What is known of this Odoo and this key: from memory the first time, then asked of Odoo every half hour (a user may
   * join a company, change their inbox preference). `again`: asked now.
   */
  function who(again = false): Promise<Known> {
    if (!again && known && Date.now() - known.at < CHECKED) return known.as
    const fromMemory = !started && !again
    started = true
    const mine = {
      at: Date.now(),
      as: (async () => {
        const kept = fromMemory ? await memory.known() : undefined
        if (kept) return kept
        const learnt = await learn()
        await memory.remember(learnt)
        return learnt
      })()
    }
    known = mine
    mine.as.catch(() => known === mine && (known = undefined))
    return mine.as
  }

  /**
   * One ORM call with every company of the user in its context. `named` = the method's named arguments (JSON-2's
   * body): `domain`, `fields`, `limit`, `offset`, `order`, `ids`, `vals`, `vals_list`, `body`… A refused key is asked
   * again once (a uid of another key, a key changed since).
   */
  async function call<T = any>(model: string, method: string, named: Record<string, unknown> = {}, again = true): Promise<T> {
    const k = await who()
    const context = { ...(named.context as object), allowed_company_ids: k.companyIds }
    try {
      return k.generation === 'json2' ? await json2(model, method, { ...named, context }) : await jsonrpc(k.uid, model, method, { ...named, context })
    } catch (err) {
      if (again && err instanceof OdooError && err.kind === 'auth') {
        await who(true)
        return call(model, method, named, false)
      }
      throw err
    }
  }

  return {
    call,
    /** What is known of this Odoo and this key (`again`: asked of Odoo, not memory). */
    who,
    /** The version without a key (install dialog, checks). */
    version
  }
}

// ---- errors ----

/** Odoo's exception names, as both APIs give them ("odoo.exceptions.AccessError"). */
function errorKind(name: string, said: string[]): OdooError['kind'] {
  const text = said.join(' ')
  if (/plan|subscription/i.test(text) && /api/i.test(text)) return 'noapi'
  if (/AccessDenied/.test(name) || /SessionExpired/.test(name)) return 'auth'
  if (/MissingError/.test(name)) return 'missing'
  if (/AccessError/.test(name)) return /compan/i.test(text) ? 'auth' : 'missing'
  if (/UserError|ValidationError|RedirectWarning|ValueError/.test(name)) return 'refused'
  return 'other'
}

const MESSAGES: Record<OdooError['kind'], string> = {
  auth: REFUSED,
  noapi: NO_API,
  missing: 'It does not exist, or you may not see it',
  offline: UNREACHABLE,
  refused: 'Odoo refused',
  busy: 'Odoo is busy, try again in a moment',
  other: 'Odoo could not do it'
}

function failure(name: string, message: unknown): OdooError {
  // Without words, the exception's name at least ("psycopg2.OperationalError").
  const said = typeof message === 'string' && message.trim() ? [message.trim()] : name ? [name] : []
  const kind = errorKind(name, said)
  return new OdooError(kind, MESSAGES[kind], said)
}

/** JSON-RPC answers 200 with `error`: `{ code, message, data: { name, message } }`. */
function rpcFailure(error: any): OdooError {
  return failure(String(error?.data?.name ?? ''), error?.data?.message ?? error?.message)
}

/** JSON-2: 401 a refused key, 403 not allowed, 404 no such model or method, 422 wrong arguments; the body names the exception. */
function json2Failure(status: number, answer: any): OdooError {
  const name = String(answer?.name ?? '')
  if (status === 401) return new OdooError('auth', REFUSED, answer?.message ? [answer.message] : [])
  if (status === 429) return new OdooError('busy', MESSAGES.busy)
  if (status >= 500 && !name) return new OdooError('offline', UNREACHABLE)
  if (status === 404 && !name) return new OdooError('other', NOT_ODOO)
  return failure(name || (status === 403 ? 'AccessError' : ''), answer?.message)
}
