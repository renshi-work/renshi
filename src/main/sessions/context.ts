import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { SHARED_CONTEXT_DIR } from '../../shared/core/session-files'
import { skillsPlugin } from '../../features/skills/main'
import type { ChatMeta, SessionMeta } from '../../shared/core/sessions'
import type { ContextChange, SessionContext } from '../../shared/core/context'
import { briefingFile, contextDir, contextVariables, skillsPluginDir, variablesList } from './briefing'
import { briefingText, factsOf, type Briefing } from './briefing-changes'
import { sessionSkills } from './skills'

/**
 * A session's context folder: `.context/sessions/<id>` of the folder it works in (`.context` itself for sessions from
 * before, see shared/core/session-files.ts). `.context` ignores itself in git; the session's part holds what the app gives
 * the agents of its chats:
 *   chat-<slot>.md what that chat's agent knows: its briefing, with what it was told since (writeChatBriefing)
 *   env.md         the variables (secret values left out), rewritten when they change (writeVariables)
 *   downloads.md   the files the browsers downloaded, rewritten when one starts or ends (features/downloads)
 *   playwright/    Playwright MCP's snapshots, screenshots and logs (sessions/briefing.ts `playwrightOutputDir`)
 * Shared by every session in the folder (but one building an app with skills, which has its own), outside it in Renshi's data folder (`skillsPluginDir`, so no agent, browser tool
 * or project code can plant hooks or skills there): the `renshi` plugin, skills/ (the project's skills,
 * `<name>/SKILL.md` with the project's values filled in; plain/ for the agents that take no colon in a name) and `.claude-plugin/plugin.json`. It is rewritten at an agent's
 * start only, and only when its content changed, so an agent starting in one chat (or session) never pulls files from
 * under another's running agent.
 * Anything else in `.context` (notes, plans) belongs to the user and the agents and is left alone.
 */

/** Creates the session's context folder, with `.context` ignoring itself in git. Returns the folder. */
function ensureContextDir(meta: SessionMeta): string {
  const top = join(meta.cwd, SHARED_CONTEXT_DIR)
  mkdirSync(top, { recursive: true })
  writeFileSync(join(top, '.gitignore'), '*\n')
  const dir = contextDir(meta)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** What the `renshi` plugin was made of when it lived at the top of `.context` (no longer loaded). */
const LEGACY_PLUGIN = ['skills', '.claude-plugin']

/** The hash of what `writeSharedContext` last wrote, by folder. */
const written = new Map<string, string>()

const hashOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

/** Writes the files every chat's agent shares, when they changed, for an agent about to start. Returns the plugin to load, when there are skills. */
export function writeSharedContext(meta: SessionMeta): { plugin?: string } {
  const shared = skillsPluginDir(meta)
  const plugin = skillsPlugin(sessionSkills(meta), meta.project)
  const sharedHash = hashOf(plugin.files)
  if (written.get(shared) !== sharedHash) {
    // Skills are the app's: removed ones must not linger.
    for (const name of ['skills', 'plain']) rmSync(join(shared, name), { recursive: true, force: true })
    for (const [file, content] of Object.entries(plugin.files)) {
      const path = join(shared, ...file.split('/'))
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, content)
    }
    written.set(shared, sharedHash)
  }
  // Earlier versions wrote the plugin into the working folder: removed once, so no agent reads those skills again.
  const legacy = join(meta.cwd, SHARED_CONTEXT_DIR)
  if (!written.has(legacy)) {
    for (const name of LEGACY_PLUGIN) rmSync(join(legacy, name), { recursive: true, force: true })
    written.set(legacy, '')
  }
  writeVariables(meta)
  return { plugin: plugin.hasSkills ? shared : undefined }
}

/** Writes `env.md` (none without variables) when it changed. Alone, so a running agent told of a variable finds it there and keeps its skills. */
export function writeVariables(meta: SessionMeta) {
  const dir = contextDir(meta)
  const variables = contextVariables(meta)
  const env = variables.length ? `# Variables\n\nSet in the agent's shell and the session's terminals.\n\n${variablesList(variables)}\n` : null
  const envKey = `${dir}\0env`
  const envHash = hashOf(env)
  if (written.get(envKey) === envHash) return
  ensureContextDir(meta)
  // The briefing of the chat-less days; chats write theirs as chat-<slot>.md.
  rmSync(join(dir, 'session.md'), { force: true })
  if (env) writeFileSync(join(dir, 'env.md'), env)
  else rmSync(join(dir, 'env.md'), { force: true })
  written.set(envKey, envHash)
}

/**
 * Writes what the chat's agent knows (`chat-<slot>.md`, none when it is empty: "No profile" with nothing set up) and
 * drops the files of chats that no longer exist.
 */
export function writeChatBriefing(meta: SessionMeta, chat: ChatMeta, briefing: string) {
  const dir = ensureContextDir(meta)
  if (briefing) writeFileSync(join(dir, briefingFile(chat)), briefing)
  else rmSync(join(dir, briefingFile(chat)), { force: true })
  const keep = new Set(meta.chats.map(briefingFile))
  for (const name of listDir(dir)) if (/^chat-\d+\.md$/.test(name) && !keep.has(name)) rmSync(join(dir, name), { force: true })
}

function listDir(dir: string): string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

/** Writes a file of the session's context folder (a feature's index, like downloads.md), or removes it (`null`). */
export function writeContextFile(meta: SessionMeta, name: string, content: string | null) {
  const file = join(contextDir(meta), name)
  if (content === null) return rmSync(file, { force: true })
  ensureContextDir(meta)
  writeFileSync(file, content)
}

/**
 * Files under `dir`, relative to `root` with forward slashes on every OS, skipping, in `.context` itself, its
 * .gitignore, the other sessions' folders and what is left of the plugin of earlier versions.
 */
function listFiles(dir: string, root: string): string[] {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const top = dir === join(root, SHARED_CONTEXT_DIR)
  return entries
    .filter((e) => !(top && (e.name === '.gitignore' || e.name === 'sessions' || LEGACY_PLUGIN.includes(e.name))))
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((e) => (e.isDirectory() ? listFiles(join(dir, e.name), root) : [relative(root, join(dir, e.name)).split(sep).join('/')]))
}

/**
 * What the chat's agent knows (`known`, docs/adr/0010), what goes with its next message (`pending`), and what is in the
 * session's folder now. The variables and skills are those it knows of, so one set since shows as pending, not as known.
 */
export function sessionContext(meta: SessionMeta, chat: ChatMeta, known: Briefing, { started, pending }: { started: boolean; pending: ContextChange[] }): SessionContext {
  const dir = contextDir(meta)
  return {
    dir,
    briefing: briefingText(known),
    variables: factsOf(known, 'variables')?.variables ?? [],
    skills: (factsOf(known, 'skills')?.skills ?? []).map(({ id, name, description, invoke, missing }) => ({ id, name, description, invoke, missing })),
    files: listFiles(dir, meta.cwd),
    started,
    pending
  }
}
