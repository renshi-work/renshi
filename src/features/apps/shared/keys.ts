import { appServer, connectorOf, INCLUDED_PUBLISHER, isOwnServer, isPackageServer, isRemoteServer, type AppHolder, type AppKeyChecks, type AppKeyDef, type AppManifest, type AppServerDef } from './apps'
import { mailServerLabel, mailServerOf, sameMailServer, type MailProtocol, type MailServer } from './mail'

/** The keys an app asks for: its secret, and for some services plain fields beside it (a site, an email). */

export const isSecretKey = (def: AppKeyDef) => def.secret !== false && def.format !== 'site'

/** A key the app lets stay empty (`AppKeyDef.optional`): the forms, the checks and `keysComplete` do without it. */
export const isOptionalKey = (def: AppKeyDef) => !!def.optional

/**
 * An optional plain key: with no value `{{NAME}}` fills as '', and typed blank it is cleared. An optional secret never
 * fills empty: a request or a server that names it waits for it, and a blank field keeps it.
 */
export const fillsEmpty = (def: AppKeyDef) => isOptionalKey(def) && !isSecretKey(def)

/** Whether a holder has every key the app needs (`names`: those it has); optional ones may be missing. */
export const keysComplete = (defs: AppKeyDef[], names: string[] = []) => defs.every((def) => isOptionalKey(def) || names.includes(def.name))

/** The keys a text's placeholders name: `{{NAME}}`, `{{basic:USER:PASSWORD}}`. */
export const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{\{(?:basic:(\w+):(\w+)|(\w+))\}\}/g)].flatMap((m) => [m[1], m[2], m[3]].filter((name) => name !== undefined))

/** The keys one of an app's servers cannot do without: those its address, headers or variables name (an optional secret too). One written in the app says itself which it lacks. */
export function serverKeys(server: AppServerDef, defs: AppKeyDef[] = []): AppKeyDef[] {
  const texts = isRemoteServer(server) ? [server.url, ...Object.values(server.headers ?? {})] : isPackageServer(server) ? Object.values(server.env ?? {}) : []
  const named = new Set(texts.flatMap(placeholders))
  return defs.filter((def) => named.has(def.name) && !fillsEmpty(def))
}

/**
 * Whether a holder gives the agents one of its app's servers, as far as its state says: on, every key it names entered,
 * and listed without an error. Not listed yet, or failing in any way (missing, refused, unreachable, its own message), it
 * is not.
 */
export function serverGiven(manifest: Pick<AppManifest, 'keys' | 'mcp'> | undefined, found: Pick<AppHolder, 'keys' | 'connectors'> | undefined, name: string): boolean {
  const def = appServer(manifest, name)
  const state = connectorOf(found, name)
  if (!def || !state?.tools || state.off || state.error) return false
  return serverKeys(def, manifest?.keys).every((key) => found?.keys?.includes(key.name))
}

/**
 * The vendor's server an own server stands in for (`AppOwnServerDef.insteadOf`) when that one is given (`serverGiven`):
 * the chats then leave the own one out. Undefined while the own one is in use (before the vendor's first listing, and
 * whenever it fails), or for any other server.
 */
export function standingAside(manifest: Pick<AppManifest, 'keys' | 'mcp'> | undefined, found: Pick<AppHolder, 'keys' | 'connectors'> | undefined, name: string): string | undefined {
  const def = appServer(manifest, name)
  return def && isOwnServer(def) && def.insteadOf && serverGiven(manifest, found, def.insteadOf) ? def.insteadOf : undefined
}

/** The key that stands for all of them when they are checked together: what is refused, or connected. */
export const mainKey = (defs: AppKeyDef[]): AppKeyDef | undefined => defs.find(isSecretKey) ?? defs[0]

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/

/** The site any link to it is on: "acme.atlassian.net/browse/X-1" → "https://acme.atlassian.net"; undefined when it is not a web address. */
export function siteOf(text: string): string | undefined {
  const link = text.trim()
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(link) ? link : `http://${link}`)
    // "name@site" is an email typed in the wrong field, or a link made to look like another site's.
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username) return undefined
    // Keys only travel unencrypted on this computer.
    if (LOCAL.test(url.hostname)) return url.origin
    return url.hostname.includes('.') ? new URL(`https://${url.host}`).origin : undefined
  } catch {
    return undefined
  }
}

/** A site as people write it: "acme.atlassian.net". */
export function siteLabel(site: string): string {
  const short = site.replace(/^https?:\/\//, '')
  return siteOf(short) === site ? short : site
}

/** A key as it is saved; undefined when what was typed cannot be one. */
export const keyValue = (def: AppKeyDef, typed: string): string | undefined => (def.format === 'site' ? siteOf(typed) : typed.trim() || undefined)

/** Whether what was typed moves the app to another site than the saved one. */
export const changesSite = (defs: AppKeyDef[], saved: Record<string, string | undefined>, typed: Record<string, string>) =>
  defs.some((def) => def.format === 'site' && saved[def.name] !== undefined && !!typed[def.name]?.trim() && keyValue(def, typed[def.name]) !== saved[def.name])

/**
 * An app's keys once `typed` is entered over those it has. A secret was given for one site: when the site changes, the
 * saved one is dropped, never sent to the new site. An optional plain key typed blank (present in `typed` as '') is cleared;
 * any other left out or blank keeps its saved value.
 */
export function enteredKeys(defs: AppKeyDef[], saved: Record<string, string | undefined>, typed: Record<string, string>): Record<string, string> {
  const moved = changesSite(defs, saved, typed)
  const out: Record<string, string> = {}
  for (const def of defs) {
    const given = !!typed[def.name]?.trim()
    const cleared = !given && fillsEmpty(def) && typed[def.name] !== undefined
    const value = given ? keyValue(def, typed[def.name]) : cleared || (moved && isSecretKey(def)) ? undefined : saved[def.name]
    if (given && !value) throw new Error(`${def.label ?? def.name}: not a web address.`)
    if (value) out[def.name] = value
  }
  return out
}

/** The keys checks refused: those they name, else the ones they are kept under. */
export const refusedKeys = (checks: AppKeyChecks = {}): string[] =>
  Object.entries(checks).flatMap(([name, check]) => (check?.ok === false ? [check.key ?? name] : []))

/** The check's own words for what it refused (`AppKeyCheck.line`), by the key it names. */
export const refusedLines = (checks: AppKeyChecks = {}): Record<string, string> =>
  Object.fromEntries(Object.entries(checks).flatMap(([name, check]) => (check?.ok === false && check.line ? [[check.key ?? name, check.line]] : [])))

// ---- where a secret key may go: its hosts ------------------------------------------------------------------------

/**
 * One entry of a key's `hosts` (`AppKeyDef.hosts`), parsed:
 * - `origin`: `https://api.linear.app` (a port if it says one);
 * - `subdomains`: `https://*.linear.app`, any host under it, not the domain itself;
 * - `local`: `http://localhost`, `http://127.0.0.1`, `http://[::1]` (https too), with no port = any port;
 * - `site`: `{{JIRA_SITE}}`, the value of a site key of the same app (`format: "site"`);
 * - `mail`: `imaps://{{IMAP_SERVER}}` (a plain key's value, "host:port") or `smtps://smtp.example.com:465`, a mail
 *   server main signs in to (`mailConnection`), never a web address.
 */
export type HostPattern =
  | { kind: 'origin'; origin: string }
  | { kind: 'subdomains'; suffix: string; port: string }
  | { kind: 'local'; protocol: string; hostname: string; port?: string }
  | { kind: 'site'; key: string }
  | { kind: 'mail'; protocol: MailProtocol; key: string }
  | { kind: 'mail'; protocol: MailProtocol; server: MailServer }

const MAIL_PATTERN = /^(imaps|smtps):\/\/(.*)$/i

const SITE_PATTERN = /^\{\{([A-Za-z_]\w*)\}\}$/

/** A `hosts` entry as a pattern, or why it is not one. */
export function parseHostPattern(text: string): HostPattern | { problem: string } {
  const site = SITE_PATTERN.exec(text)
  if (site) return { kind: 'site', key: site[1] }
  const mail = MAIL_PATTERN.exec(text)
  if (mail) {
    const protocol: MailProtocol = mail[1].toLowerCase() === 'imaps' ? 'imap' : 'smtp'
    const key = SITE_PATTERN.exec(mail[2])
    if (key) return { kind: 'mail', protocol, key: key[1] }
    const server = mailServerOf(mail[2], protocol)
    return server ? { kind: 'mail', protocol, server } : { problem: `"${text}": a mail server is ${mail[1]}://host:port or ${mail[1]}://{{KEY}}.` }
  }
  const wild = /^https:\/\/\*\.([^/:]+)(:\d+)?$/i.exec(text)
  if (wild) {
    const labels = wild[1].toLowerCase().split('.')
    if (labels.length < 2 || labels.some((l) => !/^[a-z\d-]+$/.test(l))) return { problem: `"${text}": a * needs at least two labels after it (https://*.example.com).` }
    return { kind: 'subdomains', suffix: `.${labels.join('.')}`, port: wild[2]?.slice(1) ?? '' }
  }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { problem: `"${text}" is not an origin such as https://api.example.com.` }
  }
  if (url.username || url.password || url.search || url.hash || !/^[a-z]+:\/\/[^/]+\/?$/i.test(text) || text.includes('*'))
    return { problem: `"${text}": only an origin (https://api.example.com), without a path.` }
  if (LOCAL.test(url.hostname) && (url.protocol === 'http:' || url.protocol === 'https:'))
    return { kind: 'local', protocol: url.protocol, hostname: url.hostname, ...(url.port && { port: url.port }) }
  if (url.protocol !== 'https:') return { problem: `"${text}": keys only go over https (http only to this computer: http://localhost).` }
  return { kind: 'origin', origin: url.origin }
}

const patternOf = (text: string): HostPattern | undefined => {
  const parsed = parseHostPattern(text)
  return 'problem' in parsed ? undefined : parsed
}

const PROGRAM = 'program:'

/**
 * Where a `local` key goes beside its hosts: the program of an npm package, on this computer. Renshi's to add, from the
 * servers that name the key: an app cannot write it in `hosts`.
 */
export const programPattern = (npmPackage: string) => `${PROGRAM}${npmPackage}`

const keyPrograms = (def: AppKeyDef, manifest: Pick<AppManifest, 'mcp'>): string[] =>
  def.local ? [...new Set(Object.values(manifest.mcp ?? {}).flatMap((server) => (isPackageServer(server) && serverKeys(server, [def]).length ? [programPattern(server.package)] : [])))] : []

/**
 * Where a secret key may go, as patterns: its own `hosts`, or by default its `link`'s host (without `www.`) and that
 * host's subdomains, the origins of the app's remote servers and every site key's value; then the programs it is given to
 * (`programPattern`). Empty for a key that is not secret.
 */
export function keyHostPatterns(def: AppKeyDef, manifest: Pick<AppManifest, 'keys' | 'mcp'>): string[] {
  if (!isSecretKey(def)) return []
  const programs = keyPrograms(def, manifest)
  if (def.hosts) return [...def.hosts.filter((h) => patternOf(h)), ...programs]
  const out: string[] = []
  const add = (pattern: string) => {
    if (patternOf(pattern) && !out.includes(pattern)) out.push(pattern)
  }
  try {
    const link = new URL(def.link ?? '')
    const host = link.host.replace(/^www\./i, '').toLowerCase()
    if (LOCAL.test(link.hostname)) add(link.origin)
    else if (link.protocol === 'https:') {
      add(`https://${host}`)
      add(`https://*.${host}`)
    }
  } catch {
    // no link, or not an address
  }
  // With several servers, only those that use this key: one vendor's is not another's.
  const remote = Object.values(manifest.mcp ?? {}).filter(isRemoteServer)
  for (const server of remote) {
    if (remote.length > 1 && !serverKeys(server, [def]).length) continue
    try {
      add(new URL(server.url).origin)
    } catch {
      // on a site key, whose value is among them below
    }
  }
  for (const site of manifest.keys ?? []) if (site.format === 'site') add(`{{${site.name}}}`)
  return [...out, ...programs]
}

/** Whether a request to `url` matches one of the patterns; `site(name)` gives a site key's value (an origin). */
export function hostAllowed(patterns: string[], url: URL, site: (name: string) => string | undefined): boolean {
  // Secrets only travel encrypted, except on this computer.
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL.test(url.hostname))) return false
  const host = url.hostname.toLowerCase()
  return patterns.some((text) => {
    const p = patternOf(text)
    if (!p) return false
    switch (p.kind) {
      case 'origin':
        return url.origin === p.origin
      case 'subdomains':
        return url.protocol === 'https:' && host.endsWith(p.suffix) && host.length > p.suffix.length && url.port === p.port
      case 'local':
        return url.protocol === p.protocol && host === p.hostname && (p.port === undefined || url.port === p.port)
      case 'site': {
        const value = site(p.key)
        return !!value && siteOf(value) === url.origin
      }
      case 'mail':
        // A mail server is never a web address.
        return false
    }
  })
}

/**
 * Whether a secret may go to a mail server (`mailConnection`): one of the patterns names this protocol and this server,
 * itself or as a plain key's value (`value(name)`, "host:port"). Encryption is main's to hold (`server/mail.ts`).
 */
export function mailHostAllowed(patterns: string[], protocol: MailProtocol, server: MailServer, value: (name: string) => string | undefined): boolean {
  return patterns.some((text) => {
    const p = patternOf(text)
    if (p?.kind !== 'mail' || p.protocol !== protocol) return false
    if ('server' in p) return sameMailServer(p.server, server)
    const named = value(p.key)
    const found = named === undefined ? undefined : mailServerOf(named, protocol)
    return !!found && sameMailServer(found, server)
  })
}

const INCOMING = 'the incoming server you enter'
const OUTGOING = 'the outgoing server you enter'

/**
 * The patterns as the user reads them: "api.linear.app, mcp.linear.app", "linear.app and its subdomains",
 * "acme.atlassian.net" for a site key (its value, else "the site you enter"), "the program pg-mcp on this computer".
 */
export function keyHostLabels(patterns: string[], site: (name: string) => string | undefined = () => undefined): string[] {
  const labels = patterns.flatMap((text): string[] => {
    if (text.startsWith(PROGRAM)) return [`the program ${text.slice(PROGRAM.length)} on this computer`]
    const p = patternOf(text)
    if (!p) return []
    switch (p.kind) {
      case 'origin':
        return [new URL(p.origin).host]
      case 'subdomains':
        return [`*${p.suffix}${p.port ? `:${p.port}` : ''}`]
      case 'local':
        return [`${p.hostname}${p.port ? `:${p.port}` : ''}`]
      case 'site': {
        const value = site(p.key)
        return [value ? siteLabel(value) : 'the site you enter']
      }
      case 'mail': {
        if ('server' in p) return [mailServerLabel(p.server, p.protocol)]
        const value = site(p.key)
        const server = value === undefined ? undefined : mailServerOf(value.replace(/^[a-z][a-z\d+.-]*:\/\//i, ''), p.protocol)
        return [server ? mailServerLabel(server, p.protocol) : p.protocol === 'imap' ? INCOMING : OUTGOING]
      }
    }
  })
  // Two mail servers not entered yet read as one.
  const both = labels.includes(INCOMING) && labels.includes(OUTGOING)
  const out = labels.filter((label) => !(label.startsWith('*.') && labels.includes(label.slice(2)))).flatMap((label) => (!both ? [label] : label === INCOMING ? ['the servers you enter'] : label === OUTGOING ? [] : [label]))
  return [...new Set(out.map((label) => (labels.includes(`*.${label}`) ? `${label} and its subdomains` : label)))]
}

/** "api.linear.app, mcp.linear.app" or "nowhere yet": where a secret key goes, in a sentence. */
export const keyHostsText = (patterns: string[], site?: (name: string) => string | undefined) => {
  const labels = keyHostLabels(patterns, site)
  return labels.length ? labels.join(', ') : 'no address (its "hosts" in package.json is empty)'
}

/** Where each secret key of a manifest may go, by name. */
export const manifestKeyHosts = (manifest: Pick<AppManifest, 'keys' | 'mcp'>): Record<string, string[]> =>
  Object.fromEntries((manifest.keys ?? []).filter(isSecretKey).map((def) => [def.name, keyHostPatterns(def, manifest)]))

/**
 * Where a holder's secret key may go. An included app's (`renshi/*`) come from its shipped manifest: Renshi is its author, and
 * an upgrade that adds a host must not need Change key. Anyone else's were frozen when the user entered the key, so a
 * manifest changed since (an agent editing a preview) cannot widen them. Undefined when nothing was frozen yet (a
 * holder from before: main derives them once from its manifest).
 */
export function frozenKeyHosts(found: AppHolder | undefined, manifest: Pick<AppManifest, 'keys' | 'mcp'> | undefined, name: string): string[] | undefined {
  if (found?.installation?.app.startsWith(`${INCLUDED_PUBLISHER}/`)) return manifest ? (manifestKeyHosts(manifest)[name] ?? []) : []
  if (found?.keyHosts) return found.keyHosts[name] ?? []
  return undefined
}
