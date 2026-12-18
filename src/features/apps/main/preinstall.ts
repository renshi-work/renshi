import { appPlaces, appsToPreinstall, numberedAppName, undecidedApps, type UsageFacts } from '../shared'
import { createInstallation } from './apps'
import { applySettingsAction, getSettings } from './host'
import { includedApps } from './marketplace/marketplace'
import { appDir } from './sharing/folders'
import { installNameProblem } from './skills'

/**
 * At launch, installs the included apps marked `"preinstalled": true`, each once: for a new user, or for one who used
 * what the app took over (`appsToPreinstall`). `facts` is asked only when an app waits to be decided, so once. An app
 * that could not be installed is tried again at the next launch.
 */
export async function installPreinstalledApps(facts: () => UsageFacts): Promise<void> {
  const marked = includedApps().filter((a) => a.manifest.preinstalled)
  const undecided = undecidedApps(marked.map((a) => a.id), getSettings().preinstalledApps)
  if (!undecided.length) return
  const wanted = appsToPreinstall(undecided, getSettings().apps.map((a) => a.app), facts())
  const decided = undecided.filter((id) => !wanted.includes(id))
  for (const id of wanted) {
    const { manifest } = marked.find((a) => a.id === id)!
    const free = (name: string) => !installNameProblem(name, appDir(id))
    const name = free(manifest.name) ? manifest.name : numberedAppName(manifest.name, free, getSettings().apps.length)
    try {
      await createInstallation(id, { name, keys: {}, show: { place: appPlaces(manifest).includes('sessions') ? 'sessions' : 'sidebar' } })
      decided.push(id)
    } catch (err) {
      console.warn(`${manifest.name} could not be installed:`, err)
    }
  }
  if (decided.length) applySettingsAction({ type: 'app.preinstalled', apps: decided })
}
