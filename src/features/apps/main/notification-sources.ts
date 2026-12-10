import { appKey, keysComplete, previewSource, previewTabLink, refusedKeys, type AppSource } from '../shared'
import type { NotificationSourcesHost } from '../../notifications/main'
import { getSettings } from './host'
import { appServer } from './apps'
import { appManifest, holderManifest, installation, sourceHolder } from './keys/holders'
import { checkInstallationKeys } from './keys/keys'

/**
 * The installed apps as the notification center (features/notifications) sees them: what each one's background
 * check depends on, its server.ts, its key checks. The notifications never import the apps: they ask here.
 */
export const appNotificationSources: NotificationSourcesHost = {
  sources: () =>
    getSettings().apps.map((found) => {
      const refused = refusedKeys(found.keyChecks)[0]
      return {
        id: found.id,
        app: found.app,
        name: found.name,
        signature: JSON.stringify([found.app, found.updatedAt, found.keys, found.keyValues, refused]),
        ...(refused && { refusedKey: refused })
      }
    }),
  serverExports: (id, reload) => appServer({ kind: 'installation', installationId: id }, reload),
  appName: (app) => appManifest(app).name,
  keysSet: (id) => {
    const found = installation(id)
    return !!found && keysComplete(appManifest(found.app).keys ?? [], found.keys)
  },
  checkKeys: (id) => checkInstallationKeys(id)
}

// ---- apps being built: their Notifications tab -------------------------------------------------------------

/** A preview the previews' center follows: looked at (its tab shows), and what makes it read its server.ts again. */
interface WatchedPreview {
  /** The artifact's version the tab last saw: a file the agent changed reads the app again. */
  version: string
  /** Its Notifications tab shows: checked at once, then at the app's pace. */
  showing: boolean
  /** Bumped by check_app: the code it just built is read again. */
  checked: number
}

const previews = new Map<string, WatchedPreview>()
const previewListeners = new Set<() => void>()
const previewsChanged = () => previewListeners.forEach((l) => l())

/** The previews' center hears of a preview opened, shown, hidden or changed. */
export const onPreviewSourcesChange = (listener: () => void) => void previewListeners.add(listener)

/**
 * A preview's pane is up (`version`, `showing` its Notifications tab), or gone (null). Its list stays in memory while
 * Renshi runs: back on the tab, the last list shows at once.
 */
export function watchPreviewNotifications(holderId: string, version: string | null, showing: boolean) {
  if (!previewSource(holderId)) return
  const known = previews.get(holderId)
  previews.set(holderId, { checked: known?.checked ?? 0, version: version ?? known?.version ?? '', showing: version !== null && showing })
  previewsChanged()
}

/** check_app: the preview is followed (shown or not) and its server.ts read again. */
export function touchPreviewNotifications(holderId: string) {
  const known = previews.get(holderId)
  previews.set(holderId, { version: known?.version ?? '', showing: known?.showing ?? false, checked: (known?.checked ?? 0) + 1 })
  previewsChanged()
}

/** The keys a preview runs with: its own, or the installation's it runs as. */
const previewHolder = (id: string) => {
  const source = previewSource(id)
  return source && sourceHolder(source)
}

/**
 * The apps being built as the previews' center sees them. Each preview is its own app there (its holder id is both
 * the installation and the app), so two previews of one app never share a list or an Alerts tab.
 */
export const previewNotificationSources: NotificationSourcesHost = {
  sources: () =>
    [...previews].map(([id, watched]) => {
      const found = previewHolder(id)
      const refused = refusedKeys(found?.keyChecks)[0]
      return {
        id,
        app: id,
        name: id,
        signature: JSON.stringify([watched.version, watched.checked, found?.id, found?.keys, found?.keyValues, refused]),
        paused: !watched.showing,
        ...(refused && { refusedKey: refused })
      }
    }),
  serverExports: (id, reload) => appServer(previewSource(id)!, reload),
  appName: (id) => holderManifest(id)?.name ?? 'The app',
  keysSet: (id) => {
    const found = previewHolder(id)
    return keysComplete(holderManifest(id)?.keys ?? [], found?.keys)
  },
  // An installation's keys are checked again; a preview's are checked by check_app before it checks the app.
  checkKeys: async (id) => {
    const found = previewHolder(id)
    if (found?.installation) await checkInstallationKeys(found.id)
  }
}

/** Each preview's Alerts tab, as the previews' center reads its settings (by holder id). */
export const previewAlertSettings = () =>
  Object.fromEntries(Object.entries(getSettings().appPreviews ?? {}).flatMap(([id, preview]) => (preview.alerts ? [[id, preview.alerts]] : [])))

let previewCheck: (holderId: string) => Promise<string[]> = async () => []

/** The previews' center's `tryCheck`, given by core once both are made (src/main/index.ts). */
export const setPreviewNotificationCheck = (check: typeof previewCheck) => (previewCheck = check)

/** check_app: the preview's notifications read again and checked once: lines for the agent, none when it reports nothing. */
export async function previewNotificationLines(source: Extract<AppSource, { kind: 'artifact' }>): Promise<string[]> {
  const id = appKey(source)
  touchPreviewNotifications(id)
  const lines = await previewCheck(id)
  if (!lines.length || !lines[0].startsWith('The background check works')) return lines
  return [...lines, `The user sees them in the app's Notifications tab: link it in your answer as [Notifications](${previewTabLink(source, 'notifications')}).`]
}
