import { join } from 'node:path'
import { isRecord, readJson, writeJsonAtomic } from '../../../../main/platform'
import { userData } from '../electron'
import { appOfKey, previewHolderId, previewInstallation } from '../../shared'
import type { AppInstallation } from '../../shared'
import { getSettings } from '../host'

/** Which app each folder artifact is: the one it was installed as, or opened from (Edit with the agent). */
export interface ArtifactApp {
  app: string
  /**
   * The commit of the app (of its repository, or of its folder when it is not shared) this artifact started from or
   * went out as: one changed since has to be included first. "" when that is not known.
   */
  base?: string
  /** What the agent is including since "Include it with the agent"; the check that finds it in makes its commit the `base`. `ours`: our files' hashes then. */
  merging?: { base: string; ours: Record<string, string> }
  /** "What's new" as the agent wrote it, for the Publish dialog. */
  news?: string
  at: number
}

type Artifact = { sessionId: string; artifactId: string }

/** `<userData>/app-sources.json`, by the preview's holder id. Before apps were shared: the artifact, by app id. */
const file = () => join(userData(), 'app-sources.json')

/** A broken file is kept aside (json-file.ts), never written over: it holds the commits updates and merges start from. */
function load(): Record<string, ArtifactApp> {
  const guard = (v: unknown) => isRecord(v) && Object.values(v).every(isRecord)
  const stored = readJson<Record<string, ArtifactApp | Artifact>>(file(), { fallback: {}, guard })
  return Object.fromEntries(Object.entries(stored).map(([key, value]) => ('artifactId' in value ? [previewHolderId(value.sessionId, value.artifactId), { app: key, at: 0 }] : [key, value])))
}

const save = (all: Record<string, ArtifactApp>) => writeJsonAtomic(file(), all, { space: 2 })

export function artifactApp({ sessionId, artifactId }: Artifact): ArtifactApp | undefined {
  const found = load()[previewHolderId(sessionId, artifactId)]
  if (found) return found
  // Installed before app-sources.json: its installation knows.
  const installed = previewInstallation(getSettings(), { sessionId, artifactId })
  return installed && { app: installed.app, at: 0 }
}

export function setArtifactApp({ sessionId, artifactId }: Artifact, change: Partial<ArtifactApp> & { app: string }) {
  const all = load()
  const id = previewHolderId(sessionId, artifactId)
  save({ ...all, [id]: { ...all[id], at: Date.now(), ...change } })
}

/** The artifact an app was last edited in. */
export function artifactOfApp(appId: string): Artifact | undefined {
  const latest = Object.entries(load())
    .filter(([, a]) => a.app === appId)
    .sort(([, a], [, b]) => b.at - a.at)[0]
  const source = latest && appOfKey(latest[0])
  return source?.kind === 'artifact' ? { sessionId: source.sessionId, artifactId: source.artifactId } : undefined
}

/** Whether an artifact is the one its app was last edited in. */
export function isLastEdited(artifact: Artifact): boolean {
  const last = artifactOfApp(artifactApp(artifact)?.app ?? '')
  return !last || (last.sessionId === artifact.sessionId && last.artifactId === artifact.artifactId)
}

/**
 * An app has a new id (it was shared, or copied), at commit `base`: its artifacts follow. Those that were up to date
 * (`isCurrent`) go on from there; the others have to include it first.
 */
export async function moveArtifacts(from: string, to: string, base: string | undefined, isCurrent: (artifact: Artifact) => Promise<boolean>) {
  const current = new Set<string>()
  for (const [id, a] of Object.entries(load())) {
    const source = a.app === from && appOfKey(id)
    if (source && source.kind === 'artifact' && (await isCurrent(source))) current.add(id)
  }
  save(Object.fromEntries(Object.entries(load()).map(([id, a]) => [id, a.app === from ? { ...a, app: to, base: current.has(id) ? base : '', merging: undefined } : a])))
}

/**
 * The installed app a folder artifact that is no app's holds: the agent wrote its files itself (without edit_app), so
 * the user's change goes to that app rather than a second one. `owned`: the installed apps the user may change. The app
 * its package.json names; with no id, the only one of the same name. A copy of an app the user may not change stays a
 * new app.
 */
export function appOfFiles(manifest: { id?: string; name: string }, owned: { id: string; name: string }[]): string | undefined {
  if (manifest.id) return owned.find((a) => a.id === manifest.id)?.id
  const named = owned.filter((a) => a.name === manifest.name)
  return named.length === 1 ? named[0]!.id : undefined
}

/** The installations of the app a folder artifact is. */
export function installationsOf(artifact: Artifact): AppInstallation[] {
  const found = artifactApp(artifact)
  return found ? getSettings().apps.filter((a) => a.app === found.app) : []
}
