import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { SHARED_CONTEXT_DIR } from '../../shared/core/session-files'
import { skillsPlugin } from '../../features/skills/main'
import type { ChatConnector } from '../../features/apps/main'
import { chatProfile, isNoProfile } from '../../shared/profiles'
import type { ChatMeta, SessionMeta } from '../../shared/core/sessions'
import type { SessionContext } from '../../shared/core/context'
import { briefingFile, contextDir, contextSkills, contextVariables, chatBriefing, skillsPluginDir, variablesList, type FolderFacts } from './briefing'
import { getSettings } from '../settings'

/**
 * A session's context folder: `.context/sessions/<id>` of the folder it works in (`.context` itself for sessions from
 * before, see shared/core/session-files.ts). `.context` ignores itself in git; the session's part holds what the app gives
 * the agents of its chats:
 *   chat-<slot>.md the instructions appended to that chat's agent's system prompt (writeChatBriefing)
 *   env.md         the variables (secret values left out)
 *   downloads.md   the files the browsers downloaded, rewritten when one starts or ends (features/downloads)
 *   playwright/    Playwright MCP's snapshots, screenshots and logs (sessions/briefing.ts `playwrightOutputDir`)
 * Shared by every session in the folder, outside it in Renshi's data folder (`skillsPluginDir`, so no agent, browser tool
 * or project code can plant hooks or skills there): the `renshi` plugin, skills/ (the project's app skills,
 * `<name>/SKILL.md` with the project's values filled in) and `.claude-plugin/plugin.json`. Shared files are rewritten
 * at each agent start only when their content changed, so an agent starting in one chat (or session) never pulls
 * files from under another's running agent.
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

/** Writes the files every chat's agent shares, when they changed. Returns the plugin to load, when there are skills. */
export function writeSharedContext(meta: SessionMeta): { plugin?: string } {
  const shared = skillsPluginDir(meta)
  const dir = contextDir(meta)
  const settings = getSettings()
  const plugin = skillsPlugin(settings, meta.project)
  const variables = contextVariables(meta)
  const env = variables.length ? `# Variables\n\nSet in the agent's shell and the session's terminals.\n\n${variablesList(variables)}\n` : null
  const sharedHash = hashOf(plugin.files)
  if (written.get(shared) !== sharedHash) {
    // Skills are the app's: removed ones must not linger.
    rmSync(join(shared, 'skills'), { recursive: true, force: true })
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
  const envKey = `${dir}\0env`
  const envHash = hashOf(env)
  if (written.get(envKey) !== envHash) {
    ensureContextDir(meta)
    // The briefing of the chat-less days; chats write theirs as chat-<slot>.md.
    rmSync(join(dir, 'session.md'), { force: true })
    if (env) writeFileSync(join(dir, 'env.md'), env)
    else rmSync(join(dir, 'env.md'), { force: true })
    written.set(envKey, envHash)
  }
  return { plugin: plugin.hasSkills ? shared : undefined }
}

/**
 * Writes the chat's briefing (`chat-<slot>.md`, none when it is empty: "No profile" with nothing set up) and drops the
 * files of chats that no longer exist.
 */
export function writeChatBriefing(meta: SessionMeta, chat: ChatMeta, folder: FolderFacts, connectors: ChatConnector[]) {
  const dir = ensureContextDir(meta)
  const briefing = chatBriefing(meta, chat, folder, connectors)
  if (briefing) writeFileSync(join(dir, briefingFile(chat)), briefing)
  else rmSync(join(dir, briefingFile(chat)), { force: true })
  const keep = new Set(meta.chats.map(briefingFile))
  for (const name of listDir(dir)) if (/^chat-\d+\.md$/.test(name) && !keep.has(name)) rmSync(join(dir, name), { force: true })
}

/** Writes the folder for the chat's agent about to start. Returns the plugin to load, when there are skills. */
export function writeSessionContext(meta: SessionMeta, chat: ChatMeta, folder: FolderFacts, connectors: ChatConnector[]): { plugin?: string } {
  const result = writeSharedContext(meta)
  writeChatBriefing(meta, chat, folder, connectors)
  return result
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

/** What the chat's next agent start gives the agent, and what is in the session's folder now. */
export function sessionContext(meta: SessionMeta, chat: ChatMeta, folder: FolderFacts, connectors: ChatConnector[]): SessionContext {
  // "No profile" gets none of the app's skills, and its briefing leaves Renshi's own RENSHI_* variables out.
  const bare = isNoProfile(chatProfile(getSettings(), chat))
  const briefing = chatBriefing(meta, chat, folder, connectors)
  const own = contextDir(meta)
  const variables = contextVariables(meta)
  return {
    dir: own,
    briefing,
    variables: bare ? variables.filter((v) => v.source !== 'app') : variables,
    skills: bare ? [] : contextSkills(meta, chat),
    files: listFiles(own, meta.cwd)
  }
}
