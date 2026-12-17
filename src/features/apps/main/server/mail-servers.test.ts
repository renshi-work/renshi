import { describe, expect, it } from 'vitest'
import { findMailServers, mailDomain, type MailDns } from './mail-servers'

/** DNS as a test says it: SRV and MX records, addresses, and the ports that answer. */
function lookups(records: { srv?: Record<string, [string, number][]>; mx?: Record<string, string[]>; hosts?: Record<string, string>; open?: string[] } = {}): MailDns {
  return {
    srv: async (name) => {
      const found = records.srv?.[name]
      if (!found) throw Object.assign(new Error('none'), { code: 'ENODATA' })
      return found.map(([target, port], i) => ({ name: target, port, priority: i, weight: 0 }))
    },
    mx: async (domain) => (records.mx?.[domain] ?? []).map((exchange, i) => ({ exchange, priority: (i + 1) * 10 })),
    addresses: async (host) => (records.hosts?.[host] ? [records.hosts[host]] : []),
    answers: async (address, port) => (records.open ?? []).includes(`${address}:${port}`)
  }
}

describe('findMailServers', () => {
  it('knows the big providers, and names Microsoft with no server', async () => {
    expect(await findMailServers('sam@gmail.com', lookups())).toEqual({ provider: 'google', imap: 'imap.gmail.com:993', smtp: 'smtp.gmail.com:465', source: 'provider' })
    expect(await findMailServers('sam@hotmail.co.uk', lookups())).toEqual({ provider: 'microsoft', source: 'provider' })
    expect((await findMailServers('Sam@ICloud.com', lookups())).imap).toBe('imap.mail.me.com:993')
  })

  it("reads the domain's SRV records, preferring TLS at once", async () => {
    const dns = lookups({ srv: { '_imaps._tcp.harbour.example': [['mail.harbour.example.', 993]], '_submission._tcp.harbour.example': [['mail.harbour.example', 587]] } })
    expect(await findMailServers('sam@harbour.example', dns)).toEqual({ imap: 'mail.harbour.example:993', smtp: 'mail.harbour.example:587', source: 'dns' })
  })

  it('finds Google Workspace and Microsoft 365 by their MX', async () => {
    expect((await findMailServers('sam@meridian.example', lookups({ mx: { 'meridian.example': ['aspmx.l.google.com.'] } }))).provider).toBe('google')
    expect(await findMailServers('sam@contoso.example', lookups({ mx: { 'contoso.example': ['contoso-example.mail.protection.outlook.com'] } }))).toEqual({
      provider: 'microsoft',
      source: 'dns'
    })
  })

  it('guesses imap. and smtp. of the domain, on the port that answers, never an address of the local network', async () => {
    const dns = lookups({
      hosts: { 'imap.harbour.example': '203.0.113.5', 'smtp.harbour.example': '203.0.113.6', 'mail.inside.example': '192.168.1.4' },
      open: ['203.0.113.5:993', '203.0.113.6:587']
    })
    expect(await findMailServers('sam@harbour.example', dns)).toEqual({ imap: 'imap.harbour.example:993', smtp: 'smtp.harbour.example:587', source: 'guess' })
    expect(await findMailServers('sam@inside.example', dns)).toEqual({ source: 'none' })
  })

  it('finds nothing for what is not an address', async () => {
    expect(await findMailServers('sam', lookups())).toEqual({ source: 'none' })
    expect(mailDomain(' Sam@Harbour.Example. ')).toBe('harbour.example')
    expect(mailDomain('sam@localhost')).toBeUndefined()
  })
})
