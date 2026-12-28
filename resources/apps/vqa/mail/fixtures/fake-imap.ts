import PostalMime from 'postal-mime'

/**
 * A mail server in memory and an ImapFlow that speaks to it, for Mail's server tests: just what Mail asks of IMAP
 * (folders, UIDs, flags, search, move with UIDPLUS, copy, append, delete). The real thing: `mail-app.test.ts` (Dovecot).
 */

interface Stored {
  uid: number
  flags: Set<string>
  raw: Buffer
  parsed: Awaited<ReturnType<typeof PostalMime.parse>>
  internalDate: Date
}

interface Folder {
  path: string
  specialUse?: string
  /** Where imapflow took `specialUse` from: the server's flags (`extension`, the default) or the name (`name`). */
  specialUseSource?: string
  validity: number
  uidNext: number
  messages: Stored[]
}

/** The servers of the test's mailboxes, by account id (`mailConnection`'s stream names its account). */
export const registry = new Map<string, FakeMailServer>()

export class FakeMailServer {
  folders = new Map<string, Folder>()
  /** The password is refused at the next sign-in. */
  refuse = false
  /** Every search asked, with the folder it was asked in. */
  searches: { path: string; criteria: Record<string, unknown> }[] = []
  /** Called before each search (a test throws there, or changes things meanwhile). */
  beforeSearch?: (path: string) => void
  /** Says it is Gmail (X-GM-EXT-1). */
  gmail = false
  constructor(readonly address: string) {
    for (const [path, specialUse] of [['INBOX'], ['Sent', '\\Sent'], ['Drafts', '\\Drafts'], ['Archive', '\\Archive'], ['Junk', '\\Junk'], ['Trash', '\\Trash']] as const) {
      this.create(path, specialUse)
    }
  }

  create(path: string, specialUse?: string, specialUseSource?: string) {
    if (!this.folders.has(path)) this.folders.set(path, { path, specialUse, specialUseSource, validity: 1, uidNext: 1, messages: [] })
  }

  folder(path: string): Folder {
    const f = this.folders.get(path)
    if (!f) throw new Error(`Mailbox doesn't exist: ${path}`)
    return f
  }

  async append(path: string, raw: string | Buffer, flags: string[] = []): Promise<number> {
    const f = this.folder(path)
    const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw)
    const parsed = await PostalMime.parse(bytes)
    const uid = f.uidNext++
    f.messages.push({ uid, flags: new Set(flags), raw: bytes, parsed, internalDate: new Date(parsed.date ?? Date.now()) })
    return uid
  }

  /** Moves a message as another mail client would: out of `from`, into `to` under a new UID. */
  moveAway(from: string, subject: string, to: string): number {
    const source = this.folder(from)
    const m = source.messages.find((x) => x.parsed.subject === subject)
    if (!m) throw new Error(`No ${subject} in ${from}`)
    source.messages = source.messages.filter((x) => x !== m)
    const target = this.folder(to)
    const uid = target.uidNext++
    target.messages.push({ ...m, uid })
    return uid
  }

  /** Subjects in a folder, by UID. */
  subjects(path: string): string[] {
    return this.folder(path).messages.map((m) => m.parsed.subject ?? '')
  }
}

/** A message as people send it. */
export function rfc822(o: { from: string; to: string; subject: string; id: string; refs?: string; date: string; body: string; cc?: string }): string {
  return [
    `From: ${o.from}`,
    `To: ${o.to}`,
    ...(o.cc ? [`Cc: ${o.cc}`] : []),
    `Subject: ${o.subject}`,
    `Message-ID: <${o.id}>`,
    ...(o.refs ? [`In-Reply-To: <${o.refs.split(' ').pop()}>`, `References: ${o.refs.split(' ').map((r) => `<${r}>`).join(' ')}`] : []),
    `Date: ${o.date}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    o.body
  ].join('\r\n')
}

type Criteria = Record<string, unknown>

function inRange(range: string, values: number[]): Set<number> {
  const max = Math.max(0, ...values)
  const out = new Set<number>()
  for (const part of range.split(',')) {
    const [a, b] = part.split(':')
    const lo = a === '*' ? max : Number(a)
    const hi = b === undefined ? lo : b === '*' ? max : Number(b)
    const [from, to] = lo <= hi ? [lo, hi] : [hi, lo]
    for (const v of values) if (v >= from && v <= to) out.add(v)
    // "n:*" with n past the last: the last, as IMAP says.
    if (b === '*' && from > max && max) out.add(max)
  }
  return out
}

const addresses = (list: { name?: string; address?: string }[] | undefined) => (list ?? []).map((a) => ({ name: a.name, address: a.address }))

export class FakeImapFlow {
  usable = true
  capabilities = new Map<string, boolean>([['UIDPLUS', true]])
  mailbox: unknown
  private server!: FakeMailServer
  private selected?: Folder

  constructor(private readonly options: { transport: { connect: (o: unknown, done: () => void) => { account: string } } }) {}

  async connect() {
    const stream = this.options.transport.connect({}, () => undefined)
    const server = registry.get(stream.account)
    if (!server) throw new Error('No server')
    this.server = server
    if (server.gmail) this.capabilities.set('X-GM-EXT-1', true)
  }

  on() {
    return this
  }

  close() {
    this.usable = false
  }

  async logout() {
    this.usable = false
  }

  async list() {
    return [...this.server.folders.values()].map((f) => ({
      path: f.path,
      name: f.path,
      parent: [],
      flags: new Set<string>(),
      specialUse: f.specialUse,
      specialUseSource: f.specialUse ? (f.specialUseSource ?? 'extension') : undefined,
      status: { unseen: f.messages.filter((m) => !m.flags.has('\\Seen')).length, messages: f.messages.length }
    }))
  }

  async getMailboxLock(path: string) {
    const f = this.server.folder(path)
    this.selected = f
    this.mailbox = { path, exists: f.messages.length, uidValidity: BigInt(f.validity), uidNext: f.uidNext, noModseq: true }
    return { release: () => undefined }
  }

  private pick(range: string, byUid?: boolean): Stored[] {
    const list = this.selected!.messages
    if (byUid) {
      const uids = inRange(range, list.map((m) => m.uid))
      return list.filter((m) => uids.has(m.uid))
    }
    const seqs = inRange(
      range,
      list.map((_, i) => i + 1)
    )
    return list.filter((_, i) => seqs.has(i + 1))
  }

  async *fetch(range: string, query: Record<string, unknown>, options: { uid?: boolean } = {}) {
    for (const m of this.pick(range, options.uid)) yield this.shape(m, query)
  }

  async fetchOne(range: string, query: Record<string, unknown>, options: { uid?: boolean } = {}) {
    const m = this.pick(range, options.uid)[0]
    return m ? this.shape(m, query) : false
  }

  private shape(m: Stored, query: Record<string, unknown>) {
    const p = m.parsed
    const text = p.text ?? p.html ?? ''
    const parts = new Map<string, Buffer>()
    for (const part of (query.bodyParts as { key: string; maxLength?: number }[] | undefined) ?? []) parts.set(part.key, Buffer.from(text).subarray(0, part.maxLength))
    return {
      uid: m.uid,
      flags: new Set(m.flags),
      size: m.raw.length,
      internalDate: m.internalDate,
      source: m.raw,
      envelope: {
        subject: p.subject,
        from: addresses(p.from ? [p.from] : []),
        to: addresses(p.to),
        cc: addresses(p.cc),
        bcc: addresses(p.bcc),
        replyTo: addresses(p.replyTo),
        messageId: p.messageId,
        inReplyTo: p.inReplyTo,
        date: p.date ? new Date(p.date) : undefined
      },
      headers: Buffer.from(p.references ? `References: ${p.references}` : ''),
      bodyStructure: { type: p.text ? 'text/plain' : 'text/html', part: '1', encoding: '8bit', parameters: { charset: 'utf-8' } },
      bodyParts: parts
    }
  }

  private matches(m: Stored, c: Criteria): boolean {
    if (c.uid !== undefined && !inRange(String(c.uid), [m.uid]).has(m.uid)) return false
    if (c.seen === false && m.flags.has('\\Seen')) return false
    if (c.seen === true && !m.flags.has('\\Seen')) return false
    if (c.flagged === true && !m.flags.has('\\Flagged')) return false
    if (typeof c.text === 'string') {
      const hay = `${m.parsed.subject ?? ''}\n${m.parsed.text ?? ''}\n${m.parsed.from?.address ?? ''}`.toLowerCase()
      if (!c.text.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false
    }
    if (Array.isArray(c.or) && !c.or.some((sub: Criteria) => this.matches(m, sub))) return false
    const header = c.header as Record<string, string> | undefined
    if (header?.['message-id'] && !(m.parsed.messageId ?? '').includes(header['message-id'])) return false
    return true
  }

  async search(c: Criteria, _options?: { uid?: boolean }) {
    this.server.searches.push({ path: this.selected!.path, criteria: c })
    this.server.beforeSearch?.(this.selected!.path)
    return this.selected!.messages.filter((m) => this.matches(m, c)).map((m) => m.uid)
  }

  /** A part's bytes: the whole message stands for any part. Nothing for a UID not there, as imapflow. */
  async download(range: string, _part: string, options: { uid?: boolean } = {}) {
    const m = this.pick(range, options.uid)[0]
    if (!m) return {}
    return {
      content: (async function* () {
        yield m.raw
      })()
    }
  }

  async messageFlagsAdd(range: string, flags: string[], options: { uid?: boolean } = {}) {
    for (const m of this.pick(range, options.uid)) for (const f of flags) m.flags.add(f)
    return true
  }

  async messageFlagsRemove(range: string, flags: string[], options: { uid?: boolean } = {}) {
    for (const m of this.pick(range, options.uid)) for (const f of flags) m.flags.delete(f)
    return true
  }

  private transfer(range: string, to: string, options: { uid?: boolean }, keep: boolean) {
    const from = this.selected!
    const target = this.server.folder(to)
    const uidMap = new Map<number, number>()
    for (const m of this.pick(range, options.uid)) {
      const uid = target.uidNext++
      target.messages.push({ ...m, uid, flags: new Set(m.flags) })
      uidMap.set(m.uid, uid)
      if (!keep) from.messages = from.messages.filter((x) => x !== m)
    }
    return { path: from.path, destination: to, uidMap }
  }

  async messageMove(range: string, to: string, options: { uid?: boolean } = {}) {
    return this.transfer(range, to, options, false)
  }

  async messageCopy(range: string, to: string, options: { uid?: boolean } = {}) {
    return this.transfer(range, to, options, true)
  }

  async messageDelete(range: string, options: { uid?: boolean } = {}) {
    const gone = new Set(this.pick(range, options.uid))
    this.selected!.messages = this.selected!.messages.filter((m) => !gone.has(m))
    return true
  }

  async append(path: string, raw: Buffer | string, flags: string[] = []) {
    return { destination: path, uid: await this.server.append(path, raw, flags) }
  }

  async mailboxCreate(path: string) {
    this.server.create(path)
    return { path, created: true }
  }
}
