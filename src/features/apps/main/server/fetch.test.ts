import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type * as DnsPromises from 'node:dns/promises'
import { afterAll, describe, expect, it, vi } from 'vitest'
import type { FetchScope } from './fetch'

// A name that answers one address when checked and another when connected (DNS rebinding): `rebind` names it.
const dns = vi.hoisted(() => ({ rebind: undefined as string | undefined }))
vi.mock('node:dns/promises', async (actual) => {
  const real = await actual<typeof DnsPromises>()
  const lookup = ((host: string, options: object) =>
    host === dns.rebind ? Promise.resolve([{ address: '93.184.215.14', family: 4 }]) : real.lookup(host, options as never)) as typeof real.lookup
  return { ...real, default: { ...real, lookup }, lookup }
})

const { appFetch, appFetchDataUrl, filledRequest, fillKeys, NoKeyError, setOwnPorts } = await import('./fetch')

const scope = (keys: Record<string, string>): FetchScope => ({ key: (name) => keys[name] })

describe('fillKeys', () => {
  it("puts the holder's keys where the app wrote {{NAME}}", () => {
    expect(fillKeys('Bearer {{LINEAR_API_KEY}}', scope({ LINEAR_API_KEY: 'lin_123' }))).toBe('Bearer lin_123')
    expect(fillKeys('https://{{JIRA_SITE}}/rest/api/3/myself', scope({ JIRA_SITE: 'acme.atlassian.net' }))).toBe('https://acme.atlassian.net/rest/api/3/myself')
  })

  it('gives {{basic:USER:PASSWORD}} as Basic sign-in wants it', () => {
    const filled = fillKeys('Basic {{basic:JIRA_EMAIL:JIRA_TOKEN}}', scope({ JIRA_EMAIL: 'me@acme.com', JIRA_TOKEN: 't0k' }))
    expect(filled).toBe(`Basic ${Buffer.from('me@acme.com:t0k').toString('base64')}`)
  })

  it('leaves text without a placeholder as it is, and names a key not entered yet instead of sending the placeholder', () => {
    expect(fillKeys('application/json', undefined)).toBe('application/json')
    expect(() => fillKeys('Bearer {{SENTRY_TOKEN}}', scope({}))).toThrow(/No key SENTRY_TOKEN yet/)
    expect(() => fillKeys('Bearer {{SENTRY_TOKEN}}', undefined)).toThrow(/No key SENTRY_TOKEN yet/)
  })

  it('reads a key once per placeholder, so a value holding braces is never filled again', () => {
    expect(fillKeys('{{A}}', scope({ A: '{{B}}', B: 'b' }))).toBe('{{B}}')
  })

  it('fills an optional plain key with no value as the empty string, never a secret one', () => {
    const optional = (secret: boolean): FetchScope => ({ key: () => undefined, secret: () => secret, optional: () => true })
    expect(fillKeys('db={{DB}}', optional(false))).toBe('db=')
    expect(() => fillKeys('{{DB}}', optional(true))).toThrow(/No key DB yet/)
  })

  it('fills only the keys `only` names, leaving any other placeholder as it is', () => {
    expect(fillKeys('{{A}} {{B}} {{basic:A:B}}', scope({ A: 'a', B: 'b' }), (n) => n === 'A')).toBe('a {{B}} {{basic:A:B}}')
  })
})

describe('appFetch: keys go only to their hosts', () => {
  const servers: Server[] = []
  afterAll(() => servers.forEach((s) => s.close()))

  /** A loopback server: what it received, and how it answers. */
  async function serve(answer: (req: IncomingMessage, res: ServerResponse, body: string) => void) {
    const seen: { url: string; headers: IncomingMessage['headers']; method: string; body: string }[] = []
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        seen.push({ url: req.url ?? '', headers: req.headers, method: req.method ?? '', body })
        answer(req, res, body)
      })
    })
    servers.push(server)
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    return { origin, seen }
  }

  const keyed = (keys: Record<string, string>, hosts: Record<string, string[]>, plain: string[] = []): FetchScope => ({
    key: (name) => keys[name],
    secret: (name) => !plain.includes(name),
    hosts: (name) => hosts[name] ?? []
  })

  it('names a key of the address not entered yet as such, as it does a secret one', async () => {
    // A site key with no value counts as secret (keyRules): it was shaped as `x`, "Not a full address".
    const none: FetchScope = { key: () => undefined, secret: () => true, hosts: () => [] }
    const site = appFetch({ url: '{{ODOO_SITE}}/web/webclient/version_info', method: 'POST', body: '{}' }, none)
    await expect(site).rejects.toThrow(/^No key ODOO_SITE yet/)
    await expect(site).rejects.toBeInstanceOf(NoKeyError)
    await expect(appFetchDataUrl({ url: '{{JIRA_SITE}}/avatar.png' }, none)).rejects.toBeInstanceOf(NoKeyError)
    const header = appFetch({ url: 'https://api.linear.app/graphql', headers: { Authorization: '{{LINEAR_API_KEY}}' } }, keyed({}, { LINEAR_API_KEY: ['https://api.linear.app'] }))
    await expect(header).rejects.toBeInstanceOf(NoKeyError)
    // An address that is not one with its keys in stays "Not a full address".
    await expect(appFetch({ url: '{{ODOO_SITE}}/x' }, scope({ ODOO_SITE: 'not an address' }))).rejects.toThrow(/Not a full address/)
  })

  it("fills Odoo's connector on the site, without the database header when there is none", () => {
    const headers = { Authorization: 'Bearer {{ODOO_API_KEY}}', 'X-Odoo-Database': '{{ODOO_DATABASE}}' }
    const odoo = (database?: string): FetchScope => ({
      key: (name) => ({ ODOO_SITE: 'https://acme.odoo.com', ODOO_API_KEY: 's3cret', ODOO_DATABASE: database })[name],
      secret: (name) => name === 'ODOO_API_KEY',
      hosts: () => ['{{ODOO_SITE}}'],
      optional: (name) => name === 'ODOO_DATABASE'
    })
    const out = filledRequest('{{ODOO_SITE}}/mcp', headers, odoo())
    expect(out.url.href).toBe('https://acme.odoo.com/mcp')
    expect(out.headers).toEqual({ Authorization: 'Bearer s3cret' })
    expect(filledRequest('{{ODOO_SITE}}/mcp', headers, odoo('acme')).headers).toEqual({ Authorization: 'Bearer s3cret', 'X-Odoo-Database': 'acme' })
  })

  it('refuses a secret toward another host before any request', async () => {
    const scope = keyed({ K: 's3cret' }, { K: ['https://api.example.com'] })
    await expect(appFetch({ url: 'https://evil.example/?k={{K}}' }, scope)).rejects.toThrow(/K only goes to api\.example\.com, not https:\/\/evil\.example/)
    await expect(appFetch({ url: 'https://evil.example/', headers: { 'X-Api-Key': '{{K}}' } }, scope)).rejects.toThrow(/only goes to/)
  })

  it('refuses a secret over plain http to another computer', async () => {
    const scope = keyed({ K: 's3cret' }, { K: ['https://api.example.com'] })
    await expect(appFetch({ url: 'http://api.example.com/', headers: { Authorization: '{{K}}' } }, scope)).rejects.toThrow(/only goes to/)
  })

  it('refuses a secret that would decide where the request goes', async () => {
    const scope = keyed({ K: 'evil.com/' }, { K: ['https://*.example.com'] })
    await expect(appFetch({ url: 'https://{{K}}.example.com/' }, scope)).rejects.toThrow()
  })

  it('drops keyed headers on a redirect to another origin', async () => {
    const b = await serve((_req, res) => res.end('ok'))
    const a = await serve((_req, res) => {
      res.writeHead(302, { Location: `${b.origin}/landed` })
      res.end()
    })
    const scope = keyed({ K: 's3cret' }, { K: [a.origin] })
    const res = await appFetch({ url: `${a.origin}/start`, headers: { 'X-Api-Key': '{{K}}', 'PRIVATE-TOKEN': 'Bearer {{K}}' } }, scope)
    expect(res.status).toBe(200)
    expect(a.seen[0].headers['x-api-key']).toBe('s3cret')
    expect(b.seen[0].url).toBe('/landed')
    expect(b.seen[0].headers['x-api-key']).toBeUndefined()
    expect(b.seen[0].headers['private-token']).toBeUndefined()
    expect(b.seen[0].headers.accept).toBe('application/json')
  })

  it('turns a POST into a GET on a 303, keeps it on a 307 to the same origin, and never sends a body to another', async () => {
    const b = await serve((_req, res) => res.end('ok'))
    const a = await serve((req, res) => {
      if (req.url === '/next') return res.end('ok')
      const there = req.url === '/keep' ? '/next' : `${b.origin}/next`
      res.writeHead(req.url === '/see' ? 303 : req.url === '/away' ? 308 : 307, { Location: there })
      res.end()
    })
    await appFetch({ url: `${a.origin}/see`, method: 'POST', body: '{"a":1}' })
    expect(b.seen[0]).toMatchObject({ method: 'GET', body: '' })
    await appFetch({ url: `${a.origin}/keep`, method: 'POST', body: '{"a":1}' })
    expect(a.seen.at(-1)).toMatchObject({ url: '/next', method: 'POST', body: '{"a":1}' })
    await expect(appFetch({ url: `${a.origin}/away`, method: 'POST', body: '{"a":1}' })).rejects.toThrow(/redirects where it should not/)
    await expect(appFetch({ url: `${a.origin}/other`, method: 'POST', body: '{"a":1}' })).rejects.toThrow(/redirects where it should not/)
    expect(b.seen).toHaveLength(1)
  })

  it('gives back {{NAME}} where the response echoes a key', async () => {
    const echo = await serve((req, res) => {
      res.setHeader('X-Echo', String(req.headers.authorization))
      res.end(JSON.stringify({ youSent: req.headers.authorization, raw: 's3cret' }))
    })
    const scope = keyed({ K: 's3cret', USER: 'me@acme.com' }, { K: [echo.origin] }, ['USER'])
    const res = await appFetch({ url: `${echo.origin}/`, headers: { Authorization: 'Basic {{basic:USER:K}}' } }, scope)
    expect(res.body).toBe(JSON.stringify({ youSent: 'Basic {{basic:USER:K}}', raw: '{{K}}' }))
    expect(res.headers['x-echo']).toBe('Basic {{basic:USER:K}}')
  })

  describe('keys in the body (inBody)', () => {
    /** Odoo's keys: a site, an optional login and database, a secret only toward the site; all but the site in the body. */
    const odoo = (site: string, keys: Record<string, string>): FetchScope => ({
      key: (name) => ({ ODOO_SITE: site, ...keys })[name],
      secret: (name) => name === 'ODOO_API_KEY',
      hosts: (name) => (name === 'ODOO_API_KEY' ? ['{{ODOO_SITE}}'] : []),
      optional: (name) => name === 'ODOO_LOGIN' || name === 'ODOO_DATABASE',
      inBody: (name) => ['ODOO_LOGIN', 'ODOO_DATABASE', 'ODOO_API_KEY'].includes(name)
    })
    const rpc = JSON.stringify({ params: { args: ['{{ODOO_DATABASE}}', '{{ODOO_LOGIN}}', '{{ODOO_API_KEY}}', '{{OTHER}}', '{{ODOO_SITE}}'] } })

    it('fills the inBody keys of a string body, and leaves any other placeholder', async () => {
      const site = await serve((_req, res, body) => res.end(body))
      await appFetch({ url: '{{ODOO_SITE}}/jsonrpc', method: 'POST', body: rpc }, odoo(site.origin, { ODOO_DATABASE: 'acme', ODOO_LOGIN: 'me@acme.com', ODOO_API_KEY: 's3cret' }))
      expect(JSON.parse(site.seen[0].body).params.args).toEqual(['acme', 'me@acme.com', 's3cret', '{{OTHER}}', '{{ODOO_SITE}}'])
    })

    it('keeps a value with quotes or backslashes one JSON string in a JSON body', async () => {
      const site = await serve((_req, res, body) => res.end(body))
      await appFetch({ url: '{{ODOO_SITE}}/jsonrpc', method: 'POST', body: rpc }, odoo(site.origin, { ODOO_DATABASE: 'a"b\\c', ODOO_LOGIN: 'x', ODOO_API_KEY: 's' }))
      expect(JSON.parse(site.seen[0].body).params.args[0]).toBe('a"b\\c')
    })

    it('refuses a secret in the body toward another host, before any request', async () => {
      const elsewhere = await serve((_req, res) => res.end('ok'))
      const scope = odoo('https://acme.odoo.com', { ODOO_API_KEY: 's3cret' })
      await expect(appFetch({ url: `${elsewhere.origin}/jsonrpc`, method: 'POST', body: rpc }, scope)).rejects.toThrow(/ODOO_API_KEY only goes to acme\.odoo\.com/)
      expect(elsewhere.seen).toHaveLength(0)
    })

    it('gives back {{NAME}} where the response echoes a key sent in the body', async () => {
      const site = await serve((_req, res, body) => res.end(JSON.stringify({ error: `AccessDenied for ${JSON.parse(body).params.args[2]}` })))
      const res = await appFetch({ url: '{{ODOO_SITE}}/jsonrpc', method: 'POST', body: rpc }, odoo(site.origin, { ODOO_API_KEY: 's3cret' }))
      expect(JSON.parse(res.body)).toEqual({ error: 'AccessDenied for {{ODOO_API_KEY}}' })
    })

    it('fills an empty optional key as "", and drops a header it leaves empty', async () => {
      const site = await serve((_req, res) => res.end('ok'))
      const scope = odoo(site.origin, { ODOO_API_KEY: 's3cret' })
      await appFetch({ url: '{{ODOO_SITE}}/json/2/res.users/read', method: 'POST', headers: { Authorization: 'bearer {{ODOO_API_KEY}}', 'X-Odoo-Database': '{{ODOO_DATABASE}}' }, body: '{"db":"{{ODOO_DATABASE}}"}' }, scope)
      expect(site.seen[0].headers.authorization).toBe('bearer s3cret')
      expect(site.seen[0].headers['x-odoo-database']).toBeUndefined()
      expect(site.seen[0].body).toBe('{"db":""}')
    })

    it('never fills a key without inBody in the body', async () => {
      const site = await serve((_req, res) => res.end('ok'))
      const scope: FetchScope = { key: () => 's3cret', secret: () => true, hosts: () => [site.origin] }
      await appFetch({ url: `${site.origin}/`, method: 'POST', body: '{"k":"{{K}}"}' }, scope)
      expect(site.seen[0].body).toBe('{"k":"{{K}}"}')
    })
  })

  it('reaches only the origins the scope allows, redirects included (describeKeys)', async () => {
    const other = await serve((_req, res) => res.end('ok'))
    const site = await serve((req, res) => {
      if (req.url === '/away') {
        res.writeHead(302, { Location: `${other.origin}/` })
        return res.end()
      }
      res.end('ok')
    })
    const scope: FetchScope = { key: () => undefined, secret: () => true, hosts: () => [], origins: [site.origin] }
    expect((await appFetch({ url: `${site.origin}/web/webclient/version_info`, method: 'POST', body: '{}' }, scope)).status).toBe(200)
    await expect(appFetch({ url: `${other.origin}/` }, scope)).rejects.toThrow(/not http:\/\/127\.0\.0\.1/)
    await expect(appFetch({ url: `${site.origin}/away` }, scope)).rejects.toThrow(/redirects where it should not/)
    expect(other.seen).toHaveLength(0)
  })

  it('works for a Jira-shaped site with Basic sign-in', async () => {
    const site = await serve((req, res) => res.end(JSON.stringify({ path: req.url, auth: req.headers.authorization === `Basic ${Buffer.from('me@acme.com:t0k').toString('base64')}` })))
    const scope = keyed({ JIRA_SITE: site.origin, JIRA_EMAIL: 'me@acme.com', JIRA_TOKEN: 't0k' }, { JIRA_TOKEN: ['{{JIRA_SITE}}'] }, ['JIRA_SITE', 'JIRA_EMAIL'])
    const res = await appFetch({ url: '{{JIRA_SITE}}/rest/api/3/myself', headers: { Authorization: 'Basic {{basic:JIRA_EMAIL:JIRA_TOKEN}}' } }, scope)
    expect(JSON.parse(res.body)).toEqual({ path: '/rest/api/3/myself', auth: true })
  })

  it("never reaches Renshi's own ports on this computer, by address, name or redirect; other local ports stay open", async () => {
    const own = await serve((_req, res) => res.end('[{"webSocketDebuggerUrl":"ws://…"}]'))
    const port = Number(new URL(own.origin).port)
    const app = await serve((req, res) => {
      if (req.url === '/to-renshi') {
        res.writeHead(302, { Location: `http://localhost:${port}/json/list` })
        return res.end()
      }
      res.end('ok')
    })
    setOwnPorts(() => [port])
    try {
      for (const url of [`${own.origin}/json/list`, `http://localhost:${port}/json`, `http://[::ffff:127.0.0.1]:${port}/`, `http://0.0.0.0:${port}/`]) {
        await expect(appFetch({ url })).rejects.toThrow(`Renshi does not let an app reach Renshi's own port ${port}.`)
      }
      await expect(appFetch({ url: `${app.origin}/to-renshi` })).rejects.toThrow(/Renshi's own port/)
      await expect(appFetchDataUrl({ url: `${own.origin}/x.png` })).rejects.toThrow(/Renshi's own port/)
      expect(own.seen).toHaveLength(0)
      expect((await appFetch({ url: `${app.origin}/` })).status).toBe(200)
    } finally {
      setOwnPorts(() => [])
    }
  })

  it("for a preview's server.ts, reaches neither this computer nor its network, by address or name, and says what it refused", async () => {
    const local = await serve((_req, res) => res.end('local'))
    const port = Number(new URL(local.origin).port)
    const told: string[] = []
    const preview: FetchScope = { refuseLocal: (where) => told.push(where) }
    for (const url of [`http://127.0.0.1:${port}/`, `http://localhost:${port}/`, `http://[::ffff:127.0.0.1]:${port}/`, `http://192.168.1.10:${port}/`]) {
      await expect(appFetch({ url }, preview)).rejects.toThrow(/Renshi does not let this app connect to this computer or its local network/)
    }
    expect(local.seen).toHaveLength(0)
    expect(told).toEqual([`127.0.0.1:${port}`, `localhost:${port}`, `[::ffff:7f00:1]:${port}`, `192.168.1.10:${port}`])
    // Anyone else's (an installed app, an allowed preview) as before.
    expect((await appFetch({ url: `http://127.0.0.1:${port}/` })).status).toBe(200)
  })

  it("connects to the address it checked: a name that answers elsewhere first, then here, never reaches Renshi's port", async () => {
    const own = await serve((_req, res) => res.end('[]'))
    const port = Number(new URL(own.origin).port)
    setOwnPorts(() => [port])
    dns.rebind = 'localhost'
    try {
      const said = await appFetch({ url: `http://localhost:${port}/json/list` }).then((res) => `reached ${res.status}`, (err: Error) => err.message)
      expect(said).toBe(`Renshi does not let an app reach Renshi's own port ${port}.`)
      expect(own.seen).toHaveLength(0)
    } finally {
      dns.rebind = undefined
      setOwnPorts(() => [])
    }
  })
})
