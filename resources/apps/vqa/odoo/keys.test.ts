import { describe, expect, it } from 'vitest'
import type { Fetch } from './client'
import { checkKeysWith, describeKeysWith, scopedKeys } from './keys'

/** A fake Odoo: its version, one database, a JSON-2 user and an MCP server answering `mcp` (none: a 404). */
function odoo(versionInfo: unknown[], mcp: { status?: number; key?: boolean } = {}) {
  const asked: { url: string; headers: Record<string, string> }[] = []
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
  const json2: Record<string, unknown> = {
    'res.users/context_get': { uid: 2 },
    'res.users/read': [{ name: 'Ann', partner_id: [3, 'Ann'], company_ids: [1], notification_type: 'email' }],
    'res.company/search_read': [{ id: 1 }],
    'res.users/get_base_url': 'https://acme.odoo.com'
  }
  const fetch: Fetch = async (url, init) => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    asked.push({ url, headers })
    // Renshi fails a request naming a key never entered before it goes.
    if (!mcp.key && Object.values(headers).some((v) => v.includes('{{ODOO_MCP_KEY}}'))) throw new TypeError('No key ODOO_MCP_KEY yet: the user adds it with Add key.')
    const path = url.replace(/^.*?\/\/[^/]+|^\{\{ODOO_SITE\}\}/, '')
    if (path === '/mcp') return new Response('', { status: mcp.status ?? 404 })
    if (path === '/web/webclient/version_info') return json({ jsonrpc: '2.0', id: 1, result: { server_version_info: versionInfo } })
    if (path === '/web/database/list') return json({ jsonrpc: '2.0', id: 1, result: ['acme'] })
    const found = json2[path.replace('/json/2/', '')]
    return found === undefined ? new Response('', { status: 404 }) : json(found)
  }
  return { fetch, asked }
}

const SAAS_19_4 = ['saas~19', 4, 0, 'final', 0, '']

describe('scopedKeys', () => {
  it('from saas~19.4 on, a key opens either the API or the MCP server', () => {
    expect(scopedKeys(SAAS_19_4)).toBe(true)
    expect(scopedKeys([20, 0, 0, 'final', 0, ''])).toBe(true)
    expect(scopedKeys(['saas~19', 3, 0, 'final', 0, ''])).toBe(false)
    expect(scopedKeys([19, 0, 0, 'final', 0, ''])).toBe(false)
    expect(scopedKeys(undefined)).toBe(false)
  })
})

describe('describeKeysWith', () => {
  it('asks for the MCP key beside the API key where Odoo has an MCP server, each with its scope', async () => {
    const { fetch, asked } = odoo(SAAS_19_4, { status: 401 })
    expect(await describeKeysWith(fetch, { ODOO_SITE: 'https://acme.odoo.com' })).toEqual({
      show: ['ODOO_SITE', 'ODOO_API_KEY', 'ODOO_MCP_KEY'],
      line: 'Odoo 19.4',
      hints: { ODOO_API_KEY: 'Scope: RPC', ODOO_MCP_KEY: 'Optional · scope: MCP' }
    })
    // Asked whether it is there with no key at all.
    expect(asked.find((a) => a.url.endsWith('/mcp'))?.headers).not.toHaveProperty('Authorization')
  })

  it('before 19.4, the same key may serve both', async () => {
    const { fetch } = odoo([19, 0, 0, 'final', 0, ''], { status: 401 })
    expect((await describeKeysWith(fetch, { ODOO_SITE: 'https://acme.odoo.com' })).hints).toEqual({ ODOO_MCP_KEY: 'Optional · can be the same key' })
  })

  it('leaves the MCP key out where there is no MCP server', async () => {
    const { fetch } = odoo([18, 0, 0, 'final', 0, ''])
    const described = await describeKeysWith(fetch, { ODOO_SITE: 'https://acme.odoo.com' })
    expect(described.show).toEqual(['ODOO_SITE', 'ODOO_LOGIN', 'ODOO_DATABASE', 'ODOO_API_KEY'])
    expect(described.hints).toBeUndefined()
  })
})

describe('checkKeysWith', () => {
  it('connects without an MCP key', async () => {
    const { fetch } = odoo(SAAS_19_4, { status: 401 })
    expect(await checkKeysWith(fetch)).toEqual({ ok: true, account: 'acme.odoo.com', user: 'Ann' })
  })

  it("refuses an MCP key Odoo's MCP server refuses: an RPC key in its place", async () => {
    const { fetch, asked } = odoo(SAAS_19_4, { status: 401, key: true })
    expect(await checkKeysWith(fetch)).toEqual({ ok: false, key: 'ODOO_MCP_KEY', line: "Odoo's MCP server refused this key: make one with the MCP scope." })
    expect(asked.find((a) => a.url.endsWith('/mcp'))?.headers.Authorization).toBe('Bearer {{ODOO_MCP_KEY}}')
  })

  it('accepts one it takes', async () => {
    const { fetch } = odoo(SAAS_19_4, { status: 200, key: true })
    expect((await checkKeysWith(fetch)).ok).toBe(true)
  })
})
