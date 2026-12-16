import { sdkRangeAccepts } from '@renshi/app-sdk'
import { z } from 'zod'
import { type AppConnectorDef, type AppKeyDef, type AppManifest, type AppPlace, type AppSettingDef, type AppViewDef, INCLUDED_PUBLISHER } from '../../shared'
import { isSecretKey, keyHostPatterns, parseHostPattern } from '../../shared/keys'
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
    inBody: z.boolean().optional()
  })
  .refine((k) => !(k.format === 'site' && k.secret === true), { message: 'a site key is never secret', path: ['secret'] })
  .refine((k) => !k.optional || k.secret === false || k.format === 'site', { message: 'only a plain key (secret: false) may be optional', path: ['optional'] })

const SITE_URL = /^\{\{([A-Za-z_]\w*)\}\}(\/[^{}]*)?$/

/** A connector's url: https (http only to this computer), or `{{SITE}}/path` where SITE is a site key of this app. */
const connectorSchema = (sites: Set<string>) =>
  z.object({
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

/** A setting Renshi draws: a choice needs its choices, the others take none. */
const settingSchema = z
  .object({
    id: z.string().regex(/^[a-z][A-Za-z0-9_-]*$/, 'letters, digits, - and _, starting with a lower-case letter'),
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
      .refine((p) => !/^([\\/]|[a-z]:)/i.test(p) && !p.split(/[\\/]/).includes('..'), "a path inside the app's folder"),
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

  // After the keys: a connector's url may start with one of the site keys.
  const mcp = take('mcp', connectorSchema(new Set((keys ?? []).filter((k) => k.format === 'site').map((k) => k.name))), json.mcp) as AppConnectorDef | undefined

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
    ...(mcp && { mcp })
  }
  return { manifest, problems }
}

/** The manifest, or an error naming every problem. */
export function strictManifest({ manifest, problems }: CheckedManifest): AppManifest {
  if (problems.length) throw new Error(`The app's manifest (package.json "renshi") needs fixing:\n${problems.map((p) => `- ${p}`).join('\n')}`)
  return manifest
}
