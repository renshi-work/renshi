import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AcpAgent, AcpContext, ApiKeyConnection } from './acp-agents'

/** The CLI's two routes to DeepSeek's models: an account sign-in (billed on its balance), or an API key. */
export type DeepseekRoute = 'deepseek-account' | 'deepseek-official'

/**
 * What DeepSeek's CLI holds on this computer, best first; `savedKey`: its credentials file holds a key of its own (saved
 * in DeepSeek's interface), which wins over any DEEPSEEK_API_KEY it is launched with; `unreadable`: that file could not
 * be read.
 */
export interface DeepseekCredential {
  source?: 'account' | 'saved-key' | 'env'
  route?: DeepseekRoute
  savedKey?: true
  unreadable?: true
}

/** `$DSH_HOME`, DeepSeek's CLI state (profiles, sessions, credentials): left alone, like COPILOT_HOME. */
export function deepseekHome(env: Record<string, string | undefined>): string {
  return env.DSH_HOME?.trim() || join(homedir(), '.dsh')
}

/** The account sign-in's record (`deepseek-account-platform/device` is a device id, not a sign-in). */
const ACCOUNT_RECORD = /^\s*['"]?deepseek-account-platform\/default['"]?\s*:/m
/** A key saved in DeepSeek's interface, at the top level (older files) or under `refs:`. */
const SAVED_KEY = /^\s*['"]?DEEPSEEK_API_KEY['"]?\s*:\s*\S/m
const DOTENV_KEY = /^\s*(?:export\s+)?DEEPSEEK_API_KEY\s*=\s*\S/m

/**
 * Which credential DeepSeek's CLI will use, from its credentials file's text (`$DSH_HOME/.credentials.yaml`), its
 * home `.env` and the environment: an account sign-in, else a saved key, else DEEPSEEK_API_KEY in the environment.
 * Only names are matched: no value is read, logged or kept.
 */
export function deepseekCredential(
  file: string | undefined,
  env: Record<string, string | undefined>,
  homeDotenv?: string
): DeepseekCredential {
  const savedKey = file && SAVED_KEY.test(file) ? { savedKey: true as const } : {}
  if (file && ACCOUNT_RECORD.test(file)) return { source: 'account', route: 'deepseek-account', ...savedKey }
  if (savedKey.savedKey) return { source: 'saved-key', route: 'deepseek-official', savedKey: true }
  if (env.DEEPSEEK_API_KEY?.trim() || (homeDotenv && DOTENV_KEY.test(homeDotenv))) return { source: 'env', route: 'deepseek-official' }
  return {}
}

const readText = (path: string): string | undefined => {
  try {
    return readFileSync(path, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw err
  }
}

/** `deepseekCredential` on this computer's files, read again at each call (a sign-in happens in DeepSeek's own interface). */
export function readDeepseekCredential(env: Record<string, string | undefined>): DeepseekCredential {
  const home = deepseekHome(env)
  try {
    return deepseekCredential(readText(join(home, '.credentials.yaml')), env, readText(join(home, '.env')))
  } catch {
    return { ...deepseekCredential(undefined, env), unreadable: true }
  }
}

/** The account table's "Auth" line for each credential. */
export const DEEPSEEK_AUTH: Record<NonNullable<DeepseekCredential['source']>, string> = {
  account: 'DeepSeek account',
  'saved-key': 'API key saved in DeepSeek',
  env: 'DEEPSEEK_API_KEY'
}

/** The official endpoint of the `deepseek-official` route (its Anthropic-compatible API). */
export const DEEPSEEK_BASE_URL = 'https://api.deepseek.com/anthropic'

/**
 * The environment DeepSeek starts with on an API key connection set up in Renshi: its key and endpoint replace the user's
 * own (the shell's, the session's variables), the official endpoint when none is given, so a DEEPSEEK_BASE_URL in
 * `$DSH_HOME/.env` never receives Renshi's key. On the CLI's own sign-in (`key` undefined) `env` is left as it is.
 * A key saved in DeepSeek's interface still wins over this one (checked with dsh 0.2.2): the status says so.
 */
export function deepseekConnectionEnv(env: Record<string, string>, key: ApiKeyConnection | undefined): Record<string, string> {
  if (!key) return env
  const next = { ...env }
  delete next.DEEPSEEK_API_KEY
  if (key.apiKey) next.DEEPSEEK_API_KEY = key.apiKey
  next.DEEPSEEK_BASE_URL = key.baseUrl || DEEPSEEK_BASE_URL
  return next
}

/** The route a launch runs on: the API key route on Renshi's API key, else the best one the CLI holds. */
export function deepseekRoute(ctx: Pick<AcpContext, 'env' | 'apiKey'>): DeepseekRoute {
  if (ctx.apiKey) return 'deepseek-official'
  return readDeepseekCredential(ctx.env).route ?? 'deepseek-official'
}

/** The sentence shown when Renshi's API key is set up but a key saved in DeepSeek wins over it. */
export const DEEPSEEK_SAVED_KEY_WINS =
  'DeepSeek has its own saved key on this computer, and uses it instead of this one. To use this key, remove the other in DeepSeek (Settings → Models).'

/** A server name DeepSeek takes (`[A-Za-z0-9_-]{1,32}`): its tools read `mcp__<name>__<tool>`. */
const serverName = (name: string) => name.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 32) || 'server'

/**
 * The launch patch (`--patch`, applied after the CLI's `acp` profile, never saved): the route and model the process
 * starts on (its image support is decided then), the app's skills folder, and the app's MCP servers with their
 * timeouts (servers given in `session/new` would time out after 60 s, while tests, downloads and approvals wait
 * longer). Written as JSON, which the CLI's YAML reader takes.
 */
export function deepseekPatch(ctx: Pick<AcpContext, 'model' | 'servers' | 'skillsDir'>, route: DeepseekRoute): unknown[] {
  return [
    // No model: dsh starts on its own (a chat on the CLI's default).
    { id: 'acp', config: { provider: route, ...(ctx.model && { model: ctx.model }) } },
    ...(ctx.skillsDir ? [{ id: 'skill-filesystem', config: { customSkillDirs: [ctx.skillsDir] } }] : []),
    ...(ctx.servers.length
      ? [
          {
            insert: ctx.servers.map((s) => ({
              id: `renshi-mcp-${serverName(s.name)}`,
              name: '@deepseek-ai/dsh-mcp-client',
              config: {
                serverName: serverName(s.name),
                transport: 'streamable-http',
                url: s.url,
                ...(s.timeoutMs && { toolCallTimeoutMs: s.timeoutMs })
              }
            }))
          }
        ]
      : [])
  ]
}

/** DeepSeek's errors a user can act on, in Renshi's words (its own say "provider route", "credentials service"…). */
const NO_KEY = /no API key for provider route/i
const KEY_REFUSED = /Authentication Fails|api key[^.]*invalid|\b401\b/i

function deepseekError(message: string, ctx?: AcpContext): string | undefined {
  if (ctx?.apiKey) {
    if (NO_KEY.test(message)) {
      return 'No DeepSeek API key is saved in Renshi. Add one in Settings → Agents, then send the message again.'
    }
    if (KEY_REFUSED.test(message)) {
      return readDeepseekCredential(ctx.env).savedKey
        ? 'DeepSeek refused the key saved in DeepSeek on this computer, which it uses instead of the one in Renshi. Remove that key in DeepSeek (Settings → Agents shows how), then send the message again.'
        : 'DeepSeek refused the API key saved in Renshi. Save a new key in Settings → Agents, then send the message again.'
    }
  }
  if (NO_KEY.test(message)) {
    return 'DeepSeek is not signed in on this computer. Sign in to DeepSeek in Settings → Agents, then send the message again.'
  }
  if (/Sign in to DeepSeek to use the account provider/i.test(message)) {
    return 'Your DeepSeek sign-in is missing or has expired. Sign in again in Settings → Agents, then send the message again.'
  }
  if (/Insufficient Balance|\b402\b/i.test(message)) {
    return 'Your DeepSeek balance is empty. Top it up on platform.deepseek.com, then send the message again.'
  }
  if (KEY_REFUSED.test(message)) {
    return 'DeepSeek refused its API key. Save a new key in DeepSeek (Settings → Agents → Sign in), then send the message again.'
  }
  return undefined
}

/**
 * DeepSeek's CLI (`dsh`, npm `@deepseek-ai/dsh`) in its `acp` profile. Plain JavaScript on the user's Node (0.3.0-rc.2's
 * `engines`: neither 25 nor 26.0), state in `$DSH_HOME`. It sandboxes instead of asking before each action: writes stay
 * in the session's folder and it asks only to leave the sandbox (Full access removes it, which needs a new process).
 */
export const DEEPSEEK: AcpAgent = {
  id: 'deepseek',
  args: ['--profile', 'acp'],
  runtime: 'node',
  minVersion: '0.2.2-rc.5',
  nodeRange: '^24.22.3 || >=26.13.1',
  withConnection: deepseekConnectionEnv,
  env: (ctx) => ({ DSH_PERMISSION_MODE: ctx.permissionMode === 'bypass' ? 'danger-full-access' : 'workspace-write' }),
  prepare(ctx) {
    const route = deepseekRoute(ctx)
    const file = join(ctx.scratch, 'renshi.patch.json')
    // Holds the app's MCP addresses with the chat's token: readable by this user only, removed once dsh has read it.
    writeFileSync(file, JSON.stringify(deepseekPatch(ctx, route), null, 2), { mode: 0o600 })
    return { args: ['--patch', file], mcp: 'launch', route }
  },
  serverName,
  toolNames: {
    bash: 'Shell',
    pwsh: 'Shell',
    read: 'Read',
    read_image: 'Read',
    write: 'Write',
    edit: 'Edit',
    apply_patch: 'Edit',
    glob: 'Glob',
    grep: 'Grep',
    web_fetch: 'WebFetch',
    web_search: 'Web search',
    subagent: 'Task',
    subagent_fork: 'Task'
  },
  // `["deepseek-official","deepseek-flash"]`: the model, when it is on the route this launch uses.
  modelId(value, ctx) {
    try {
      const [provider, model] = JSON.parse(value) as [unknown, unknown]
      return provider === (ctx.route ?? 'deepseek-official') && typeof model === 'string' ? model : undefined
    } catch {
      return undefined
    }
  },
  restartOn: { model: true },
  errorText: deepseekError
}
