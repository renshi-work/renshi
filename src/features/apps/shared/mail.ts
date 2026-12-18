/**
 * Mail servers as keys name them: a plain key holds "imap.example.com:993" (the port may be left out), and a secret's
 * `hosts` say `imaps://{{IMAP_SERVER}}` or `smtps://smtp.example.com:465` (`shared/keys.ts`). The `s` says the sign-in
 * is always encrypted: TLS at once on 993 and 465, STARTTLS first on any other port (main's `server/mail.ts`).
 */

export type MailProtocol = 'imap' | 'smtp'

/** The port when a server names none: the one that starts TLS at once. */
export const MAIL_TLS_PORT: Record<MailProtocol, number> = { imap: 993, smtp: 465 }

export interface MailServer {
  /** Lower case; an IPv6 address without its brackets. */
  host: string
  port: number
}

const HOST = /^(?:\[([\da-f:.]+)\]|([a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)*))(?::(\d{1,5}))?$/i

/** "imap.example.com:993" → its host and port (the protocol's TLS port when it says none); undefined when it is not one. */
export function mailServerOf(text: string, protocol: MailProtocol): MailServer | undefined {
  const found = HOST.exec(text.trim())
  if (!found) return undefined
  const port = found[3] === undefined ? MAIL_TLS_PORT[protocol] : Number(found[3])
  if (!(port > 0 && port < 65536)) return undefined
  return { host: (found[1] ?? found[2]).toLowerCase(), port }
}

/** A server as people write it: "imap.example.com", the port only when it is not the usual one. */
export function mailServerLabel(server: MailServer, protocol: MailProtocol): string {
  const host = server.host.includes(':') ? `[${server.host}]` : server.host
  return server.port === MAIL_TLS_PORT[protocol] ? host : `${host}:${server.port}`
}

/** The two servers are the same one. */
export const sameMailServer = (a: MailServer, b: MailServer) => a.host === b.host && a.port === b.port
