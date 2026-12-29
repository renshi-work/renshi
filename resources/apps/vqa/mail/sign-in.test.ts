import { describe, expect, it, vi } from 'vitest'

// Gmail is a provider the servers' lookup knows; example.com finds nothing.
vi.mock('@renshi/server', () => ({
  mailServers: async (address: string) =>
    address.endsWith('@gmail.com') ? { provider: 'google', imap: 'imap.gmail.com:993', smtp: 'smtp.gmail.com:465', source: 'provider' } : { source: 'none' },
  mailConnection: async () => {
    if (smtp.fails) throw smtp.fails
    if (smtp.refuses) throw Object.assign(new Error('smtp.gmail.com refused the sign-in: 535 5.7.8 Username and Password not accepted'), { code: 'MAIL_PASSWORD' })
    return { end: () => undefined }
  }
}))
vi.mock('./imap', () => ({
  SMTP: 'smtp',
  openImap: async () => {
    if (smtp.imapFails) throw smtp.imapFails
    return { client: { logout: async () => undefined }, user: 'sam@gmail.com' }
  }
}))
const smtp = vi.hoisted(() => ({ refuses: false, fails: undefined as Error | undefined, imapFails: undefined as Error | undefined }))
const mailError = (code: string, message: string) => Object.assign(new Error(message), { code })

const { checkKeys, describeKeys } = await import('./sign-in')

describe('describeKeys', () => {
  it('asks Gmail for an app password', async () => {
    expect(await describeKeys({ MAIL_ADDRESS: 'sam@gmail.com' })).toMatchObject({ show: ['MAIL_ADDRESS', 'MAIL_PASSWORD'], labels: { MAIL_PASSWORD: 'App password' } })
  })

  it('still does when the saved servers are the ones found (Sign in again)', async () => {
    const answer = await describeKeys({ MAIL_ADDRESS: 'sam@gmail.com', IMAP_SERVER: 'imap.gmail.com:993', SMTP_SERVER: 'smtp.gmail.com:465' })
    expect(answer).toMatchObject({
      labels: { MAIL_PASSWORD: 'App password' },
      links: { MAIL_PASSWORD: { label: 'Get one' } },
      hints: { MAIL_ADDRESS: 'Gmail' }
    })
    expect(answer).toHaveProperty('steps')
    expect(answer).toHaveProperty('line')
  })

  it('shows the servers when one typed is not the one found', async () => {
    const answer = await describeKeys({ MAIL_ADDRESS: 'sam@gmail.com', IMAP_SERVER: 'mail.harbour.example:993', SMTP_SERVER: 'smtp.gmail.com:465' })
    expect(answer).toMatchObject({ show: ['MAIL_ADDRESS', 'IMAP_SERVER', 'SMTP_SERVER', 'MAIL_PASSWORD'] })
    expect(answer).not.toHaveProperty('labels')
  })

  it('says no server answers only until servers are typed', async () => {
    expect(await describeKeys({ MAIL_ADDRESS: 'sam@example.com' })).toMatchObject({ line: 'No mail server answers for example.com.' })
    const typed = await describeKeys({ MAIL_ADDRESS: 'sam@example.com', IMAP_SERVER: 'mail.example.com:993', SMTP_SERVER: 'mail.example.com:465' })
    expect(typed).toMatchObject({ show: ['MAIL_ADDRESS', 'IMAP_SERVER', 'SMTP_SERVER', 'MAIL_PASSWORD'] })
    expect(typed).not.toHaveProperty('line')
  })
})

describe('checkKeys', () => {
  it('blames the password when the outgoing server refuses it (535), not the server', async () => {
    smtp.refuses = true
    expect(await checkKeys()).toEqual({ ok: false, key: 'MAIL_PASSWORD', line: 'Reading works. This server refused the same password for sending.' })
    smtp.refuses = false
    expect(await checkKeys()).toEqual({ ok: true, user: 'sam@gmail.com' })
  })

  it('marks a server that cannot be reached as away (the network), and nothing else', async () => {
    smtp.imapFails = mailError('MAIL_UNREACHABLE', 'No server named imap.gmail.com.')
    expect(await checkKeys()).toEqual({ ok: false, key: 'IMAP_SERVER', line: 'No server named imap.gmail.com.', away: true })
    smtp.imapFails = mailError('MAIL_SERVER', 'imap.gmail.com offers no sign-in with a password.')
    expect(await checkKeys()).toEqual({ ok: false, key: 'IMAP_SERVER', line: 'imap.gmail.com offers no sign-in with a password.' })
    smtp.imapFails = mailError('MAIL_CERTIFICATE', 'imap.gmail.com showed a certificate that does not check (CERT_HAS_EXPIRED).')
    expect(await checkKeys()).not.toHaveProperty('away')
    smtp.imapFails = undefined
    smtp.fails = mailError('MAIL_UNREACHABLE', 'smtp.gmail.com:465 cannot be reached.')
    expect(await checkKeys()).toEqual({ ok: false, key: 'SMTP_SERVER', line: 'smtp.gmail.com:465 cannot be reached.', away: true })
    smtp.fails = undefined
  })
})
