import { AdoError, type Person } from './types'

/** Azure DevOps over HTTP, the same for the pages (`@renshi/app`'s fetch) and server.ts (`@renshi/server`'s). */

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

/** Renshi fills these in: the app never sees the token. Azure DevOps ignores Basic's user part, so the organization fills it. */
export const SIGNED_IN = { Authorization: 'Basic {{basic:ADO_ORG:ADO_PAT}}' }
const ORG = 'https://dev.azure.com/{{ADO_ORG}}'

/** Azure DevOps' own files: an attachment, a picture in a description. */
export const FILE = /^https:\/\/dev\.azure\.com\/[^/]+\/(?:[^/]+\/)?_apis\/wit\/attachments\/[\w-]+$/i

const CHECKED = 5 * 60_000
/** Azure DevOps says how long to wait; longer than this, the user hears about it instead. */
const LONGEST_WAIT = 10

const REFUSED = 'Azure DevOps no longer accepts this token'
/** No token entered yet: Trouble says so, not that Azure DevOps refused it. */
export const NOT_CONNECTED = 'Azure DevOps is not connected yet'
const UNREACHABLE = 'Could not reach Azure DevOps'
export const NO_ORG = 'No such organization in Azure DevOps'
/** What the Organization field should hold: Renshi puts it in the address as typed, so a whole address there finds nothing. */
export const ORG_HINT = 'Type only its name, the part after dev.azure.com/'
/** Refused, and the organization could not be told apart from one that does not exist: either may be wrong. */
export const UNSURE = 'Azure DevOps did not let this token into this organization: check the organization name, then the token'

/**
 * The organization's name in an address of it: `https://dev.azure.com/acme/…`, or an older organization's
 * `https://acme.visualstudio.com/`. '' for any other address.
 */
export function orgOf(address: string): string {
  const url = URL.parse(address)
  if (!url) return ''
  if (url.hostname.toLowerCase() === 'dev.azure.com') return decodeURIComponent(url.pathname.split('/').filter(Boolean)[0] ?? '')
  return /^([\w-]+)\.visualstudio\.com$/i.exec(url.hostname)?.[1] ?? ''
}

/** A name, an id or a path in an address. It also keeps `{{…}}` in other people's text from being filled in by Renshi. */
export const enc = encodeURIComponent

/** A body as JSON whose text can never carry `{{` for Renshi to fill: every `{` inside a string goes as `{`. */
export function json(value: unknown): string {
  const MARK = ''
  const hide = (v: unknown): unknown =>
    typeof v === 'string' ? v.replace(/\{/g, MARK) : Array.isArray(v) ? v.map(hide) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, hide(x)])) : v
  return JSON.stringify(hide(value)).replace(//g, '\\u007b')
}

/** A JSON Patch operation, as every write to a work item is. */
export type Op = { op: 'add' | 'replace' | 'remove' | 'test'; path: string; value?: unknown }

export interface CallOptions {
  method?: string
  body?: unknown
  /** `api-version`; null sends none. */
  version?: string | null
  /** The body is a JSON Patch. */
  patch?: boolean
  /** Another Azure DevOps host than dev.azure.com (`almsearch`). */
  host?: string
}

export type Me = Person & { org: string }
export type Client = ReturnType<typeof adoClient>

export function adoClient(fetch: Fetch) {
  async function send(address: string, init: RequestInit, again = true): Promise<Response> {
    let res: Response
    try {
      res = await fetch(address, init)
    } catch (err) {
      // Renshi's own words when a key was never entered.
      if (/No key \w+ yet/.test(String(err))) throw new AdoError('auth', NOT_CONNECTED)
      throw new AdoError('offline', UNREACHABLE)
    }
    const wait = Number(res.headers.get('retry-after') ?? 1)
    if (res.status !== 429 || !again || !(wait <= LONGEST_WAIT)) return res
    await new Promise((done) => setTimeout(done, wait * 1000))
    return send(address, init, false)
  }

  async function call(path: string, options: CallOptions = {}): Promise<any> {
    return (await exchange(path, options)).body
  }

  /** The answer, and the header that points to its next page (Graph's lists). */
  async function exchange(path: string, options: CallOptions = {}): Promise<{ body: any; next?: string }> {
    if (path.includes('{{')) throw new AdoError('other', 'Not an address of Azure DevOps')
    const { method = 'GET', body, version = '7.1', patch, host } = options
    const base = host ? `https://${host}.dev.azure.com/{{ADO_ORG}}` : ORG
    const address = base + path + (version ? `${path.includes('?') ? '&' : '?'}api-version=${version}` : '')
    const headers: Record<string, string> = { ...SIGNED_IN, Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = patch ? 'application/json-patch+json' : 'application/json'
    const res = await send(address, { method, headers, body: body === undefined ? undefined : json(body) })
    if (res.status === 401) signedIn = undefined
    return { body: await answer(res), next: res.headers.get('x-ms-continuationtoken') ?? undefined }
  }

  /**
   * Whether the organization exists, asked without the token: Azure DevOps answers its public `resourceAreas` for one
   * that does, 404 for a name it does not know, 400 for an address typed as the name. Undefined when it says neither.
   */
  async function orgExists(): Promise<boolean | undefined> {
    const res = await fetch(`${ORG}/_apis/resourceAreas`, { headers: { Accept: 'application/json' } }).catch(() => null)
    return res?.ok ? true : res?.status === 404 || res?.status === 400 ? false : undefined
  }

  /** Whose token it is, and the organization's own name. */
  async function signIn(): Promise<Me> {
    const data = await call('/_apis/connectionData', { version: null }).catch(async (err: unknown) => {
      // Azure DevOps may refuse an organization it does not have as it refuses a token: asked again without the token.
      if (!(err instanceof AdoError) || (err.kind !== 'auth' && err.kind !== 'refused') || err.message === NOT_CONNECTED) throw err
      const exists = await orgExists()
      if (exists === false) throw new AdoError('missing', NO_ORG, err.said)
      throw exists ? err : new AdoError('auth', UNSURE, err.said)
    })
    const user = data?.authenticatedUser
    const unique = user?.properties?.Account?.$value
    // A token Azure DevOps does not know of answers as for a stranger.
    if (!user?.id || /^0{8}-/.test(user.id) || !unique) throw new AdoError('auth', REFUSED)
    // The default address first: an older organization's is acme.visualstudio.com, its dev.azure.com/acme another one.
    const location = data.locationServiceData ?? {}
    const mappings: any[] = location.accessMappings ?? []
    const points = [...mappings.filter((m) => m.moniker === location.defaultAccessMappingMoniker), ...mappings].map((m) => String(m?.accessPoint ?? ''))
    const org = points.map(orgOf).find(Boolean) || (await projectOrg())
    return { id: user.id, name: user.customDisplayName || user.providerDisplayName || unique, unique, org }
  }

  /** The organization's name as the address of one of its projects says it, when the sign-in's addresses did not. */
  const projectOrg = async () => orgOf(String((await call('/_apis/projects?$top=1').catch(() => null))?.value?.[0]?.url ?? ''))

  let signedIn: { at: number; as: Promise<Me> } | undefined
  function connection(again = false) {
    if (again || !signedIn || Date.now() - signedIn.at > CHECKED) {
      const mine = { at: Date.now(), as: signIn() }
      signedIn = mine
      mine.as.catch(() => signedIn === mine && (signedIn = undefined))
    }
    return signedIn!.as
  }

  return {
    get: (path: string, options?: Omit<CallOptions, 'method' | 'body'>) => call(path, options),
    /** A page of a list, and the token of the next one when there is more. */
    page: (path: string, options?: Omit<CallOptions, 'method' | 'body'>) => exchange(path, options),
    post: (path: string, body: unknown, options?: Omit<CallOptions, 'method' | 'body'>) => call(path, { ...options, method: 'POST', body }),
    patch: (path: string, ops: Op[] | unknown, options?: Omit<CallOptions, 'method' | 'body'>) => call(path, { patch: Array.isArray(ops), ...options, method: 'PATCH', body: ops }),
    del: (path: string, options?: Omit<CallOptions, 'method' | 'body'>) => call(path, { ...options, method: 'DELETE' }),
    /** `again`: asks Azure DevOps even when it just answered. */
    me: (again?: boolean) => connection(again)
  }
}

async function answer(res: Response): Promise<any> {
  if (!res.ok) throw await failure(res)
  // A sign-in page instead of an answer: the token was not taken.
  if (res.status === 203) throw new AdoError('auth', REFUSED)
  const text = await res.text()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    throw new AdoError('auth', REFUSED)
  }
}

async function failure(res: Response): Promise<AdoError> {
  const body = await res
    .text()
    .then(JSON.parse)
    .catch(() => null)
  const rules: any[] = body?.customProperties?.RuleValidationErrors ?? []
  // A rule's message is often the body's own again: said once.
  const said = [...new Set([body?.message, ...rules.map((r) => r?.errorMessage)].filter((s): s is string => typeof s === 'string' && !!s.trim()).map((s) => s.trim()))]
  if (res.status === 401) return new AdoError('auth', REFUSED, said)
  if (res.status === 403) return new AdoError('refused', 'This token does not allow that', said)
  if (res.status === 404) return new AdoError('missing', 'Azure DevOps did not find it', said)
  if (res.status === 429) return new AdoError('busy', 'Azure DevOps is busy, try again in a moment', said)
  if (res.status >= 500) return new AdoError('offline', UNREACHABLE, said)
  if (res.status >= 400) return new AdoError('refused', 'Azure DevOps refused', said)
  return new AdoError('other', `Azure DevOps answered ${res.status}`, said)
}
