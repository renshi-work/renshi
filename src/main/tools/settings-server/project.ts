import { randomUUID } from 'node:crypto'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { APP_VARIABLE_PREFIX, isAppVariableName } from '../../../shared/core/app-variables'
import { checkSignInAddress } from '../../../shared/core/http-sign-in'
import { defaultEnvironment, findEnvironment, projectEnvironments } from '../../../shared/core/environments'
import { settingsLink } from '../../../shared/core/settings-links'
import type { ProjectEnvironment, ProjectSettings, ProjectTextField } from '../../../shared/core/projects'
import { envScope, scopeLabel, variableIdentity, variableTable, type VariableScope } from '../../../shared/variables'
import { text } from '../registrar'
import { ignoredFiles } from '../../platform/git'
import { getProject } from '../../projects/projects'
import { getSettings } from '../../settings'
import { projectIdentities } from '../../../features/browsers/main'
import { pickConfig } from '../../../features/tests/main'
import {
  bookmarksOf,
  checkLanguage,
  checkTimeZone,
  describePageSettings,
  identityPageSettings,
  languageLabel,
  PRIVATE_BOOKMARKS
} from '../../../features/browsers/shared'
import type { SettingsToolName } from './access'
import type { SettingsToolsContext } from './context'
import { settingsToolRegistrar, settingsWriter } from './write'

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

/** In the answer to a change the session's agents are told of (docs/adr/0010), so none tells the user to open a new chat. */
const reachesChats = (what: string) => ` This session's chats get ${what} with the user's next message: no new chat needed.`
const REACHES_CHATS = reachesChats('it')

/**
 * The session's project settings (the `set-up-project` skill, or any chat asked to change one):
 * environments, HTTP sign-in, variables (declared, never a value), scripts, notes.
 * Each write is a settings action (src/main/settings/), asked first except in full-access chats.
 * Every item comes with its settings link (`renshi://settings/…`), shown in the chat as a chip.
 */
export function registerProjectTools(server: McpServer, ctx: SettingsToolsContext) {
  const tool = settingsToolRegistrar(server)
  const write = settingsWriter(ctx)
  const project = ctx.session.project
  const settingsOf = (): ProjectSettings => getSettings().projects[project] ?? {}
  const environmentOrThrow = (id: string | undefined): ProjectEnvironment => {
    const settings = settingsOf()
    const environment = id ? findEnvironment(settings, id) ?? projectEnvironments(settings).find((e) => e.name.toLowerCase() === id.toLowerCase()) : undefined
    if (environment) return environment
    if (!id && ctx.session.environment) {
      const own = findEnvironment(settings, ctx.session.environment.id)
      if (own) return own
    }
    if (!id) return defaultEnvironment(settings)
    throw new Error(`No environment "${id}". Environments: ${projectEnvironments(settings).map((e) => `${e.name} (${e.id})`).join(', ')}.`)
  }
  /** `REACHES_CHATS` for a change to the environment this session runs in, nothing for another's. */
  const reaches = (environmentId: string) => (environmentId === ctx.session.environment?.id ? REACHES_CHATS : '')
  /**
   * What an edit of `before` changes for this session, field by field: one started on another URL keeps its own
   * (`SessionManager.projectSettingsChanged`), and one in a worktree keeps that worktree's branch. Read before the
   * write, which moves the session to the new URL.
   */
  const environmentReaches = (before: ProjectEnvironment, edit: { name?: string; url?: string; branch?: string }) => {
    if (before.id !== ctx.session.environment?.id) return ''
    const value = (text: string | undefined) => text?.trim() ?? ''
    const renamed = !!value(edit.name) && value(edit.name) !== value(before.name)
    const url = edit.url !== undefined && value(edit.url) !== value(before.url)
    const branch = edit.branch !== undefined && value(edit.branch) !== value(before.branch)
    const followsUrl = value(ctx.session.startUrl) === value(before.url)
    const followsBranch = !ctx.session.worktree
    const told = [renamed && 'name', url && followsUrl && 'URL', branch && followsBranch && 'branch'].filter(Boolean)
    const kept = [url && !followsUrl && 'the URL it was started on', branch && !followsBranch && "its worktree's branch"].filter(Boolean)
    return `${told.length ? reachesChats(`the changed ${told.join(' and ')}`) : ''}${kept.length ? ` This session keeps ${kept.join(' and ')}.` : ''}`
  }

  tool(
    'get_project_settings',
    "Read this session's project settings in Renshi: environments (id, name, URL, branch, HTTP sign-in), variables per scope (name, description, secret, value set or missing; values of non-secret ones), setup script, run command, Playwright config, app repository and project instructions. Each item has its settings link (renshi://settings/…): put it in your answer as a markdown link when the user has to fill or check something there.",
    {},
    async () => text(await projectSettingsMarkdown(ctx))
  )

  tool(
    'set_environment',
    'Create or update one environment of the project: where the app under test runs. Without `id`, creates one (name required). Sessions running in it follow a changed URL (one started on another URL keeps its own); tabs already open on a page stay there. The user approves the change first.',
    {
      id: z.string().optional().describe('Environment id (or name) to update; omit to create one'),
      name: z.string().optional().describe('e.g. "Staging"'),
      url: z.string().optional().describe('Where the app starts, e.g. https://staging.acme.com or http://localhost:3000'),
      branch: z.string().optional().describe('Branch new session worktrees start from (git projects); empty = the remote default'),
      makeDefault: z.boolean().optional().describe('Preselect it for new sessions')
    },
    async ({ id, name, url, branch, makeDefault }) => {
      const existing = id ? environmentOrThrow(id) : undefined
      const label = name?.trim() || existing?.name || ''
      const parts = [
        name?.trim() && existing && name.trim() !== existing.name && `rename it to ${name.trim()}`,
        url !== undefined && `set its URL to ${url.trim() || '(none)'}`,
        branch !== undefined && `set its branch to ${branch.trim() || 'the remote default'}`,
        makeDefault && 'make it the default'
      ].filter(Boolean)
      const change = existing ? `Change ${existing.name}: ${parts.join(', ') || 'no change'}` : `Add environment ${label}${parts.length ? `: ${parts.join(', ')}` : ''}`
      const environmentId = existing?.id ?? randomUUID()
      const told = existing ? environmentReaches(existing, { name, url, branch }) : ''
      await write({
        tool: 'set_environment',
        scope: 'project',
        change,
        action: { type: 'environment.save', project, environment: { id: environmentId, name, url, branch }, makeDefault }
      })
      if (url?.trim() && ctx.session.environment?.id === environmentId) ctx.navigateIfBlank(url.trim())
      return text(`${change}.${told} Settings: ${settingsLink({ kind: 'environment', id: environmentId })}`)
    }
  )

  tool(
    'remove_environment',
    "Remove one environment of the project, with its own variables and HTTP sign-ins (the project's shared variables stay). A project keeps at least one. Sessions already running in it keep running. The user approves the change first.",
    { id: z.string().describe('Environment id or name') },
    async ({ id }) => {
      const environment = environmentOrThrow(id)
      const own = environment.env?.length ? ` and its ${environment.env.length} variable${environment.env.length === 1 ? '' : 's'}` : ''
      const change = `Remove environment ${environment.name}${own}`
      await write({ tool: 'remove_environment', scope: 'project', change, action: { type: 'environment.remove', project, id: environment.id } })
      return text(`${change}. Settings: ${settingsLink({ kind: 'project', row: 'project-environments' })}`)
    }
  )

  tool(
    'declare_variable',
    "Declare a variable the app, the setup script or the tests need: its name, what it is for, and whether it is secret. You never set the value: answer with the variable's settings link so the user enters it there (the chat shows it as a chip). When several values are missing, declare them all first, then ask for them in one answer, one link each, and end your turn. An existing value is kept. The user approves the change first.",
    {
      name: z.string().regex(NAME).describe('e.g. "API_KEY"'),
      description: z.string().describe('What it is for, in a few words: shown to the user and to agents'),
      secret: z.boolean().optional().describe('Passwords, tokens, keys: true. Secret values never reach agents. Omit to keep what an existing variable has; a new one is secret. A secret that has a value cannot be made visible.'),
      scope: z.enum(['environment', 'project', 'global']).optional().describe('environment (default: the one named, else this session\'s), project = every environment of this project, global = every project'),
      environment: z.string().optional().describe('Environment id or name, for scope "environment"')
    },
    async ({ name, description, secret, scope = 'environment', environment }) => {
      if (isAppVariableName(name)) throw new Error(`${name}: names starting with ${APP_VARIABLE_PREFIX} are set by Renshi itself in every session (read-only). Pick another name.`)
      const variableScope: VariableScope = scope === 'environment' ? envScope(environmentOrThrow(environment).id) : scope
      const where = scopeLabel(variableScope, settingsOf())
      const identity = variableIdentity(getSettings(), project, name)
      const isSecret = secret ?? identity.secret
      const turned = identity.exists && isSecret !== identity.secret ? ` and make it ${isSecret ? 'secret' : 'visible (not secret)'}` : ''
      const change = `${identity.exists ? 'Describe' : 'Add'} ${isSecret && !turned ? 'secret ' : ''}variable ${name} ${scope === 'global' ? 'for all projects' : `in ${where}`}${turned}: ${description}`
      await write({
        tool: 'declare_variable',
        // A global variable reaches every project: always asked.
        scope: scope === 'global' ? 'app' : 'project',
        change,
        action: { type: 'variable.declare', project, scope: variableScope, variable: { key: name, description, secret, declaredBy: 'agent' } }
      })
      const link = settingsLink({ kind: 'variable', key: name, scope: variableScope })
      const told = scope === 'environment' ? reaches(environmentOrThrow(environment).id) : REACHES_CHATS
      const cell = variableTable(getSettings(), project).find((row) => row.key === name)?.cells[variableScope]
      return text(
        cell?.state === 'set' || cell?.state === 'inherited'
          ? `${change}. It already has a value.${told} The user can change it here: ${link}`
          : `${change}. It has no value yet: do not type its name.${told} The user enters it here: ${link}`
      )
    }
  )

  tool(
    'set_http_sign_in',
    "Set the browser's HTTP sign-in (Basic Auth pop-up) for a site of an environment: the address plus the NAMES of the variables holding the username and password (declared in that environment if they do not exist yet; you never set their values). The user approves the change first.",
    {
      address: z.string().describe('The site, e.g. https://staging.acme.com, or a page and the pages under it'),
      username: z.string().regex(NAME).describe('Variable name, e.g. "HTTP_USERNAME"'),
      password: z.string().regex(NAME).describe('Variable name, e.g. "HTTP_PASSWORD"'),
      environment: z.string().optional().describe("Environment id or name; default: this session's")
    },
    async ({ address, username, password, environment }) => {
      const site = checkSignInAddress(address)
      if (!site.ok) throw new Error(site.message)
      const env = environmentOrThrow(environment)
      const normalized = site.path === '/' ? site.origin : `${site.origin}${site.path}`
      const change = `HTTP sign-in for ${normalized} in ${env.name}: username ${username}, password ${password}`
      await write({ tool: 'set_http_sign_in', scope: 'project', change, action: { type: 'sign-in.save', project, environment: env.id, address, username, password } })
      const links = [username, password].map((key) => `${key}: ${settingsLink({ kind: 'variable', key, scope: envScope(env.id) })}`)
      return text(`${change}.${reaches(env.id)} Values are entered by the user:\n${links.join('\n')}`)
    }
  )

  tool(
    'remove_http_sign_in',
    "Remove an environment's HTTP sign-in for a site. Its variables stay. The user approves the change first.",
    {
      address: z.string().describe('The site, as get_project_settings lists it'),
      environment: z.string().optional().describe("Environment id or name; default: this session's")
    },
    async ({ address, environment }) => {
      const env = environmentOrThrow(environment)
      const change = `Remove the HTTP sign-in for ${address} in ${env.name}`
      await write({ tool: 'remove_http_sign_in', scope: 'project', change, action: { type: 'sign-in.remove', project, environment: env.id, address } })
      return text(`${change}.${reaches(env.id)} Settings: ${settingsLink({ kind: 'environment', id: env.id })}`)
    }
  )

  const field = (name: SettingsToolName, description: string, arg: string, argDescription: string, label: string, row: string, key: ProjectTextField, told = '') =>
    tool(name, `${description} The user approves the change first.`, { [arg]: z.string().describe(argDescription) }, async (args) => {
      const value = String((args as Record<string, unknown>)[arg] ?? '')
      const short = value.trim().split('\n')[0]
      const change = value.trim() ? `Set the ${label} to ${short.length > 80 ? `${short.slice(0, 80)}…` : short}${value.trim().includes('\n') ? ' (several lines)' : ''}` : `Clear the ${label}`
      const shortened = value.trim() !== short || short.length > 80
      await write({ tool: name, scope: 'project', change, detail: shortened ? value.trim() : undefined, action: { type: 'project.fields', project, fields: { [key]: value.trim() } } })
      return text(`${change}.${told} Settings: ${settingsLink({ kind: 'project', row })}`)
    })

  field(
    'set_setup_script',
    'Set the setup script: shell commands run in every new separate copy (a fresh git worktree: no installed packages, no git-ignored files such as .env; never in the project folder), e.g. installing packages and copying .env from the main checkout ($RENSHI_ROOT_PATH). In the shell of this computer. Then try it with run_setup_script.',
    'script',
    'The whole script; empty clears it',
    'setup script',
    'project-setup',
    'setupScript'
  )
  tool(
    'run_setup_script',
    "Run the saved setup script in this session's folder exactly as Renshi runs it in every new session: same shell, the session's variables, $RENSHI_ROOT_PATH (the main checkout) and $RENSHI_WORKSPACE_PATH (this folder). Use it to check a script you just set: fix it with set_setup_script and run it again until it passes. If a run is already in progress (the one at the session's start, or an earlier call), waits for that one instead. Returns the exit status and the end of the output.",
    {
      waitSeconds: z.number().int().min(1).max(240).optional().describe('How long to wait for the end, 240 s (the most) by default; call again to keep waiting')
    },
    async ({ waitSeconds = 240 }) => {
      const run = await ctx.runSetupScript(waitSeconds * 1000, async (script) => {
        if (!(await ctx.approveProjectCode('mcp__settings__run_setup_script', { change: 'Run the setup script', detail: script }))) {
          throw new Error("The user declined running the project's code. Do not retry; give them the script's commands to run in a terminal instead.")
        }
      })
      if ('running' in run) return text(`The setup script is still running after ${waitSeconds} s. Call run_setup_script again to keep waiting for this run.\n\nScript:\n${run.script}`)
      const output = run.output.length > 8000 ? `…${run.output.slice(-8000)}` : run.output
      return text(`${run.ok ? 'The setup script succeeded.' : 'The setup script FAILED.'}\n\nScript:\n${run.script}\n\nOutput (end):\n${output}`)
    }
  )
  field('set_run_command', 'Set the command the Run button starts in a terminal, e.g. "pnpm dev".', 'command', 'Empty clears it', 'run command', 'project-run', 'runScript')
  field(
    'set_project_instructions',
    "Set the project instructions, given to every chat's agent in this project whatever its profile: test accounts (by variable name, never values), important flows, things to avoid. Replaces the current instructions: read them first with get_project_settings and keep what still holds.",
    'instructions',
    'Markdown; empty clears them',
    'project instructions',
    'project-notes',
    'instructions',
    REACHES_CHATS
  )
  field(
    'set_app_repository',
    "Set the folder of the app's source code when it lives outside this project (agents may read it).",
    'path',
    'Absolute folder path; empty clears it',
    'app repository',
    'project-app-repo',
    'appRepository',
    REACHES_CHATS
  )
  field(
    'set_test_config',
    "Pick the Playwright config the Test Cases tab uses, when the session's folder has several (see get_project_settings).",
    'config',
    "Path relative to the session's folder, as listed; empty = the shallowest one",
    'Playwright config',
    'project-tests',
    'testConfig'
  )

  tool(
    'set_project_avatar',
    "Set the project's avatar, the square shown before its name in the sidebar, the project menu and the session header: one or two letters or digits, and one of eight colours (1 violet, 2 cyan, 3 orange, 4 green, 5 blue, 6 pink, 7 amber, 8 teal). Omit one to keep it; \"\" letters or colour 0 go back to the automatic ones (the name's initials, a colour from the folder). The user approves the change first.",
    {
      letters: z.string().max(2).optional().describe('e.g. "WS"; "" for the initials of the name'),
      color: z.number().int().min(0).max(8).optional().describe('1–8, or 0 for the automatic colour')
    },
    async ({ letters, color }) => {
      if (letters === undefined && color === undefined) throw new Error('Give letters or a color.')
      const parts = [
        letters !== undefined && (letters.trim() ? `letters ${letters.trim()}` : 'the automatic letters'),
        color !== undefined && (color ? `colour ${color}` : 'the automatic colour')
      ].filter(Boolean)
      const change = `Set the project's avatar: ${parts.join(', ')}`
      await write({ tool: 'set_project_avatar', scope: 'project', change, action: { type: 'project.avatar', project, letters, color } })
      return text(`${change}. Settings: ${settingsLink({ kind: 'project', row: 'project-avatar' })}`)
    }
  )
  tool(
    'set_project_pinned',
    "Pin the project at the top of the sidebar's project menu, or unpin it. The user approves the change first.",
    { pinned: z.boolean() },
    async ({ pinned }) => {
      const change = pinned ? 'Pin the project at the top of the project menu' : 'Unpin the project from the top of the project menu'
      await write({ tool: 'set_project_pinned', scope: 'project', change, action: { type: 'project.pin', project, pinned } })
      return text(`${change}.`)
    }
  )

  tool(
    'set_new_session_folder',
    "Set where this project's new sessions work by default: in the project folder (the user's own checkout, on whatever branch is checked out there) or in a separate copy (their own folder and branch, a git worktree). Only for git projects. Sessions already open, this one included, stay where they are; the user can still pick the other one when creating a session. The user approves the change first, even in a full-access chat.",
    { folder: z.enum(['project', 'separate_copy']).describe('"project" (the project folder) or "separate_copy"') },
    async ({ folder }) => {
      if (!getProject(project)?.git) throw new Error('This project is not a git repository: its sessions always work in the project folder.')
      const separateCopy = folder === 'separate_copy'
      const link = settingsLink({ kind: 'project', row: 'project-worktrees' })
      const where = separateCopy ? 'in a separate copy (their own folder and branch)' : 'in the project folder (your own checkout, on its current branch)'
      if ((settingsOf().worktrees !== false) === separateCopy) return text(`New sessions of this project already work ${where}. Nothing changed. Settings: ${link}`)
      const change = `New sessions of this project work ${where}`
      await write({ tool: 'set_new_session_folder', scope: 'project', alwaysAsk: true, change, action: { type: 'project.worktrees', project, separateCopy } })
      return text(`${change}. This session stays where it is (${ctx.session.worktree ? 'a separate copy' : 'the project folder'}). Settings: ${link}`)
    }
  )

  tool(
    'set_browser_identity',
    'Give this project a browser identity (a named set of sign-ins kept on this computer, like "Admin" or "Customer"), or say what one is. An identity of that name already on this computer is given as it is; otherwise it is created. Once given, agents in this project open it without asking. Its description is one text, read in every project that has it. The user signs in to it themselves, in a browser opened on it. The user approves every change first, even in a full-access chat.',
    {
      name: z.string().describe('The identity\'s name, e.g. "Admin"'),
      description: z.string().optional().describe('What it is, in every project that has it, e.g. "Ops admin with every permission". Omit to keep the current one.')
    },
    async ({ name, description }) => {
      const clean = name.replace(/\s+/g, ' ').trim()
      const existing = getSettings().browserIdentities.find((i) => i.name.toLowerCase() === clean.toLowerCase())
      const given = !!existing && (settingsOf().browserIdentities ?? []).some((p) => p.identity === existing.id)
      const said = description?.trim() ?? ''
      const describes = !!said && said !== (existing?.description ?? '')
      const page = (id: string) => settingsLink({ kind: 'page', page: 'browser', row: `identity:${id}` })
      if (existing && given && !describes) return text(`"${existing.name}" is already given to this project${said ? ', with that description' : ''}. Nothing changed. Settings: ${page(existing.id)}`)
      const label = existing?.name ?? clean
      const change = !existing
        ? `Create ${label} and give it to this project`
        : given
          ? `Describe ${label} (every project)`
          : `Give ${label} to this project${describes ? ' and describe it (every project)' : ''}`
      const { settings } = await write({
        tool: 'set_browser_identity',
        scope: !existing || describes ? 'app' : 'project',
        alwaysAsk: true,
        change,
        ...(describes && { detail: said }),
        action: existing && given ? { type: 'identity.describe', id: existing.id, description: said } : { type: 'identity.create', name: clean, project, ...(describes && { description: said }) }
      })
      const id = existing?.id ?? settings.browserIdentities.find((i) => i.name.toLowerCase() === clean.toLowerCase())?.id
      return text(`${change}. Agents in this project open it without asking.${id ? ` Settings: ${page(id)}` : ''}`)
    }
  )

  tool(
    'set_browser_identity_pages',
    "Set what the pages of a browser identity see, in every project and session: its language (Accept-Language, navigator.language, dates and numbers), its time zone and light or dark mode. Takes effect from each page's next load. Omit a field to keep it; \"\" goes back to the computer's. An app-wide change: the user approves it first.",
    {
      name: z.string().describe('The identity\'s name, e.g. "Customer"'),
      language: z.string().optional().describe('A BCP 47 language tag, e.g. "fr-FR", or "" for the computer\'s'),
      time_zone: z.string().optional().describe('An IANA time zone, e.g. "Europe/Paris", or "" for the computer\'s'),
      appearance: z.enum(['light', 'dark', '']).optional().describe('"light", "dark", or "" for the computer\'s')
    },
    async ({ name, language, time_zone, appearance }) => {
      const wanted = name.replace(/\s+/g, ' ').trim().toLowerCase()
      const identity = getSettings().browserIdentities.find((i) => i.name.toLowerCase() === wanted)
      if (!identity) throw new Error(`No browser identity "${name}" on this computer. Create it with set_browser_identity first.`)
      const parts = [
        language !== undefined && `language ${language ? languageLabel(checkLanguage(language)) : "the computer's"}`,
        time_zone !== undefined && `time zone ${time_zone ? checkTimeZone(time_zone) : "the computer's"}`,
        appearance !== undefined && `appearance ${appearance || "the computer's"}`
      ].filter(Boolean)
      if (!parts.length) throw new Error('Give a language, time_zone or appearance.')
      const change = `Set the browser identity "${identity.name}" (every project): ${parts.join(', ')}`
      await write({
        tool: 'set_browser_identity_pages',
        scope: 'app',
        change,
        action: { type: 'identity.configure', id: identity.id, settings: { language, timeZone: time_zone, colorScheme: appearance } }
      })
      return text(`${change}. Open pages get it on their next load. Settings: ${settingsLink({ kind: 'page', page: 'browser' })}`)
    }
  )

  tool(
    'rename_browser_identity',
    'Rename a browser identity, in every project (at most 40 characters, not the name of another one). Its sign-ins, pages and bookmarks stay. An app-wide change: the user approves it first.',
    {
      name: z.string().describe('The identity\'s current name, e.g. "Admin"'),
      new_name: z.string().describe('Its new name, e.g. "Ops admin"')
    },
    async ({ name, new_name }) => {
      const wanted = name.replace(/\s+/g, ' ').trim().toLowerCase()
      const identity = getSettings().browserIdentities.find((i) => i.name.toLowerCase() === wanted)
      if (!identity) throw new Error(`No browser identity "${name}" on this computer. Identities: ${getSettings().browserIdentities.map((i) => i.name).join(', ') || 'none'}.`)
      const clean = new_name.replace(/\s+/g, ' ').trim()
      const change = `Rename the browser identity "${identity.name}" to "${clean}" (every project)`
      await write({ tool: 'rename_browser_identity', scope: 'app', change, action: { type: 'identity.rename', id: identity.id, name: clean } })
      return text(`${change}. Settings: ${settingsLink({ kind: 'page', page: 'browser', row: `identity:${identity.id}` })}`)
    }
  )
}

/** The project's settings as get_project_settings returns them. Secret values never appear. */
async function projectSettingsMarkdown(ctx: SettingsToolsContext): Promise<string> {
  const settings = getSettings()
  const path = ctx.session.project
  const own = settings.projects[path] ?? {}
  const info = getProject(path)
  const environments = projectEnvironments(own)
  const defaultId = defaultEnvironment(own).id
  const lines: string[] = []
  lines.push(`# Project ${info?.name ?? path}`, '', `- Folder: ${path}${info?.git ? ' (git repository)' : ''}`)
  if (ctx.session.environment) lines.push(`- This session runs in: ${ctx.session.environment.name} (${ctx.session.environment.id})`)

  lines.push('', '## Environments')
  for (const e of environments) {
    lines.push(
      `- **${e.name}** (id ${e.id}${e.id === defaultId ? ', default' : ''}): URL ${e.url?.trim() || '(none)'}, branch ${e.branch?.trim() || '(remote default)'}. Settings: ${settingsLink({ kind: 'environment', id: e.id })}`
    )
    for (const s of e.httpSignIns ?? []) lines.push(`  - HTTP sign-in ${s.address}: username ${s.username || '(none)'}, password ${s.password || '(none)'}`)
  }

  const rows = variableTable(settings, path)
  lines.push('', '## Variables', 'Scopes: global (every project), project (shared by this project\'s environments), each environment. A session gets environment > project > global.')
  if (!rows.length) lines.push('None yet.')
  for (const row of rows) {
    const cells = (['global', 'project', ...environments.map((e) => envScope(e.id))] as VariableScope[])
      .map((scope) => {
        const cell = row.cells[scope]
        const where = scopeLabel(scope, own)
        if (!cell || cell.state === 'empty') return undefined
        if (cell.state === 'missing') return `${where}: MISSING (${settingsLink({ kind: 'variable', key: row.key, scope })})`
        if (cell.state === 'declared') return `${where}: declared, no value (${settingsLink({ kind: 'variable', key: row.key, scope })})`
        const value = row.secret ? 'set' : `"${cell.value}"`
        return cell.state === 'inherited' ? `${where}: ${value} from ${scopeLabel(cell.from, own)}` : `${where}: ${value}`
      })
      .filter(Boolean)
    lines.push(`- **${row.key}**${row.secret ? ' (secret)' : ''}${row.description ? `: ${row.description}` : ''}${row.signIns.length ? ` [HTTP sign-in of ${row.signIns.join(', ')}]` : ''}\n  ${cells.join('; ') || 'nowhere'}`)
  }

  const block = (title: string, value: string | undefined, row: string) => {
    lines.push('', `## ${title}`, value?.trim() ? value.trim() : '(not set)', `Settings: ${settingsLink({ kind: 'project', row })}`)
  }
  if (info?.git) {
    lines.push(
      '',
      '## Default for new sessions',
      `${own.worktrees === false ? 'Project folder' : 'Separate copy'}: where a new session works unless the user picks the other one when creating it. Project folder = the user's own checkout, on whatever branch is checked out; separate copy = its own folder and branch (a git worktree). Change it with set_new_session_folder. This session works in ${ctx.session.worktree ? 'a separate copy' : 'the project folder'}.`,
      `Settings: ${settingsLink({ kind: 'project', row: 'project-worktrees' })}`
    )
  }
  block('Setup script', own.setupScript, 'project-setup')
  if (info?.git) {
    // What a session's fresh worktree lacks: the agent cannot reliably look in the main checkout from its own shell.
    const ignored = await ignoredFiles(path).catch(() => null)
    if (ignored) {
      lines.push(
        '',
        '## Git-ignored in the main checkout',
        `Not in a session's fresh copy of the repository; the setup script can copy the ones the app or the tests need from $RENSHI_ROOT_PATH (${path}). Names only: do not read secrets from them.`,
        ignored.files.length ? ignored.files.map((f) => `- ${f}`).join('\n') + (ignored.more ? `\n- …and ${ignored.more} more` : '') : 'None (installed packages aside).'
      )
    }
  }
  block('Run command', own.runScript, 'project-run')
  // The configs this session's tests run with are its own folder's (a draft's: the project folder's).
  const tests = ctx.session.draft ? info?.tests : ctx.session.tests
  lines.push(
    '',
    '## Playwright tests',
    tests?.configs.length ? `Configs found in this session's folder: ${tests.configs.join(', ')}. In use: ${pickConfig(tests, own.testConfig)}` : "No playwright.config found in this session's folder.",
    `Settings: ${settingsLink({ kind: 'project', row: 'project-tests' })}`
  )
  block('App repository', own.appRepository, 'project-app-repo')
  block('Project instructions', own.instructions, 'project-notes')
  lines.push(
    '',
    '## Avatar',
    `Letters ${own.avatar?.letters ?? "(automatic: the name's initials)"}, colour ${own.avatar?.color ?? '(automatic)'}. ${own.pinned ? 'Pinned' : 'Not pinned'} at the top of the project menu.`,
    `Settings: ${settingsLink({ kind: 'project', row: 'project-avatar' })}`
  )

  lines.push('', '## Browser identities', 'Named sign-ins kept on this computer, given to this project: agents open them without asking. A description is the same in every project that has the identity.')
  const identities = projectIdentities(settings, path)
  if (!identities.length) lines.push('None yet.')
  for (const i of identities) {
    const pages = describePageSettings(identityPageSettings(settings.browserIdentities.find((b) => b.id === i.identity)))
    lines.push(`- **${i.name}**${i.description ? `: ${i.description}` : ''} (pages get ${pages || "the computer's language, time zone and appearance"})`)
  }
  const others = settings.browserIdentities.filter((i) => !identities.some((p) => p.identity === i.id))
  if (others.length) lines.push(`Other identities on this computer: ${others.map((i) => i.name).join(', ')}`)
  lines.push('Give or describe one: set_browser_identity; its language, time zone and appearance: set_browser_identity_pages; rename one: rename_browser_identity.')
  lines.push(`Settings: ${settingsLink({ kind: 'page', page: 'browser' })}`)

  lines.push('', '## Bookmarks', "Pages kept at hand on the bookmarks bar, per kind of browser and in every project: the Private browsers', then each identity's (set_bookmark, remove_bookmark; an app-wide change).")
  const owners = [
    { label: 'Private browsers', owner: PRIVATE_BOOKMARKS, row: 'private-bookmarks' },
    ...identities.map((i) => ({ label: i.name, owner: i.identity, row: `identity:${i.identity}` }))
  ]
  for (const { label, owner, row } of owners) {
    const bookmarks = bookmarksOf(settings, owner)
    lines.push(`### ${label}`, ...(bookmarks.length ? bookmarks.map((b) => `- **${b.name}**: ${b.url}${b.description ? ` — ${b.description}` : ''}`) : ['None yet.']), `Settings: ${settingsLink({ kind: 'page', page: 'browser', row })}`)
  }
  return lines.join('\n')
}
