import { sdkRangeAccepts } from '@renshi/app-sdk'
import { z } from 'zod'
import { accountsProblem, type AppAccountsDef, type AppKeyDef, type AppManifest, type AppPlace, type AppServerDef, type AppSettingDef, type AppViewDef, DEFAULT_SERVER, INCLUDED_PUBLISHER, isOwnServer, isRemoteServer, SERVER_NAME } from '../../shared'
import { isSecretKey, keyHostPatterns, parseHostPattern, placeholders } from '../../shared/keys'
import { pagePathProblem, pageUrlProblem, type AppPageDef } from '../../shared/pages'

/**
 * An app's manifest (package.json's `renshi` field, merged over the package's own name, version, description, author and license),
 * checked field by field. Reading is lenient: a field or key that breaks a rule is left out and named in `problems`,
 * so a bad manifest never hides an installed app. Building, Install and Update refuse while there are problems
 * (`strictManifest`): with keys and their hosts deciding where secrets go, nothing runs on a manifest that breaks them.
 */

export interface CheckedManifest {
  manifest: AppManifest
  /** "renshi.keys[1].name: …", one per field left out. */
  problems: string[]
}

const KEY_NAME = /^[A-Za-z_]\w*$/
const ICON = /\.(svg|png|jpe?g|webp)$/i
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/

const keySchema = z
  .object({
    name: z
      .string()
      .regex(KEY_NAME, 'letters, digits and _, not starting with a digit')
      .refine((n) => n !== 'basic', '"basic" is taken by {{basic:USER:PASSWORD}}'),
    secret: z.boolean().optional(),
    format: z.literal('site').optional(),
    placeholder: z.string().optional(),
    label: z.string().optional(),
    service: z.string().optional(),
    link: z.string().optional(),
    description: z.string().optional(),
    hosts: z.array(z.string()).optional(),
    optional: z.boolean().optional(),
    inBody: z.boolean().optional(),
    local: z.boolean().optional()
  })
  .refine((k) => !(k.format === 'site' && k.secret === true), { message: 'a site key is never secret', path: ['secret'] })

const about = z.string().trim().max(300, 'at most 300 characters').optional()

const SITE_URL = /^\{\{([A-Za-z_]\w*)\}\}(\/[^{}]*)?$/

/** A remote server's url: https (http only to this computer), or `{{SITE}}/path` where SITE is a site key of this app. */
const remoteSchema = (sites: Set<string>) =>
  z.object({
    about,
    url: z.string().refine((u) => {
      const site = SITE_URL.exec(u)
      if (site) return sites.has(site[1])
      try {
        const url = new URL(u)
        return url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL.test(url.hostname))
      } catch {
        return false
      }
    }, 'https (http only to this computer), or {{SITE_KEY}}/path for a site key of this app'),
    headers: z.record(z.string(), z.string()).optional()
  })

/** Tools written in the app: a module of its folder. */
const ownSchema = z.object({
  about,
  tools: z
    .string()
    .regex(/\.[jt]s$/, 'a .ts or .js file of the app, such as "mcp/releases.ts"')
    .refine((p) => inside(p), "a path inside the app's folder"),
  always: z.boolean().optional(),
  insteadOf: z.string().optional()
})

/** An npm package of the app's own `dependencies`, so its version is the app's. A key goes in its variables only, where Renshi fills it. */
const packageSchema = (keys: AppKeyDef[], dependencies: unknown) =>
  z
    .object({
      about,
      package: z.string().refine((name) => Object.hasOwn(Object(dependencies), name), 'one of the app\'s "dependencies"'),
      bin: z.string().min(1).optional(),
      args: z.array(z.string().refine((arg) => !placeholders(arg).length, 'a key goes in "env", never in an argument: other programs can read those')).optional(),
      env: z.record(z.string().regex(KEY_NAME, 'letters, digits and _, not starting with a digit'), z.string()).optional()
    })
    .superRefine(({ env = {} }, ctx) => {
      for (const [name, value] of Object.entries(env))
        for (const used of placeholders(value)) {
          const key = keys.find((k) => k.name === used)
          if (!key) ctx.addIssue({ code: 'custom', path: ['env', name], message: `{{${used}}} is not a key of this app` })
          else if (isSecretKey(key) && !key.local) ctx.addIssue({ code: 'custom', path: ['env', name], message: `{{${used}}} would be given to a program on this computer: its key must say "local": true` })
        }
    })

const KINDS = ['url', 'tools', 'package'] as const

/** A page that shows one item; its web addresses are checked against its path and the app's keys. */
const pageSchema = (keys: AppKeyDef[]) =>
  z
    .object({
      name: z.string().trim().min(1, 'what the page shows, such as "Issue"'),
      path: z.string(),
      url: z.union([z.string(), z.array(z.string()).min(1)], 'an address, or a list of addresses').optional()
    })
    .superRefine(({ path, url }, ctx) => {
      const wrong = pagePathProblem(path)
      // The addresses are read against the path: nothing to say about them until it is right.
      if (wrong) return ctx.addIssue({ code: 'custom', path: ['path'], message: wrong })
      for (const [i, address] of [url ?? []].flat().entries()) {
        const message = pageUrlProblem(address, path, keys)
        if (message) ctx.addIssue({ code: 'custom', path: Array.isArray(url) ? ['url', i] : ['url'], message })
      }
    })

/** A view the app brings: its first one is made by the install. */
const viewSchema = z.object({
  name: z.string().trim().min(1, 'the view\'s name, such as "Testing"'),
  path: z.string().startsWith('/', 'a path of the app, starting with /'),
  icon: z.string().regex(/^[a-z][a-z0-9-]*$/, 'a lucide icon, such as "flask-conical"').optional()
})

/** The settings Renshi adds to an app (`renshi.writingAgent` for an app with `write`): an app's own never start so. */
export const RENSHI_SETTINGS = 'renshi.'

/** The keys of one account (SDK 1.6); checked against the keys after (`accountsProblem`). */
const accountsSchema = z.object({
  keys: z.array(z.string()).min(1, 'the keys that make one account'),
  label: z.string(),
  noun: z.string().trim().min(1).max(40).optional(),
  plural: z.string().trim().min(1).max(40).optional()
})

/** A setting Renshi draws: a choice needs its choices, the others take none. */
const settingSchema = z
  .object({
    id: z
      .string()
      .refine((id) => !id.startsWith(RENSHI_SETTINGS), `"${RENSHI_SETTINGS}…" is Renshi's own`)
      .regex(/^[a-z][A-Za-z0-9_-]*$/, 'letters, digits, - and _, starting with a lower-case letter'),
    label: z.string().trim().min(1, 'what it sets, such as "Release branch"'),
    description: z.string().optional(),
    type: z.enum(['choice', 'switch', 'text']),
    per: z.literal('project').optional(),
    empty: z.string().optional(),
    choices: z
      .union([z.literal('server'), z.array(z.object({ value: z.string(), label: z.string().optional(), hint: z.string().optional() })).min(1)], 'a list of { value, label }, or "server"')
      .optional()
  })
  .refine((s) => (s.type === 'choice') === (s.choices !== undefined), { message: 'a choice needs its choices, and only a choice has some', path: ['choices'] })

/** A file's path that stays in the app's folder. */
const inside = (path: string) => !/^([\\/]|[a-z]:)/i.test(path) && !path.split(/[\\/]/).includes('..')

const where = (path: PropertyKey[]) => path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${String(p)}`)).join('')

/** The manifest of a package.json (or an older manifest file) parsed as JSON. */
export function checkManifest(json: Record<string, unknown>, field = 'renshi'): CheckedManifest {
  const problems: string[] = []
  const take = <T>(name: string, schema: z.ZodType<T>, value: unknown): T | undefined => {
    if (value === undefined) return undefined
    const parsed = schema.safeParse(value)
    if (parsed.success) return parsed.data
    for (const issue of parsed.error.issues) problems.push(`${field}.${name}${where(issue.path)}: ${issue.message}`)
    return undefined
  }

  const id = take('id', z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'publisher/name'), json.id || undefined)
  const icon = take(
    'icon',
    z
      .string()
      .regex(ICON, 'an .svg, .png, .jpg or .webp file')
      .refine(inside, "a path inside the app's folder"),
    json.icon || undefined
  )
  const sdk = take(
    'sdk',
    z
      .string()
      .trim()
      .refine((r) => sdkRangeAccepts(r) !== undefined, 'a semver range such as ^1'),
    typeof json.sdk === 'string' && !json.sdk.trim() ? undefined : json.sdk
  )
  let keys: AppKeyDef[] | undefined
  if (json.keys !== undefined) {
    if (!Array.isArray(json.keys)) problems.push(`${field}.keys: a list`)
    else {
      const names = new Set<string>()
      keys = json.keys.flatMap((raw, i) => {
        const key = take(`keys[${i}]`, keySchema, raw)
        if (!key) return []
        if (names.has(key.name)) {
          problems.push(`${field}.keys[${i}].name: "${key.name}" is already a key`)
          return []
        }
        names.add(key.name)
        return [key as AppKeyDef]
      })
      // Hosts last: `{{SITE}}` names a site key, wherever it is in the list.
      const sites = new Set(keys.filter((k) => k.format === 'site').map((k) => k.name))
      keys = keys.map((key) => {
        if (!key.hosts) return key
        const i = (json.keys as unknown[]).findIndex((k) => (k as { name?: unknown })?.name === key.name)
        const hosts = key.hosts.filter((h, j) => {
          const pattern = parseHostPattern(h)
          const problem = 'problem' in pattern ? pattern.problem : pattern.kind === 'site' && !sites.has(pattern.key) ? `{{${pattern.key}}} is not a site key of this app` : undefined
          if (problem) problems.push(`${field}.keys[${i}].hosts[${j}]: ${problem}`)
          return !problem
        })
        return { ...key, hosts }
      })
    }
  }

  // After the keys: a server's url may start with one of the site keys.
  const sites = new Set((keys ?? []).filter((k) => k.format === 'site').map((k) => k.name))
  const server = (name: string, raw: unknown): AppServerDef | undefined => {
    const kinds = KINDS.filter((kind) => Object(raw)[kind] !== undefined)
    if (kinds.length !== 1) {
      problems.push(`${field}.${name}: one of "url" (a vendor's server), "tools" (the app's own) or "package" (from npm)`)
      return undefined
    }
    return take<AppServerDef>(name, kinds[0] === 'url' ? remoteSchema(sites) : kinds[0] === 'tools' ? ownSchema : packageSchema(keys ?? [], json.dependencies), raw)
  }
  let mcp: Record<string, AppServerDef> | undefined
  if (json.mcp !== undefined) {
    const raw = take('mcp', z.record(z.string(), z.unknown(), 'the servers by name, or one server'), json.mcp) ?? {}
    // One server written alone, as every app had it: `{ "url": … }`.
    const alone = typeof raw.url === 'string'
    const found = alone ? [[DEFAULT_SERVER, server('mcp', raw)] as const] : Object.entries(raw).map(([name, def]) => {
      if (SERVER_NAME.test(name)) return [name, server(`mcp.${name}`, def)] as const
      problems.push(`${field}.mcp: "${name}" is not a server's name (a-z, 0-9 and _, a letter first, at most 20 characters)`)
      return [name, undefined] as const
    })
    const servers = found.flatMap(([name, def]) => (def ? [[name, def] as const] : []))
    // After every server: an own server stands in for a vendor's of the same manifest.
    const remote = new Set(servers.flatMap(([name, def]) => (isRemoteServer(def) ? [name] : [])))
    const checked = servers.map(([name, def]) => {
      if (!isOwnServer(def) || def.insteadOf === undefined || remote.has(def.insteadOf)) return [name, def] as const
      problems.push(`${field}.mcp.${name}.insteadOf: "${def.insteadOf}" is not a vendor's server of this app (one with "url")`)
      const { insteadOf: _, ...rest } = def
      return [name, rest] as const
    })
    if (checked.length) mcp = Object.fromEntries(checked)
  }

  // After the keys too: a page's web address may name them.
  let pages: AppPageDef[] | undefined
  if (json.pages !== undefined) {
    if (!Array.isArray(json.pages)) problems.push(`${field}.pages: a list`)
    else pages = json.pages.flatMap((raw, i) => take(`pages[${i}]`, pageSchema(keys ?? []), raw) ?? [])
  }

  /** A list read item by item, so one bad item leaves the others; `id` names what must be there once. */
  const list = <T>(name: string, schema: z.ZodType<T>, value: unknown, id: (item: T) => string): T[] | undefined => {
    if (value === undefined) return undefined
    if (!Array.isArray(value)) {
      problems.push(`${field}.${name}: a list`)
      return undefined
    }
    const seen = new Set<string>()
    return value.flatMap((raw, i) => {
      const item = take(`${name}[${i}]`, schema, raw)
      if (!item) return []
      if (seen.has(id(item))) {
        problems.push(`${field}.${name}[${i}]: "${id(item)}" is already there`)
        return []
      }
      seen.add(id(item))
      return [item]
    })
  }
  const flag = (name: string) => take(name, z.boolean('true or false'), json[name]) === true

  const views = list<AppViewDef>('views', viewSchema, json.views, (v) => v.path)
  const places = take('places', z.array(z.enum(['sidebar', 'sessions'])).min(1), json.places) as AppPlace[] | undefined
  // `true` is the app's own page at /settings; a list is what Renshi draws.
  const fields = Array.isArray(json.settings) ? list<AppSettingDef>('settings', settingSchema, json.settings, (s) => s.id) : undefined
  let preinstalled = flag('preinstalled')
  if (preinstalled && !id?.startsWith(`${INCLUDED_PUBLISHER}/`)) {
    problems.push(`${field}.preinstalled: only an app shipped with Renshi may say it`)
    preinstalled = false
  }

  // Every secret key says where it goes, its default resolved: what the key fields show and what main freezes.
  if (keys) keys = keys.map((key) => (isSecretKey(key) ? { ...key, hosts: keyHostPatterns(key, { keys, mcp }) } : key))

  // After the keys and their hosts: the set must hold where its secrets go.
  let accounts = take<AppAccountsDef>('accounts', accountsSchema, json.accounts)
  const accountsWrong = accounts && accountsProblem({ accounts, keys })
  if (accountsWrong) {
    problems.push(`${field}.accounts.${accountsWrong}`)
    accounts = undefined
  }

  const author = json.author
  const license = typeof json.license === 'string' ? json.license.trim() : ''
  const manifest: AppManifest = {
    ...(id && { id }),
    name: String(json.name || 'Untitled app'),
    ...(typeof json.version === 'string' && json.version && { version: json.version }),
    ...(typeof author === 'string' && author && { author }),
    ...(license && { license }),
    ...(json.description ? { description: String(json.description) } : {}),
    ...(icon && { icon }),
    ...(sdk && { sdk }),
    ...(json.settings === true && { settings: true }),
    ...(json.setup === true && { setup: true }),
    ...(fields?.length && { fields }),
    ...(flag('session') && { session: true }),
    ...(flag('repository') && { repository: true }),
    ...(places && { places: [...new Set(places)] }),
    ...(views?.length && { views }),
    ...(flag('single') && { single: true }),
    ...(preinstalled && { preinstalled: true }),
    ...(typeof json.system === 'boolean' && { system: json.system }),
    ...(keys && { keys }),
    ...(pages && { pages }),
    ...(mcp && { mcp }),
    ...(accounts && { accounts }),
    ...(flag('write') && { write: true })
  }
  return { manifest, problems }
}

/** The manifest, or an error naming every problem. */
export function strictManifest({ manifest, problems }: CheckedManifest): AppManifest {
  if (problems.length) throw new Error(`The app's manifest (package.json "renshi") needs fixing:\n${problems.map((p) => `- ${p}`).join('\n')}`)
  return manifest
}
