import { mailConnection, mailServers } from '@renshi/server'
import { SMTP, openImap } from './imap'

/**
 * Renshi's install dialog, shaped by the address typed (`describeKeys`), and the check that signs in to both servers
 * (`checkKeys`): which one refused, and whether the password or the server was at fault.
 */

const GOOGLE_STEPS = [
  'Press Get one: Google’s App passwords page opens in your browser.',
  'Name it Renshi and press Create.',
  'Copy the 16 letters Google shows, and paste them here.'
]
const GOOGLE_LINE = 'No App passwords on that page? Turn on 2-Step Verification first. At work, your administrator may have turned app passwords off.'
const GOOGLE_APP_PASSWORDS = 'https://myaccount.google.com/apppasswords'
export const MICROSOFT_LINE = 'Microsoft mailboxes need Microsoft’s own sign-in. Mail does not have it yet.'
const CONSUMER_GOOGLE = /^(gmail|googlemail)\.com$/i
const CONSUMER_MICROSOFT = /^(outlook|hotmail|live|msn)\.[a-z.]+$/i

const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1).toLowerCase()

export async function describeKeys(values: Record<string, string>) {
  const address = (values.MAIL_ADDRESS ?? '').trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return { show: ['MAIL_ADDRESS', 'MAIL_PASSWORD'] }
  const domain = domainOf(address)
  const found = await mailServers(address)
  // Servers count as typed only when they are not the ones found: a saved mailbox (Sign in again) gives them back as found.
  const differs = (value: string | undefined, server: string | undefined) => !!value?.trim() && value.trim().toLowerCase() !== server?.toLowerCase()
  const typed = differs(values.IMAP_SERVER, found.imap) || differs(values.SMTP_SERVER, found.smtp)
  if (found.provider === 'microsoft') {
    return {
      show: ['MAIL_ADDRESS'],
      hints: { MAIL_ADDRESS: CONSUMER_MICROSOFT.test(domain) ? 'Outlook.com' : 'Microsoft 365' },
      problem: { key: 'MAIL_ADDRESS', line: MICROSOFT_LINE }
    }
  }
  if (!found.imap || !found.smtp || typed) {
    return {
      show: ['MAIL_ADDRESS', 'IMAP_SERVER', 'SMTP_SERVER', 'MAIL_PASSWORD'],
      hints: { IMAP_SERVER: 'IMAP', SMTP_SERVER: 'SMTP' },
      fill: { ...(found.imap && { IMAP_SERVER: found.imap }), ...(found.smtp && { SMTP_SERVER: found.smtp }) },
      ...(!found.imap && !found.smtp && !typed && { line: `No mail server answers for ${domain}.` })
    }
  }
  const fill = { IMAP_SERVER: found.imap, SMTP_SERVER: found.smtp }
  if (found.provider === 'google') {
    return {
      show: ['MAIL_ADDRESS', 'MAIL_PASSWORD'],
      fill,
      hints: { MAIL_ADDRESS: CONSUMER_GOOGLE.test(domain) ? 'Gmail' : 'Google Workspace' },
      labels: { MAIL_PASSWORD: 'App password' },
      links: { MAIL_PASSWORD: { label: 'Get one', url: GOOGLE_APP_PASSWORDS } },
      steps: GOOGLE_STEPS,
      line: GOOGLE_LINE
    }
  }
  return { show: ['MAIL_ADDRESS', 'MAIL_PASSWORD'], fill, ...(found.provider && found.source === 'provider' && { hints: { MAIL_ADDRESS: found.provider } }) }
}

/** "imap.example.com refused the sign-in: …": the server, and its words. */
function refusal(err: unknown): { server?: string; words: string } {
  const message = err instanceof Error ? err.message : String(err)
  const match = /^(\S+) refused the sign-in: ([\s\S]*)$/.exec(message)
  return match ? { server: match[1], words: match[2] } : { words: message }
}

const codeOf = (err: unknown) => (err as { code?: string })?.code

/** Signs in to the incoming server, then the outgoing one. */
export async function checkKeys() {
  let user: string | undefined
  try {
    const { client, user: as } = await openImap()
    user = as
    await client.logout().catch(() => undefined)
  } catch (err) {
    const code = codeOf(err)
    if (code === 'MAIL_NO_KEY') return { ok: false }
    if (code === 'MAIL_PASSWORD') {
      const { server, words } = refusal(err)
      if (/application-specific password|app password|InvalidSecondFactor/i.test(words)) {
        return { ok: false, key: 'MAIL_PASSWORD', line: 'Google wants an app password here, not your account’s password.' }
      }
      return { ok: false, key: 'MAIL_PASSWORD', line: `${server ?? 'The incoming server'} did not accept this email and password.` }
    }
    return { ok: false, key: 'IMAP_SERVER', line: err instanceof Error ? err.message : String(err), ...(code === 'MAIL_UNREACHABLE' && { away: true }) }
  }
  try {
    const smtp = await mailConnection(SMTP)
    smtp.end('QUIT\r\n')
  } catch (err) {
    const code = codeOf(err)
    if (code === 'MAIL_PASSWORD') return { ok: false, key: 'MAIL_PASSWORD', line: 'Reading works. This server refused the same password for sending.' }
    return { ok: false, key: 'SMTP_SERVER', line: err instanceof Error ? err.message : String(err), ...(code === 'MAIL_UNREACHABLE' && { away: true }) }
  }
  return { ok: true, ...(user && { user }) }
}
