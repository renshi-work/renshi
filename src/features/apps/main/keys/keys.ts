import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  type AppAccountResult,
  type AppHolder,
  type AppKeyCheck,
  type AppKeyChecks,
  type AppKeyDef,
  type AppKeysResult,
  type AppSource,
  type KeysDescription,
  accountHolderId,
  accountKeyDefs,
  enteredKeys,
  isAccountId,
  isFirstAccount,
  newAccountId,
  parseHolderId,
  type AppManifest,
  isOptionalKey,
  isSecretKey,
  keyHostPatterns,
  keyValue,
  mainKey,
  manifestKeyHosts,
  refusedKeys,
  refusedLines
} from '../../shared'
import { buildServer, readManifest } from '../build/compile'
import { refreshConnector } from '../connector/connector'
import { closeAppDb } from '../data/data'
import { userData } from '../electron'
import { applySettingsAction, getSettings } from '../host'
import type { FetchScope } from '../server/fetch'
import { withFreshServer } from '../server/server'
import { appDir, downloadDir } from '../sharing/folders'
import { appFolder, holder, holderAccounts, holderManifest, installation, isAccountHolder, keyStore, savedKey, saveHolder } from './holders'

/** An app's keys: kept (keychain or settings), checked by the app's own server.ts, changed. */

/**
 * An app's keys once `typed` is entered over those a holder has. A plain field only takes a value that was plain when it
 * was entered: an app's new version cannot bring a secret to the screen by calling it plain.
 */
export const keysOver = (defs: AppKeyDef[], found: AppHolder | undefined, typed: Record<string, string>) =>
  enteredKeys(defs, Object.fromEntries(defs.map((def) => [def.name, isSecretKey(def) ? savedKey(found, def.name) : found?.keyValues?.[def.name]])), typed)

/**
 * Puts an app's keys where they are kept: the secret ones in the keychain, the others in the settings (returned), with
 * where each secret one may go (`hostsOf`) frozen beside them. `before`: what the holder has besides.
 */
export function keepKeys(
  holderId: string,
  defs: AppKeyDef[],
  values: Record<string, string>,
  before?: AppHolder,
  hostsOf: (name: string) => string[] = () => []
): Pick<AppHolder, 'keys' | 'keyValues' | 'keyHosts'> {
  const names = new Set(defs.map((def) => def.name))
  const keyValues = Object.fromEntries(Object.entries(before?.keyValues ?? {}).filter(([name]) => !names.has(name)))
  const keyHosts = { ...before?.keyHosts }
  for (const def of defs) {
    const value = values[def.name]
    if (value && !isSecretKey(def)) keyValues[def.name] = value
    keyStore.set(`${holderId}:${def.name}`, value && isSecretKey(def) ? value : null)
    if (value && isSecretKey(def)) keyHosts[def.name] = hostsOf(def.name)
    else delete keyHosts[def.name]
  }
  const keys = [...(before?.keys ?? []).filter((name) => !names.has(name)), ...[...names].filter((name) => values[name])]
  return { keys, keyValues: Object.keys(keyValues).length ? keyValues : undefined, keyHosts }
}

/** What checks said, over what they said before: one that could not run leaves nothing on the key it was for. */
export const withChecks = (before: AppHolder['keyChecks'], checks: AppKeyChecks): Record<string, AppKeyCheck> =>
  Object.fromEntries(Object.entries({ ...before, ...checks }).flatMap(([name, check]) => (check ? [[name, check]] : [])))

/**
 * Saves the keys typed for a holder, over those it has, with what the app's check said about them. Where the secret
 * ones may go is frozen from the holder's own manifest, or from the `shown` definitions the user typed them under (the
 * composer's card), never from a manifest a caller chose.
 */
export function saveAppKeys(holderId: string, defs: AppKeyDef[], typed: Record<string, string>, checks: AppKeyChecks, shown?: AppKeyDef[]) {
  const found = holder(holderId)
  if (!found) throw new Error('This app is not installed any more.')
  const manifest = holderManifest(holderId)
  const hostDefs = shown ?? manifest?.keys ?? []
  // Keys from before hosts were frozen keep the ones their manifest gives now.
  const before = found.keyHosts || !found.keys?.length || !manifest ? found : { ...found, keyHosts: manifestKeyHosts(manifest) }
  const hostsOf = (name: string) => hostDefs.find((def) => def.name === name)?.hosts ?? []
  saveHolder(holderId, { ...keepKeys(holderId, defs, keysOver(defs, found, typed), before, hostsOf), keyChecks: withChecks(found.keyChecks, checks) })
  // Its servers sign in with them from now on (an account after the first has none of its own).
  if (!isAccountHolder(holderId)) void refreshConnector(holderId)
}

/**
 * The install dialog's check, before there is an installation: `previewId`'s keys go with what is typed. `staged`: a
 * shared app's download (`downloadApp`), checked where it waits.
 */
export const checkAppKeys = (appId: string, typed: Record<string, string>, previewId?: string, staged?: string) =>
  checkKeysIn(staged ? downloadDir(appId, staged) : appDir(appId), typed, previewId)

/**
 * Changes a holder's keys, unless the app's check refuses them. `of`: the app whose keys and check, installed or being
 * built. `shown`: the definitions the user saw (the composer's card), which then decide how the keys are kept.
 */
export async function changeAppKeys(of: string | AppSource, holderId: string, typed: Record<string, string>, shown?: AppKeyDef[]): Promise<AppKeysResult> {
  const dir = typeof of === 'string' ? appDir(of) : appFolder(of)
  const checks = await checkKeysIn(dir, typed, holderId, typeof of === 'string' ? undefined : of)
  const refused = refusedKeys(checks)
  if (refused.length) return { ok: false, refused, lines: refusedLines(checks) }
  saveAppKeys(holderId, shown ?? holderDefs(readManifest(dir), holderId), typed, checks, shown)
  return { ok: true }
}

/** The keys a holder keeps: an account after the first only those of the manifest's `accounts`. */
const holderDefs = (manifest: AppManifest, holderId?: string): AppKeyDef[] => (holderId && isAccountHolder(holderId) ? accountKeyDefs(manifest) : (manifest.keys ?? []))

/**
 * SDK 1.6: one more account of an installation whose manifest has `accounts` (Mail's Add mailbox), once the app's own
 * check accepts the keys typed, as Change key does. Checked with what is typed alone: never another account's keys. A
 * label (`accounts.label`'s value) already there is refused. The first one ever goes in the installation's flat keys
 * (account `1`); any other gets an id of its own and a holder `<id>~<account>`.
 */
export async function addAccount(installationId: string, typed: Record<string, string>): Promise<AppAccountResult> {
  const found = installation(installationId)
  const owner = holder(installationId)
  if (!found || !owner) throw new Error('This app is not installed any more.')
  const dir = appDir(found.app)
  const manifest = readManifest(dir)
  const set = manifest.accounts
  if (!set) throw new Error(`${found.name} holds one set of keys: its manifest has no "accounts".`)
  const defs = accountKeyDefs(manifest)
  const own = Object.fromEntries(Object.entries(typed).filter(([name]) => defs.some((def) => def.name === name)))
  const values = enteredKeys(defs, {}, own)
  const missing = defs.filter((def) => !isOptionalKey(def) && !values[def.name]).map((def) => def.name)
  if (missing.length) return { ok: false, refused: missing }
  const label = values[set.label]?.trim().toLowerCase()
  const accounts = holderAccounts(owner)
  if (label && accounts.some((a) => a.keyValues?.[set.label]?.trim().toLowerCase() === label)) {
    return { ok: false, refused: [set.label], lines: { [set.label]: `This ${set.noun ?? 'account'} is already in ${found.name}.` } }
  }
  const checks = await checkKeysIn(dir, own, undefined, { kind: 'installation', installationId })
  const refused = refusedKeys(checks)
  if (refused.length) return { ok: false, refused, lines: refusedLines(checks) }
  // The first account ever is the installation's own keys, as every installation had them before.
  if (!accounts.length) {
    saveAppKeys(installationId, defs, own, checks)
    return { ok: true, account: parseHolderId(installationId).account }
  }
  const now = installation(installationId)
  if (!now) throw new Error('This app is not installed any more.')
  let account = newAccountId()
  while (now.accounts?.some((a) => a.id === account)) account = newAccountId()
  applySettingsAction({ type: 'app.save', installation: { ...now, accounts: [...(now.accounts ?? []), { id: account, createdAt: Date.now() }] } })
  saveAppKeys(accountHolderId(installationId, account), defs, own, checks)
  return { ok: true, account }
}

/**
 * SDK 1.6: an account leaves an installation: its secrets leave the keychain, its plain keys and checks the settings.
 * The first one (`1`) is the installation's own keys of the set, cleared; another one goes from `accounts`. The app's
 * server.ts then hears `onAccountRemoved` (`handlers.ts`).
 */
export function removeAccount(installationId: string, account: string) {
  const found = installation(installationId)
  const owner = holder(installationId)
  if (!found || !owner) throw new Error('This app is not installed any more.')
  if (!isAccountId(account)) throw new Error(`Not an account: "${account}".`)
  if (isFirstAccount(account)) {
    const manifest = holderManifest(installationId)
    if (!manifest?.accounts) throw new Error(`${found.name} holds one set of keys: change them instead.`)
    const defs = accountKeyDefs(manifest)
    const names = new Set(defs.map((def) => def.name))
    const kept = keepKeys(installationId, defs, {}, owner)
    const keyChecks = Object.fromEntries(Object.entries(owner.keyChecks ?? {}).filter(([name]) => !names.has(name)))
    saveHolder(installationId, { ...kept, keyChecks })
    return
  }
  if (!found.accounts?.some((a) => a.id === account)) throw new Error('This account is not there any more.')
  const prefix = `${accountHolderId(installationId, account)}:`
  keyStore.prune((id) => !id.startsWith(prefix))
  applySettingsAction({ type: 'app.save', installation: { ...found, accounts: found.accounts.filter((a) => a.id !== account) } })
}

/**
 * The app's own check (its server.ts) on the keys typed, with those a holder keeps: `checkKeys()` tries them all together,
 * in the requests it makes, and what it says is kept under the secret one; `checkKey(name, value)` tries each one typed.
 * Null for a key whose check could not run (none in the app, offline). `of`: whose code it is, when a holder's (a
 * preview's runs as confined as its own child: `withFreshServer`).
 */
export async function checkKeysIn(dir: string, typed: Record<string, string>, holderId?: string, of?: AppSource): Promise<AppKeyChecks> {
  const defs = holderDefs(readManifest(dir), holderId)
  const values = keysOver(defs, holderId ? holder(holderId) : undefined, typed)
  const names = defs.filter((def) => isSecretKey(def) && typed[def.name]?.trim()).map((def) => def.name)
  return runKeyChecks(dir, defs, values, names, of)
}

/**
 * A data folder of its own for a server.ts run before there is an installation (a key's check, Install's last look):
 * two at once never share a database, and nothing of it stays.
 */
export async function withScratchData<T>(run: (data: string) => Promise<T>): Promise<T> {
  const root = join(userData(), 'app-data', '.checks')
  mkdirSync(root, { recursive: true })
  const data = mkdtempSync(join(root, 'check-'))
  try {
    return await run(data)
  } finally {
    closeAppDb(data)
    rmSync(data, { recursive: true, force: true })
  }
}

const runKeyChecks = (dir: string, defs: AppKeyDef[], values: Record<string, string>, names: string[], of?: AppSource) =>
  withScratchData((data) => keyChecksIn(data, dir, defs, values, names, of))

async function keyChecksIn(data: string, dir: string, defs: AppKeyDef[], values: Record<string, string>, names: string[], of?: AppSource): Promise<AppKeyChecks> {
  const none: AppKeyChecks = Object.fromEntries(names.map((name) => [name, null]))
  try {
    // Only server.ts: the pages and their CSS have nothing to do with a key.
    const server = await buildServer(dir)
    if (!server) return none
    const manifest = readManifest(dir)
    const plain = new Set(defs.filter((def) => !isSecretKey(def)).map((def) => def.name))
    const scope: FetchScope = {
      ...manifestRules(defs),
      key: (name) => values[name],
      secret: (name) => !plain.has(name),
      hosts: (name) => {
        const def = defs.find((d) => d.name === name)
        return def ? keyHostPatterns(def, manifest) : []
      }
    }
    return await withFreshServer(data, server, scope, async (exports) => {
      const main = mainKey(defs)
      if (typeof exports.checkKeys === 'function' && main) {
        // With one missing, its requests would fail for another reason than a refusal.
        const check = defs.every((def) => values[def.name] || isOptionalKey(def)) ? await keyCheck(exports.checkKeys) : null
        if (check?.key && !defs.some((def) => def.name === check.key)) delete check.key
        return { [main.name]: check }
      }
      if (typeof exports.checkKey !== 'function') return none
      const checks: AppKeyChecks = {}
      // Its value stays here: the check sends the placeholder through @renshi/server's fetch, which fills it toward its hosts.
      for (const name of names) checks[name] = await keyCheck(exports.checkKey, name, `{{${name}}}`)
      return checks
    }, of)
  } catch {
    // It does not build or load: no check ran.
    return none
  }
}

async function keyCheck(run: unknown, ...args: string[]): Promise<AppKeyCheck | null> {
  try {
    const result = (await (run as (...args: string[]) => unknown)(...args)) as Partial<AppKeyCheck> | null
    if (!result || typeof result !== 'object') return null
    return {
      ok: result.ok === true,
      ...(result.ok !== true && typeof result.key === 'string' && { key: result.key }),
      ...(result.ok !== true && typeof result.line === 'string' && result.line.trim() && { line: result.line.trim().slice(0, 200) }),
      ...(result.ok === true && typeof result.account === 'string' && result.account && { account: result.account }),
      ...(result.ok === true && typeof result.user === 'string' && result.user && { user: result.user })
    }
  } catch {
    return null
  }
}

/** Which keys may stay empty and which fill a body, as the manifest says (`FetchScope.optional` / `inBody`). */
const manifestRules = (defs: AppKeyDef[]): Pick<FetchScope, 'optional' | 'inBody'> => ({
  optional: (name) => defs.some((def) => def.name === name && isOptionalKey(def)),
  inBody: (name) => defs.some((def) => def.name === name && !!def.inBody)
})

/**
 * The app's own word on its key fields (server.ts's `describeKeys(values)`), from the plain values typed so far: run on
 * a throwaway child with scratch data as a check is, with no secret (a `{{SECRET}}` fails) and its fetch kept to the typed
 * sites' origins. Null when the app has none (the form stops asking); the site keys alone before an address is typed
 * (the rest depends on it); an app without site keys is asked once a plain value is typed; `{}` (all fields, as they
 * are) when it failed, offline or too slow, or before anything is typed.
 */
export async function describeAppKeys(dir: string, typed: Record<string, string>, of?: AppSource): Promise<KeysDescription | null> {
  // Not on this computer (a shared app before Install): nothing of it runs.
  if (!existsSync(dir)) return null
  const defs = readManifest(dir).keys ?? []
  const values: Record<string, string> = {}
  for (const def of defs) {
    const value = !isSecretKey(def) && typed[def.name]?.trim() ? keyValue(def, typed[def.name]) : undefined
    if (value) values[def.name] = value
  }
  const origins = defs.flatMap((def) => (def.format === 'site' && values[def.name] ? [values[def.name]] : []))
  let server: Awaited<ReturnType<typeof buildServer>>
  try {
    server = await buildServer(dir)
  } catch {
    return {}
  }
  if (!server) return null
  const built = server
  try {
    const scope: FetchScope = {
      ...manifestRules(defs),
      key: (name) => values[name],
      secret: (name) => !defs.some((def) => def.name === name && !isSecretKey(def)),
      hosts: () => [],
      origins
    }
    return await withScratchData((data) => withFreshServer(data, built, scope, async (exports) => {
      if (typeof exports.describeKeys !== 'function') return null
      // With site keys, nothing before an address. Without any (an email and a password), it is asked once a plain
      // value is typed, its fetch reaching nowhere.
      const sites = defs.filter((def) => def.format === 'site').map((def) => def.name)
      if (sites.length && !origins.length) return { show: sites }
      if (!sites.length && !Object.keys(values).length) return {}
      const answer = await Promise.race([
        (exports.describeKeys as (values: Record<string, string>) => unknown)({ ...values }),
        new Promise((done) => setTimeout(() => done(undefined), DESCRIBE_TIMEOUT).unref())
      ])
      return keysDescription(answer, defs)
    }, of))
  } catch {
    return {}
  }
}

const DESCRIBE_TIMEOUT = 15_000

/** What `describeKeys` answered, kept to the manifest's keys and to text (a value only for a plain key). */
export function keysDescription(answer: unknown, defs: AppKeyDef[]): KeysDescription {
  if (!answer || typeof answer !== 'object') return {}
  const raw = answer as Record<string, unknown>
  const names = new Set(defs.map((def) => def.name))
  const plain = new Set(defs.filter((def) => !isSecretKey(def)).map((def) => def.name))
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined)
  const record = <T>(v: unknown, keep: Set<string>, take: (x: unknown) => T | undefined): Record<string, T> | undefined => {
    if (!v || typeof v !== 'object') return undefined
    const out = Object.entries(v as Record<string, unknown>).flatMap(([name, x]) => {
      const kept = keep.has(name) ? take(x) : undefined
      return kept === undefined ? [] : [[name, kept] as const]
    })
    return out.length ? Object.fromEntries(out) : undefined
  }
  const show = Array.isArray(raw.show) ? defs.map((def) => def.name).filter((name) => (raw.show as unknown[]).includes(name)) : undefined
  const fill = record(raw.fill, plain, (v) => (typeof v === 'string' ? v.slice(0, 500) : undefined))
  const choices = record(raw.choices, plain, (v) => (Array.isArray(v) ? [...new Set(v.filter((c): c is string => typeof c === 'string' && !!c))].slice(0, 200) : undefined))
  const hints = record(raw.hints, names, text)
  const line = text(raw.line)
  const steps = Array.isArray(raw.steps) ? raw.steps.flatMap((step) => text(step) ?? []).slice(0, 6) : []
  const labels = record(raw.labels, names, (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : undefined))
  const links = record(raw.links, names, (v) => {
    const link = v as { label?: unknown; url?: unknown } | null
    if (!link || typeof link !== 'object' || typeof link.label !== 'string' || !link.label.trim() || typeof link.url !== 'string') return undefined
    try {
      const url = new URL(link.url)
      return url.protocol === 'https:' ? { label: link.label.trim().slice(0, 30), url: url.href } : undefined
    } catch {
      return undefined
    }
  })
  const problem = raw.problem as { key?: unknown; line?: unknown } | undefined
  const problemLine = problem && typeof problem === 'object' && typeof problem.key === 'string' && names.has(problem.key) ? text(problem.line) : undefined
  return {
    ...(show && { show }),
    ...(fill && { fill }),
    ...(choices && { choices }),
    ...(hints && { hints }),
    ...(steps.length && { steps }),
    ...(labels && { labels }),
    ...(links && { links }),
    ...(line && { line }),
    ...(problemLine && { problem: { key: problem!.key as string, line: problemLine } })
  }
}

/** An installation's keys checked again, so a key the service stopped accepting shows: each of its accounts' (SDK 1.6). */
export async function checkInstallationKeys(id: string) {
  const found = installation(id)
  const owner = holder(id)
  if (!found || !owner) return
  const dir = appDir(found.app)
  const manifest = readManifest(dir)
  for (const account of holderAccounts(owner)) {
    const holderId = accountHolderId(id, account.id)
    await checkHolderKeys(id, holderId, dir, holderDefs(manifest, holderId))
  }
}

async function checkHolderKeys(installationId: string, holderId: string, dir: string, defs: AppKeyDef[]) {
  const values = keysOver(defs, holder(holderId), {})
  const names = defs.filter(isSecretKey).map((def) => def.name).filter((name) => values[name])
  const checks = await runKeyChecks(dir, defs, values, names, { kind: 'installation', installationId })
  const current = holder(holderId)
  if (!current) return
  const news = backgroundNews(current.keyChecks, checks, defs)
  const keyChecks = withChecks(current.keyChecks, news)
  if (JSON.stringify(keyChecks) !== JSON.stringify(current.keyChecks ?? {})) saveHolder(holderId, { keyChecks })
}

/**
 * What a background re-check says anew. One that could not run says nothing new, nor a refusal blaming a plain key (a
 * server, an address) after a check that passed: those keys have not changed since, so it is the network or the server
 * away (Renshi started offline), not the user's keys. A refusal of a secret, or naming no key, is said.
 */
function backgroundNews(current: AppKeyChecks | undefined, checks: Record<string, AppKeyCheck | null | undefined>, defs: AppKeyDef[]): AppKeyChecks {
  const away = (name: string, check: AppKeyCheck) => {
    const blamed = check.key && defs.find((def) => def.name === check.key)
    return !check.ok && !!blamed && !isSecretKey(blamed) && current?.[name]?.ok === true
  }
  return Object.fromEntries(Object.entries(checks).filter((entry): entry is [string, AppKeyCheck] => !!entry[1] && !away(entry[0], entry[1])))
}

/** At launch. */
export async function checkInstalledKeys() {
  for (const found of getSettings().apps) await checkInstallationKeys(found.id)
}

/** Saved key values, so none leaves this computer inside an app's files. */
export const savedKeyValues = () => keyStore.ids().flatMap((id) => keyStore.get(id) ?? [])

