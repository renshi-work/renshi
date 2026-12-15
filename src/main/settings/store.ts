import { app } from 'electron'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { normalizeAgents, normalizeConnections, normalizeLoadout } from '../../features/agents/shared'
import { normalizeProfiles } from '../../shared/profiles'
import type { Settings } from '../../shared/app-settings'
import { isRecord, keepAside, readJson, writeJsonAtomic } from '../platform'
import { settingsFromFile } from './load'
import { hasLegacyProjectIdentities, historyFolderName, lastUseByProject } from '../../features/browsers/shared'

/**
 * settings.json: loading (the migrations of older files are in load.ts), saving and change listeners.
 * Private to src/main/settings/ (ESLint enforces it): everything else reads through `getSettings`
 * and writes through `applySettingsAction` (actions.ts), so the UI and the agent change settings
 * through the same code.
 */

export const settingsFile = () => join(app.getPath('userData'), 'settings.json')

/** When each project last browsed on an identity, from its history (read only when the identities' migration needs it). */
function identityLastUse(identity: string): Record<string, number> {
  try {
    return lastUseByProject(readFileSync(join(app.getPath('userData'), 'browser-history', historyFolderName(identity), 'visits.jsonl'), 'utf8'))
  } catch {
    return {}
  }
}

let current: Settings | null = null
const listeners = new Set<(settings: Settings) => void>()

export function getSettings(): Settings {
  if (!current) {
    // A file that will not parse is kept aside by readJson; one a migration throws on, here: never written over.
    const stored = readJson<Record<string, unknown> | null>(settingsFile(), { fallback: null, guard: isRecord })
    let migrated = false
    try {
      current = stored ? settingsFromFile(stored, identityLastUse) : structuredClone(DEFAULT_SETTINGS)
      migrated = !!stored && hasLegacyProjectIdentities(stored.projects)
    } catch (err) {
      keepAside(settingsFile(), err)
      current = structuredClone(DEFAULT_SETTINGS)
    }
    // The identities' migration read the browsing history, which changes from one launch to the next: saved once, so
    // the description it kept stays the same. A file that cannot be written is migrated again at the next launch.
    if (migrated) {
      try {
        writeJsonAtomic(settingsFile(), current, { space: 2 })
      } catch {
        // Kept in memory; the next change tries the file again.
      }
    }
  }
  return current
}

/** Shallow merge: nested objects (agents, projects, ...) are replaced as a whole. Only actions.ts calls it. */
export function writeSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  // An emptied model or effort goes back to the app's default.
  if (patch.agents) next.agents = normalizeAgents(next.agents)
  if (patch.connections) next.connections = normalizeConnections(next.connections)
  if (patch.loadout) next.loadout = normalizeLoadout(next.loadout, next.agents, next.defaultProvider)
  if (patch.profiles) next.profiles = normalizeProfiles(next.profiles)
  if (patch.defaultProfile !== undefined && !next.defaultProfile) next.defaultProfile = DEFAULT_SETTINGS.defaultProfile
  // Saved first: memory never claims what the disk does not have.
  writeJsonAtomic(settingsFile(), next, { space: 2 })
  current = next
  for (const l of listeners) l(next)
  return next
}

/** Writes settings.json when it does not exist yet (to open it in an editor). */
export function ensureSettingsFile() {
  if (!existsSync(settingsFile())) writeSettings({})
}

export function resetSettings(): Settings {
  rmSync(settingsFile(), { force: true })
  current = null
  const settings = getSettings()
  for (const l of listeners) l(settings)
  return settings
}

export function onSettingsChange(listener: (settings: Settings) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
