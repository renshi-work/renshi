import { existsSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, sep } from 'node:path'
import { COMMAND_PREFIX, skillCommandName } from '../../features/agents/shared'
import { deepseekHome, OPENAI_BROWSER_PLUGINS, type ReportedCommand } from '../../features/agents/main'
import { codexHomeOf, installedCodexPlugins } from '../../features/codex-plugins/main'
import { parseFrontMatter } from '../../features/skills/main'
import { projectSkills, skillFolder, SKILLS_PLUGIN, type SkillSettings } from '../../features/skills/shared'
import type { AgentCommand, ProviderId } from '../../shared/core/agents'

/**
 * Finds the slash commands and skills an agent can run, for the composer's "/" menu.
 *
 * Claude Code: its own commands (reported by the running agent, see `rememberBuiltins`),
 * skills (`<dir>/skills/<name>/SKILL.md`) and custom commands (`<dir>/commands/**.md`) in
 * the user's `~/.claude` and the project's `.claude` folders, and those of enabled plugins.
 * Called by sending "/name args".
 *
 * Codex: skills in `$CODEX_HOME/skills` (including the bundled `.system` ones),
 * `~/.agents/skills`, the project's `.agents/skills` / `.codex/skills`, and the plugins
 * Codex has switched on (its own list, `installedCodexPlugins`; those installed from
 * ChatGPT too), each skill as `<plugin>:<skill>` with the plugin's name and icon. Called by
 * mentioning "$name" in the message. (`codex exec` has no slash commands, and its custom
 * prompts only expand in the interactive TUI.)
 *
 * Copilot: skills in the project's `.github/skills`, `.claude/skills` / `.agents/skills`, the
 * user's `$COPILOT_HOME/skills` (`~/.copilot`) and `~/.agents/skills`, and installed plugins
 * (`installed-plugins/<marketplace>/<plugin>`, `installed-plugins/_direct/<plugin>`). Called by
 * mentioning "/name" in the message. A running agent reports the session's own list
 * (`session.rpc.skills.list()`), which adds what only it knows.
 */

function firstLine(body: string): string | undefined {
  const line = body
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .find(Boolean)
  return line ? line.slice(0, 200) : undefined
}

async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return null
  }
}

async function subdirs(path: string): Promise<string[]> {
  try {
    const entries = await readdir(path, { withFileTypes: true })
    return entries.filter((e) => e.isDirectory() || e.isSymbolicLink()).map((e) => join(path, e.name))
  } catch {
    return []
  }
}

type Found = Omit<AgentCommand, 'insert'>

/**
 * Folders under a skills root that hold no skills of their own. Claude's `synced` ones
 * (claude.ai skills) carry a namespace only the running agent reports.
 */
const SKIP = new Set(['.git', '.trash', 'node_modules', 'synced'])

/** `<root>/<name>/SKILL.md`, and one level deeper for grouping folders (Codex's `.system`). */
async function scanSkills(root: string, source: AgentCommand['source'], prefix = '', depth = 0): Promise<Found[]> {
  const found: Found[] = []
  for (const dir of await subdirs(root)) {
    if (SKIP.has(basename(dir))) continue
    const text = await readText(join(dir, 'SKILL.md'))
    if (text === null) {
      if (depth === 0) found.push(...(await scanSkills(dir, source, prefix, 1)))
      continue
    }
    const { data } = parseFrontMatter(text)
    if (data['user-invocable'] === 'false') continue
    found.push({
      name: prefix + (data.name || basename(dir)),
      description: data.description || undefined,
      argumentHint: data['argument-hint'] || undefined,
      kind: 'skill',
      source
    })
  }
  return found
}

/** Claude Code custom commands: `<root>/**.md`, subfolders become `folder:name`. */
async function scanCommands(root: string, source: AgentCommand['source'], prefix = ''): Promise<Found[]> {
  const found: Found[] = []
  const walk = async (dir: string, depth: number) => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const path = join(dir, e.name)
      if (e.isDirectory()) {
        if (depth < 3) await walk(path, depth + 1)
      } else if (e.name.endsWith('.md')) {
        const text = await readText(path)
        if (text === null) continue
        const { data, body } = parseFrontMatter(text)
        const name = relative(root, path).slice(0, -3).split(sep).join(':')
        found.push({
          name: prefix + name,
          description: data.description || firstLine(body),
          argumentHint: data['argument-hint'] || undefined,
          kind: 'command',
          source
        })
      }
    }
  }
  await walk(root, 0)
  return found
}

/** The session folder and its parents up to the repository root (or just the folder outside git). */
function projectDirs(cwd: string): string[] {
  const dirs: string[] = []
  let dir = cwd
  for (let i = 0; i < 8; i++) {
    dirs.push(dir)
    if (existsSync(join(dir, '.git'))) return dirs
    const parent = dirname(dir)
    if (parent === dir || parent === homedir()) break
    dir = parent
  }
  return [cwd]
}

async function readJson<T>(path: string): Promise<T | null> {
  const text = await readText(path)
  if (text === null) return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

// ---- Claude ----------------------------------------------------------------

/** Claude Code's own commands, as the agent reported them last. Static fallback until a session ran. */
let claudeBuiltins: Found[] = [
  { name: 'compact', description: 'Summarize the conversation so far to free up context', kind: 'command', source: 'builtin' },
  { name: 'context', description: 'Show what takes up the context window', kind: 'command', source: 'builtin' },
  { name: 'init', description: 'Write a CLAUDE.md with instructions for this codebase', kind: 'command', source: 'builtin' },
  { name: 'security-review', description: 'Security review of the pending changes on the current branch', kind: 'command', source: 'builtin' }
]


/** Claude Code ends descriptions with where the command comes from, e.g. "… (user)". */
const ORIGIN = /\s*\((user|project|local|plugin[^)]*|bundled|managed)\)$/

/** Commands reported by a running Claude agent (`supportedCommands()`), in our shape. */
export function fromReported(commands: ReportedCommand[]): Found[] {
  const found = commands
    .filter((c) => c.name && !c.name.startsWith('_'))
    .map((c): Found => {
      const description = c.description.replace(/\s+/g, ' ').trim()
      const origin = ORIGIN.exec(description)?.[1]
      const source: Found['source'] = c.builtin
        ? 'builtin'
        : origin === 'user'
          ? 'user'
          : origin === 'project' || origin === 'local'
            ? 'project'
            : origin?.startsWith('plugin')
              ? 'plugin'
              : 'other'
      return {
        name: c.name,
        description: description.replace(ORIGIN, '') || undefined,
        argumentHint: c.argumentHint || undefined,
        kind: 'command',
        source
      }
    })
  const builtins = found.filter((c) => c.source === 'builtin')
  if (builtins.length) claudeBuiltins = builtins
  return found
}

async function claudePlugins(configDir: string, project: string): Promise<Found[]> {
  const enabled: Record<string, boolean> = {}
  for (const file of [
    join(configDir, 'settings.json'),
    join(project, '.claude', 'settings.json'),
    join(project, '.claude', 'settings.local.json')
  ]) {
    Object.assign(enabled, (await readJson<{ enabledPlugins?: Record<string, boolean> }>(file))?.enabledPlugins ?? {})
  }
  type Install = { scope?: string; projectPath?: string; installPath?: string }
  const installed =
    (await readJson<{ plugins?: Record<string, Install[]> }>(join(configDir, 'plugins', 'installed_plugins.json')))?.plugins ?? {}
  const found: Found[] = []
  for (const [id, on] of Object.entries(enabled)) {
    if (!on) continue
    const installs = installed[id] ?? []
    const install =
      installs.find((i) => i.scope !== 'user' && i.projectPath === project) ?? installs.find((i) => i.scope === 'user')
    if (!install?.installPath) continue
    const prefix = `${id.split('@')[0]}:`
    found.push(...(await scanSkills(join(install.installPath, 'skills'), 'plugin', prefix)))
    found.push(...(await scanCommands(join(install.installPath, 'commands'), 'plugin', prefix)))
  }
  return found
}

async function claudeCommands(cwd: string, project: string, env: Record<string, string>): Promise<Found[]> {
  const configDir = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
  const lists = await Promise.all([
    ...projectDirs(cwd).flatMap((dir) => [
      scanSkills(join(dir, '.claude', 'skills'), 'project'),
      scanCommands(join(dir, '.claude', 'commands'), 'project')
    ]),
    scanSkills(join(configDir, 'skills'), 'user'),
    scanCommands(join(configDir, 'commands'), 'user'),
    claudePlugins(configDir, project)
  ])
  return [...claudeBuiltins, ...lists.flat()]
}

// ---- Codex -----------------------------------------------------------------

/**
 * The plugins of `$CODEX_HOME/config.toml` turned on, each in the newest version folder of
 * `plugins/cache/<marketplace>/<plugin>/<version>`: when Codex's own list cannot be read (an older Codex). It misses
 * the plugins installed from ChatGPT, which config.toml does not name.
 */
async function configPlugins(codexHome: string): Promise<Found[]> {
  const config = (await readText(join(codexHome, 'config.toml'))) ?? ''
  const found: Found[] = []
  for (const m of config.matchAll(/^\[plugins\."([^"@]+)@([^"]+)"\]([^[]*)/gm)) {
    if (!/^\s*enabled\s*=\s*true/m.test(m[3]) || OPENAI_BROWSER_PLUGINS.includes(`${m[1]}@${m[2]}`)) continue
    const versions = await subdirs(join(codexHome, 'plugins', 'cache', m[2], m[1]))
    const dated = await Promise.all(versions.map(async (v) => ({ v, t: (await stat(v).catch(() => null))?.mtimeMs ?? 0 })))
    const latest = dated.sort((a, b) => b.t - a.t)[0]?.v
    if (latest) found.push(...(await scanSkills(join(latest, 'skills'), 'plugin', `${m[1]}:`)))
  }
  return found
}

/** The skills of the plugins Codex has switched on, named `<plugin>:<skill>` as Codex names them, with the plugin's name and icon. */
async function codexPlugins(env: Record<string, string>): Promise<Found[]> {
  const listed = await installedCodexPlugins(env)
  if (listed.status === 'unreadable') return configPlugins(codexHomeOf(env))
  const lists = await Promise.all(
    listed.plugins.map(async ({ plugin, skillsDir }) => {
      if (!skillsDir) return []
      const app = { name: plugin.displayName, ...(plugin.icon && { icon: plugin.icon }) }
      return (await scanSkills(skillsDir, 'plugin', `${plugin.name}:`)).map((skill) => ({ ...skill, app }))
    })
  )
  return lists.flat()
}

async function codexCommands(cwd: string, env: Record<string, string>): Promise<Found[]> {
  const codexHome = codexHomeOf(env)
  const lists = await Promise.all([
    ...projectDirs(cwd).flatMap((dir) => [
      scanSkills(join(dir, '.agents', 'skills'), 'project'),
      scanSkills(join(dir, '.codex', 'skills'), 'project')
    ]),
    scanSkills(join(codexHome, 'skills'), 'user'),
    scanSkills(join(homedir(), '.agents', 'skills'), 'user'),
    codexPlugins(env)
  ])
  return lists.flat()
}

// ---- Copilot ---------------------------------------------------------------

async function copilotCommands(cwd: string, env: Record<string, string>): Promise<Found[]> {
  const copilotHome = env.COPILOT_HOME || join(homedir(), '.copilot')
  const plugins = join(copilotHome, 'installed-plugins')
  const pluginDirs = (await Promise.all((await subdirs(plugins)).map((marketplace) => subdirs(marketplace)))).flat()
  const lists = await Promise.all([
    ...projectDirs(cwd).flatMap((dir) => [
      scanSkills(join(dir, '.github', 'skills'), 'project'),
      scanSkills(join(dir, '.claude', 'skills'), 'project'),
      scanSkills(join(dir, '.agents', 'skills'), 'project')
    ]),
    scanSkills(join(copilotHome, 'skills'), 'user'),
    scanSkills(join(homedir(), '.agents', 'skills'), 'user'),
    ...pluginDirs.map((dir) => scanSkills(join(dir, 'skills'), 'plugin'))
  ])
  return lists.flat()
}

// ---- DeepSeek --------------------------------------------------------------

/** DeepSeek's own skill roots: the project's `.dsh/skills` and `.agents/skills`, `$DSH_HOME/skills`, `~/.agents/skills`. */
async function deepseekCommands(cwd: string, env: Record<string, string>): Promise<Found[]> {
  const lists = await Promise.all([
    ...projectDirs(cwd).flatMap((dir) => [scanSkills(join(dir, '.dsh', 'skills'), 'project'), scanSkills(join(dir, '.agents', 'skills'), 'project')]),
    scanSkills(join(deepseekHome(env), 'skills'), 'user'),
    scanSkills(join(homedir(), '.agents', 'skills'), 'user')
  ])
  return lists.flat()
}

function diskCommands(provider: ProviderId, cwd: string, project: string, env: Record<string, string>): Promise<Found[]> {
  switch (provider) {
    case 'claude':
      return claudeCommands(cwd, project, env)
    case 'codex':
      return codexCommands(cwd, env)
    case 'copilot':
      return copilotCommands(cwd, env)
    case 'deepseek':
      return deepseekCommands(cwd, env)
  }
}

// ---- entry -----------------------------------------------------------------

const cache = new Map<string, { at: number; commands: Promise<Found[]> }>()
const TTL = 15_000

/**
 * Everything the agent can run in this folder: what it reported itself (`live`, Claude
 * only, once it ran) first, then what is on disk. Disk results are cached briefly.
 */
export async function listCommands(
  provider: ProviderId,
  cwd: string,
  project: string,
  env: Record<string, string>,
  live?: Found[],
  /** Renshi's skills for the session, its apps' included: not for a chat without an agent, whose CLI gets none of them. */
  skills?: SkillSettings
): Promise<AgentCommand[]> {
  const key = `${provider}\0${cwd}`
  let entry = cache.get(key)
  if (!entry || Date.now() - entry.at > TTL) {
    const commands = diskCommands(provider, cwd, project, env).catch(() => [])
    entry = { at: Date.now(), commands }
    cache.set(key, entry)
  }
  const disk = await entry.commands
  // The app's skills (Settings → Skills), written into the `renshi` plugin when the agent starts: `/renshi:<name>` (a Claude
  // plugin), `$<name>` (Codex) or `/<name>` (Copilot, DeepSeek). None for a chat without a profile.
  const given = skills ? projectSkills(skills, project) : []
  const app: Found[] = given.map((s) => ({
    name: skillCommandName(provider, s.name, SKILLS_PLUGIN),
    description: s.description.trim() || undefined,
    kind: 'skill',
    source: 'project',
    ...(s.app && { app: { name: s.app.name, icon: s.app.icon } })
  }))
  // An app's skill has a colon here, whatever its folder or its file's name makes of it in the agent's own list.
  const hyphened = new Set(given.filter((s) => s.name.includes(':')).map((s) => skillCommandName(provider, skillFolder(s.name), SKILLS_PLUGIN)))
  const seen = new Map<string, Found>()
  for (const c of app) seen.set(c.name, c)
  // Disk entries know their source; the agent's own list adds what only it knows (MCP prompts, new builtins).
  for (const c of disk) if (!seen.has(c.name)) seen.set(c.name, c)
  for (const c of live ?? []) {
    if (hyphened.has(c.name)) continue
    const known = seen.get(c.name)
    seen.set(c.name, known ? { ...known, description: known.description ?? c.description } : c)
  }
  const prefix = COMMAND_PREFIX[provider]
  return [...seen.values()]
    .map((c) => ({ ...c, insert: `${prefix}${c.name} ` }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
