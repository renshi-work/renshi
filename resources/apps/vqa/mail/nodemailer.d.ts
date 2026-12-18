/** Nodemailer ships no types: the little of it Mail uses (Renshi provides it in server.ts's host, as Drizzle). */
declare module 'nodemailer' {
  interface SentInfo {
    messageId: string
    accepted: string[]
    rejected: string[]
    /** `streamTransport` with `buffer`: the message as bytes. */
    message?: Buffer
  }
  interface Transport {
    sendMail(mail: Record<string, unknown>): Promise<SentInfo>
    close(): void
  }
  export function createTransport(options: Record<string, unknown>): Transport
}
