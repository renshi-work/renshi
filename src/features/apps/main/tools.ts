import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AgentQuestion, PermissionMode } from '../../../shared/core/agents'
import { text, toolRegistrar, type ToolResult } from '../../../main/tools/registrar'
import { APP_MANIFEST, appKey, connectorOf, DEFAULT_SERVER, fillsEmpty, isOptionalKey, isOwnServer, isPackageServer, isSecretKey, keyHostsText, localPrograms, refusedKeys, serverKeys, serverLabel, standingAside, type AppKeyCheck, type AppSource } from '../shared'
import { askToAllow } from './allow'
import { renderLines, withUntrustedRule } from './check-report'
import { appServer, appSql, appToolListing, buildApp, captureApp, checkAppDatabase, settledReport, withPreviewLook } from './apps'
import type { ChatApps } from './connector/chat-apps'
import { toolNameMax } from './connector/agent-connectors'
import { holderServers, refreshConnector } from './connector/connector'
import { appKeys, fetchScope, holder, holderManifest, installationNamed, keyRules, sourceHolder } from './keys/holders'
import { editAppInSession, finishInclude, isShared, noteNews } from './marketplace/marketplace'
import { appFetch } from './server/fetch'
import { forgetRefusals } from './server/server'
import { previewNotificationLines } from './notification-sources'
import { isReadOnlyCall } from './server/read-only'
import { skillLines } from './skills'
import { errorMessage } from '../../../shared/core/errors'

/** The session's agent artifacts as the app tools see them: an app being built is a folder artifact. */
export interface AppArtifacts {
  /** Reads the folder again (the agent just wrote). */
  rescan(): void
  /** The artifact at a path (absolute, or relative to the artifacts folder); throws when there is none. */
  byPath(path: string): { id: string; type: string }
  /** An artifact's folder. */
  folderOf(artifactId: string): string
  /** Shows it in the session's Artifacts tab (an app renders there), at `page`. */
  show(artifactId: string, page?: string): void
}

/** What the tools that build apps need from the chat that calls them. */
export interface AppToolsContext {
  sessionId: string
  permissionMode(): PermissionMode
  artifacts: AppArtifacts
  /** The chat's dealings with the apps: the keys check_app asks for, its tools changing. */
  apps: Pick<ChatApps, 'askAppKeys' | 'toolsChanged'>
  /** Asks the user before the agent changes something in an external service. */
  approve(toolName: string, details: unknown, signal: AbortSignal): Promise<boolean>
  /** The composer's card with the agent's questions. */
  askQuestions(questions: AgentQuestion[], signal: AbortSignal): Promise<string[][] | null>
  signal: AbortSignal
}

/** Building apps: check_app, edit_app, app_sql and call_app_api, on the `qa` server of every chat with a profile. */
export function registerAppTools(server: McpServer, ctx: AppToolsContext) {
  const { artifacts, signal } = ctx
  const tool = toolRegistrar(server)

  tool(
    'check_app',
    `Compile and render an app you are building (a folder artifact with ${APP_MANIFEST} and app.tsx; see the build-app skill), then report: the migration written when schema.ts changed, what is wrong in its skills/, compile errors, runtime errors, every request it made with its status, and a screenshot. Renshi shows it in the session's Artifacts tab to render it, at \`page\` (a route path with its query) when given, and for the screenshot at \`width\` and in \`theme\`. Its server.ts runs confined while you build it; when it tries more (commands, files outside its folders, native code, its packages' install scripts, an npm package of \`mcp\`), check_app asks the user once. Call it after each change until it is clean, for each page you changed.`,
    {
      path: z.string().describe("The app's folder: absolute, or relative to the artifacts folder"),
      page: z.string().optional().describe('The page to render: a route path with its query, e.g. /issues/ENG-12 or /issues?tab=created. Default: where the preview is.'),
      width: z
        .number()
        .int()
        .min(320)
        .max(2400)
        .optional()
        .describe("The page's width in CSS px for this check, e.g. 600 (a narrow pane) or 1600 (full screen). Default: the width the user's pane has, which the report says."),
      theme: z.enum(['light', 'dark']).optional().describe("The theme for this check. Default: the user's."),
      renamed: z
        .record(z.string(), z.string().nullable())
        .optional()
        .describe('Only when the last check asked whether something in schema.ts was renamed: new name to old name ({ "notes.body": "notes.text" }), null when it is new.'),
      whats_new: z
        .string()
        .optional()
        .describe('Only for an app that is shared: everything the people who use it will notice since its last published version, one short plain sentence per line, no technical words ("Failures now link to the Sentry error behind them."). The user publishes with it.'),
      merged: z
        .boolean()
        .optional()
        .describe("Only when the last check listed files that lack the other side's changes: true once you compared each with theirs and ours is right as it is.")
    },
    async ({ path, page, width, theme, renamed, whats_new, merged }) => {
      artifacts.rescan()
      const artifact = artifacts.byPath(path)
      if (artifact.type !== 'folder') throw new Error('An app is a folder artifact (create_artifact with type "folder").')
      const source = { kind: 'artifact' as const, sessionId: ctx.sessionId, artifactId: artifact.id }
      let database: string[]
      try {
        database = await checkAppDatabase(source, renamed, (names) => askToDelete(ctx, names, signal))
      } catch (err) {
        return text(`Its tables are not ready: ${errorMessage(err)}`)
      }
      // What its confinement refuses during this check (E1, `allow.ts`), not what an older version tried.
      forgetRefusals(source)
      let build = await buildApp(source)
      const allowing: string[] = []
      if (build.error) {
        // Refused as it loaded (a command at its top level): asked first, then built again.
        const asked = await askToAllow(ctx, source, build.name, signal)
        allowing.push(...asked.lines)
        if (asked.allowed) build = await buildApp(source)
        if (build.error) return text([...database, ...allowing, `Does not compile: ${build.error}`].join('\n'))
      }
      // A program its manifest runs is asked about before it starts, so before its server is listed.
      if (localPrograms(holderManifest(appKey(source))).length) {
        const asked = await askToAllow(ctx, source, build.name, signal)
        allowing.push(...asked.lines)
        if (asked.allowed) build = await buildApp(source)
      }
      // Keys and connector first, so the render below runs with them.
      const setup = await appSetupLines(ctx, source, signal)
      const look = { width, theme, plain: true as const }
      const render = () => withPreviewLook(source, look, async () => {
        const since = Date.now()
        artifacts.show(artifact.id, page)
        // The artifact may reach the renderer's list after the request to show it: ask again once.
        let report = await settledReport(source, since, 3_000)
        if (!report || report.at < since) {
          artifacts.show(artifact.id, page)
          report = await settledReport(source, since, 17_000)
        }
        // Its server.ts as just built: the notifications' check runs on it.
        await appServer(source, true).catch(() => undefined)
        const notifications = await previewNotificationLines(source)
        const png = report && report.at >= since ? await captureApp(report).catch(() => undefined) : undefined
        return { since, report, notifications, png }
      })
      let rendered = await render()
      // What it tried beyond its confinement while it rendered: asked once, then rendered again with all of Node.
      const asked = await askToAllow(ctx, source, build.name, signal)
      allowing.push(...asked.lines)
      if (asked.allowed) rendered = await render()
      const { since, report, notifications, png } = rendered
      const lines = [`"${build.name}" compiles.`, ...database, ...setup, ...new Set(allowing), ...notifications, ...skillLines(source)]
      const include = await finishInclude(source, merged)
      if (include?.left.length) {
        lines.push(
          `Someone else changed this app too, and these files do not have their changes yet: ${include.left.join(', ')}. Their version is in ${include.theirs}. Merge them, keeping what each side did, then check again (with \`merged\` when ours is right as it is); it cannot be published or updated before.`
        )
      }
      const shared = isShared(source)
      if (shared && whats_new?.trim()) noteNews(source, whats_new.trim())
      const next = shared
        ? `When it looks right, tell the user to click "Publish…" in its header.${whats_new?.trim() ? '' : ' Pass `whats_new` in the last check: it is what the people who use the app read.'}`
        : 'When it looks right, tell the user to click "Install" in its header (or "Update app" once installed); a key the user entered here goes with it.'
      if (!report || report.at < since) {
        lines.push('It did not render in time (the user may have the workspace collapsed or another tab open). Ask the user to look at it in the Artifacts tab, then check again.', next)
        return text(withUntrustedRule(lines).join('\n'))
      }
      lines.push(...renderLines(report, look), next)
      const result: ToolResult = text(withUntrustedRule(lines).join('\n'))
      if (png) result.content.push({ type: 'image', data: png.toString('base64'), mimeType: 'image/png' })
      return result
    }
  )

  tool(
    'edit_app',
    'Open an installed app (Settings → Apps) in this session to change it, when the user asks for a change to it: its latest version becomes a folder artifact, its preview on a copy of the installed data. Read the build-app skill first.',
    { installation: z.string().describe("The app's name, as installed") },
    async ({ installation }) => {
      const { artifactId } = await editAppInSession(installationNamed(installation).id, ctx.sessionId)
      return text(`Its files are in ${artifacts.folderOf(artifactId)}. Change them there, then check_app.`)
    }
  )

  tool(
    'app_sql',
    "Run SQL on the SQLite database of an app you are building (its preview's: the one its `db` and server.ts reach; an installation starts with a copy of it): to look at what the app saved, create its tables or seed test data.",
    {
      path: z.string().describe("The app's folder: absolute, or relative to the artifacts folder"),
      sql: z.string(),
      params: z.array(z.unknown()).optional().describe('Values for the ? placeholders')
    },
    async ({ path, sql, params }) => {
      artifacts.rescan()
      const artifact = artifacts.byPath(path)
      const source: AppSource = { kind: 'artifact', sessionId: ctx.sessionId, artifactId: artifact.id }
      const reads = /^\s*(select|with|pragma|explain)\b/i.test(sql)
      const result = appSql(source, { op: reads ? 'query' : /;\s*\S/.test(sql.trim().replace(/;\s*$/, '')) ? 'exec' : 'run', sql, params })
      return text(JSON.stringify(result, null, 2).slice(0, 40_000))
    }
  )

  tool(
    'call_app_api',
    "Call a service's own HTTP API with the keys of an app you are building, to look at real data (fields, ids, statuses) before writing the code that reads it. The keys go in the headers or the address as {{NAME}} (in the body too for a key with `inBody`), as in the app's `fetch`: Renshi fills them in, only toward the hosts each key goes to, and you never see them. A GET/HEAD or a GraphQL query to the app's own hosts runs at once; anything else asks the user first. For an installed app, edit_app first, then its path.",
    {
      url: z.string().describe('Full address, e.g. https://api.linear.app/graphql'),
      method: z.string().optional().describe('Default GET'),
      body: z.string().optional().describe('Request body, usually JSON'),
      headers: z.record(z.string(), z.string()).optional().describe('e.g. { "Authorization": "Bearer {{SENTRY_TOKEN}}" }'),
      path: z.string().optional().describe('Whose keys: the folder of an app you are building (check_app asked the user for them), absolute or relative to the artifacts folder')
    },
    async ({ url, method = 'GET', body, headers, path }) => {
      const source = path ? artifactSource(ctx, path) : undefined
      const verb = method.toUpperCase()
      const found = source && sourceHolder(source)
      const manifest = found && holderManifest(found.id)
      const rules = keyRules(found, manifest)
      // A read only toward the app's own hosts: anywhere else is a request leaving the computer, as Bash or WebFetch would ask.
      const hosts = (manifest?.keys ?? []).filter(isSecretKey).flatMap((def) => rules.hosts(def.name))
      const read = isReadOnlyCall({ verb, url, body }, hosts, (name) => found?.keyValues?.[name])
      if (!read && ctx.permissionMode() !== 'bypass' && !(await ctx.approve('mcp__qa__call_app_api', { request: `${verb} ${url}`, body }, signal))) {
        throw new Error('The user declined. Do not retry.')
      }
      const res = await appFetch({ url, method: verb, body, headers }, source && fetchScope(source))
      const MAX = 40_000
      const shown = res.body.length > MAX ? `${res.body.slice(0, MAX)}\n… (${res.body.length - MAX} more characters; ask for fewer fields or a smaller page)` : res.body
      return text(`${res.status} ${res.statusText}\n${shown}`)
    }
  )
}

/** The app being built in this session's folder `path`. */
function artifactSource({ artifacts, sessionId }: AppToolsContext, path: string): AppSource {
  artifacts.rescan()
  return { kind: 'artifact', sessionId, artifactId: artifacts.byPath(path).id }
}

const connectedTo = (check: AppKeyCheck | undefined) =>
  check?.account && check.user ? ` to ${check.account} as ${check.user}` : check?.account ? ` to ${check.account}` : check?.user ? ` as ${check.user}` : ''

/** Before a change to an installed app's tables deletes data: "Notes" for `notes.notes`. */
async function askToDelete(target: AppToolsContext, names: string[], signal: AbortSignal): Promise<boolean> {
  const title = (name: string) => `“${name.split('.').at(-1)!.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())}”`
  const DELETE = 'Delete it'
  const answers = await target.askQuestions(
    [
      {
        question: `This removes ${names.map(title).join(', ')} and what people saved in it, in every installation, for everyone who updates.`,
        options: [{ label: 'Keep the data and only hide the field' }, { label: DELETE }],
        freeform: false
      }
    ],
    signal
  )
  return answers?.[0]?.[0] === DELETE
}

/**
 * check_app's lines on what the app needs from the user: each key of its manifest (a missing one is asked in the
 * composer's card, once per key and chat; the agent never sees a value), then its servers, listed now with
 * those keys. A server listed for the first time reaches the session's chats from their next message.
 */
async function appSetupLines(target: AppToolsContext, source: AppSource, signal: AbortSignal): Promise<string[]> {
  const found = sourceHolder(source)
  const manifest = found && holderManifest(found.id)
  if (!found || !manifest) return []
  const lines: string[] = []
  const defs = manifest.keys ?? []
  // Optional ones are asked with the others, never on their own.
  const missing = defs.filter((def) => !appKeys(found.id).includes(def.name))
  if (missing.some((def) => !isOptionalKey(def))) await target.apps.askAppKeys({ source, holder: found.id, app: manifest.name, defs: missing }, signal)
  const saved = appKeys(found.id)
  const checks = holder(found.id)?.keyChecks ?? {}
  const refused = refusedKeys(checks)
  const rules = keyRules(holder(found.id), manifest)
  for (const def of defs) {
    const check = checks[def.name]
    const before = lines.length
    if (!saved.includes(def.name) && fillsEmpty(def)) {
      lines.push(`Key ${def.name}: optional, empty (it fills as "").`)
    } else if (!saved.includes(def.name) && isOptionalKey(def)) {
      lines.push(`Key ${def.name}: optional, not set: requests and servers that use it wait for it; the user adds it with Change key in the app's header.`)
    } else if (!saved.includes(def.name)) {
      lines.push(`Key ${def.name}: not set (the user skipped it, or was asked before in this chat). Requests that use it fail; the user adds it with Add key in the app's header. Never ask for it in the chat.`)
    } else if (missing.includes(def)) {
      const unchecked = Object.keys(checks).length ? 'saved' : 'saved (the app has no check for it)'
      lines.push(`Key ${def.name}: entered by the user, ${check?.ok ? `connected${connectedTo(check)}` : unchecked}.`)
    } else {
      lines.push(
        refused.includes(def.name)
          ? `Key ${def.name}: the service refuses it; the user changes it with Change key in the app's header.`
          : `Key ${def.name}: set${check?.ok ? `, connected${connectedTo(check)}` : ''}.`
      )
    }
    // Where it may go, so the agent writes its requests (and the manifest's `hosts`) right the first time.
    if (isSecretKey(def) && lines.length > before) lines[lines.length - 1] += ` It goes only to ${keyHostsText(rules.hosts(def.name), (n) => found.keyValues?.[n])}.`
  }
  const before = holder(found.id)
  await refreshConnector(found.id)
  const after = holder(found.id)
  const servers = holderServers(found.id)
  let added = false
  for (const { name, def } of servers) {
    const server = serverLabel(manifest, name) ? `Server ${name}` : 'Server'
    const field = name === DEFAULT_SERVER ? '`mcp`' : `\`mcp.${name}\``
    const lacking = serverKeys(def, defs).map((key) => key.name).filter((key) => !saved.includes(key))
    const state = connectorOf(after, name)
    if (lacking.length) lines.push(`${server}: not connected, it needs ${lacking.join(', ')}.`)
    else if (state?.off) lines.push(`${server}: the user turned it off.`)
    else if (state?.error) {
      const why: Record<string, string> = { refused: `refused the key (check the headers of ${field} in the manifest)`, unreachable: `unreachable (check the url of ${field})`, missing: `no MCP server at this address (check the url of ${field})` }
      lines.push(`${server}: ${isPackageServer(def) ? `could not start. ${state.error}` : isOwnServer(def) ? `${state.error.replace(/\.$/, '')} (${def.tools})` : (why[state.error] ?? state.error)}.`)
    } else if (state?.tools) {
      const reads = state.tools.filter((t) => t.readOnly).length
      const own = isOwnServer(def)
      lines.push(`${server}: ${own ? 'built' : 'connected'}, ${state.tools.length} tools (${reads} read-only). The user sees them in the app's Tools tab.`)
      // What is wrong in the module of its own tools: an export the agents do not get, an input that is no object.
      if (own) for (const problem of (await appToolListing(source).catch(() => undefined))?.[name]?.problems ?? []) lines.push(`${server} (${def.tools}): ${problem}`)
      // SDK 1.6: the pages its tools show in the chat; a route the app lacks shows its not-found page there.
      const paged = state.tools.filter((t) => t.page)
      if (paged.length)
        lines.push(`${server}: in the chat, ${paged.map((t) => `${t.name} shows ${t.page}`).join(', ')} (reading the call with useToolCall()): render each with check_app's page to check it.`)
      const max = toolNameMax(name)
      const unfit = state.tools.filter((t) => t.name.length > max || !/^[\w-]+$/.test(t.name)).map((t) => t.name)
      if (unfit.length) lines.push(`${server}: the agents cannot call ${unfit.join(', ')}: a tool's name here takes at most ${max} characters, of a-z, 0-9 and _.`)
      const listed = connectorOf(before, name)
      added ||= !listed?.tools || !!listed.error
    }
    // Tools that stand in for a vendor's server: which of the two the chats get now.
    if (isOwnServer(def) && def.insteadOf) {
      const other = `\`mcp.${def.insteadOf}\``
      lines.push(
        standingAside(manifest, after, name)
          ? `${server}: stands aside, as ${other} is given (on, its keys set, listed): the chats get that one's tools, not these.`
          : `${server}: in use, standing in for ${other}, not connected (off, an error, not listed yet or waiting for a key): the chats get these tools, not that one's.`
      )
    }
  }
  if (added) {
    lines.push("This session's chats get their tools from the user's next message.")
    target.apps.toolsChanged()
  }
  return lines
}

