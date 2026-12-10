import { JiraError, type Person } from './types'

/** Jira Cloud over HTTP, the same for the pages (`@renshi/app`'s fetch) and server.ts (`@renshi/server`'s). */

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

/** Whether the token turned out to be one with scopes, kept between launches. */
export interface Memory {
  scoped(): Promise<boolean>
  remember(scoped: boolean): unknown
}

/** Renshi fills these in: the app never sees the email or the token. */
export const SIGNED_IN = { Authorization: 'Basic {{basic:JIRA_EMAIL:JIRA_TOKEN}}' }
const SITE = '{{JIRA_SITE}}'
/** Tokens with scopes are refused by the site itself: they work here only. */
const shared = (cloudId: string) => `https://api.atlassian.com/ex/jira/${cloudId}`

const CHECKED = 5 * 60_000
/** Jira says how long to wait; longer than this, the user hears about it instead. */
const LONGEST_WAIT = 10

const REFUSED = 'Jira no longer accepts this token'
/** No token entered yet: Trouble says so, not that Jira refused it. */
export const NOT_CONNECTED = 'Jira is not connected yet'
const UNREACHABLE = 'Could not reach Jira'
const NOT_JIRA = 'This is not a Jira site'

/** A key, an id or a search in an address. It also keeps `{{…}}` in other people's text from being filled in by Renshi. */
export const enc = encodeURIComponent

export type Client = ReturnType<typeof jiraClient>

export function jiraClient(fetch: Fetch, memory: Memory) {
  async function send(address: string, init: RequestInit, again = true): Promise<Response> {
    let res: Response
    try {
      res = await fetch(address, init)
    } catch (err) {
      // Renshi's own words when a key was never entered.
      if (/No key \w+ yet/.test(String(err))) throw new JiraError('auth', NOT_CONNECTED)
      throw new JiraError('offline', UNREACHABLE)
    }
    const wait = Number(res.headers.get('retry-after') ?? 1)
    if (res.status !== 429 || !again || !(wait <= LONGEST_WAIT)) return res
    await new Promise((done) => setTimeout(done, wait * 1000))
    return send(address, init, false)
  }

  const headers = { ...SIGNED_IN, Accept: 'application/json' }

  /** Atlassian's shared address for this site, by its public id. */
  async function sharedBase(): Promise<string | undefined> {
    const res = await send(`${SITE}/_edge/tenant_info`, { headers: { Accept: 'application/json' } })
    const id = res.ok ? (await res.json().catch(() => null))?.cloudId : undefined
    return typeof id === 'string' && /^[\w-]+$/.test(id) ? shared(id) : undefined
  }

  /**
   * Where this token works, and whose it is. Asked again now and then: with a token that expired, Jira answers many
   * questions as it would to a stranger, with empty lists, where `myself` says no.
   */
  async function signIn(): Promise<{ base: string; me: Person }> {
    const known = await memory.scoped()
    for (const scoped of [known, !known]) {
      const base = scoped ? await sharedBase() : SITE
      const res =
        base &&
        (await send(`${base}/rest/api/3/myself`, { headers }).catch((err) => {
          // The other address is out of reach: the first one's refusal stands.
          if (scoped === known) throw err
        }))
      if (!res || res.status === 401) continue
      const me = await answer(res)
      if (!me?.accountId) throw new JiraError('other', NOT_JIRA)
      if (scoped !== known) await memory.remember(scoped)
      return { base, me: { id: me.accountId, name: me.displayName } }
    }
    throw new JiraError('auth', REFUSED)
  }

  let signedIn: { at: number; as: ReturnType<typeof signIn> } | undefined
  function connection(again = false) {
    if (again || !signedIn || Date.now() - signedIn.at > CHECKED) {
      const mine = { at: Date.now(), as: signIn() }
      signedIn = mine
      mine.as.catch(() => signedIn === mine && (signedIn = undefined))
    }
    return signedIn!.as
  }

  async function call(path: string, method = 'GET', body?: unknown): Promise<any> {
    if (path.includes('{{')) throw new JiraError('other', 'Not an address of Jira')
    const { base } = await connection()
    const res = await send(base + path, { method, headers: body === undefined ? headers : { ...headers, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    if (res.status === 401) signedIn = undefined
    return answer(res)
  }

  return {
    get: (path: string) => call(path),
    post: (path: string, body: unknown) => call(path, 'POST', body),
    put: (path: string, body: unknown) => call(path, 'PUT', body),
    del: (path: string) => call(path, 'DELETE'),
    /** `again`: asks Jira even when it just answered. */
    me: async (again?: boolean) => (await connection(again)).me,
    base: async () => (await connection()).base
  }
}

async function answer(res: Response): Promise<any> {
  if (!res.ok) throw await failure(res)
  const text = await res.text()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    throw new JiraError('other', NOT_JIRA)
  }
}

async function failure(res: Response): Promise<JiraError> {
  const body = await res
    .text()
    .then(JSON.parse)
    .catch(() => null)
  const said = [...(body?.errorMessages ?? []), ...Object.values(body?.errors ?? {}), body?.message].filter((s): s is string => typeof s === 'string' && !!s.trim())
  // A token with scopes that lacks the one this needs.
  if (res.status === 401 && said.some((s) => /scope/i.test(s))) return new JiraError('refused', 'This token does not allow that', said)
  if (res.status === 401) return new JiraError('auth', REFUSED, said)
  if (res.status === 404) return new JiraError('missing', 'Jira did not find it', said)
  if (res.status === 429) return new JiraError('busy', 'Jira is busy, try again in a moment', said)
  if (res.status >= 500) return new JiraError('offline', UNREACHABLE, said)
  if (res.status >= 400) return new JiraError('refused', 'Jira refused', said)
  return new JiraError('other', `Jira answered ${res.status}`, said)
}
