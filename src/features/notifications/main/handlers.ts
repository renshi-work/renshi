import type { Handlers } from '../../../shared/ipc-contract'
import type { NotificationsCalls } from '../shared'
import type { NotificationCenter } from './center'

/**
 * Main's side of `window.api.notifications`. Two centers: the installed apps' (`center`) and the apps being built
 * (`previews`, their Notifications tab); a call goes to the one that holds what it names. `toOpen` hands over (once)
 * the notification a banner opened the window on.
 */
export function notificationsHandlers(center: NotificationCenter, previews: NotificationCenter, toOpen: () => string | null): Handlers<NotificationsCalls> {
  /** Each center with its own ids; how many they refused, together. */
  const both = async (ids: string[], run: (on: NotificationCenter, ids: string[]) => Promise<number>) => {
    const preview = ids.filter((id) => previews.has(id))
    const installed = ids.filter((id) => !previews.has(id))
    const refused = await Promise.all([installed.length ? run(center, installed) : 0, preview.length ? run(previews, preview) : 0])
    return refused[0] + refused[1]
  }
  return {
    state: () => center.state(),
    toOpen: () => toOpen(),
    mark: (ids, read) => both(ids, (on, some) => on.mark(some, read)),
    archive: (ids, archived) => both(ids, (on, some) => on.archive(some, archived)),
    delete: (ids) => both(ids, (on, some) => on.delete(some)),
    runAction: (ids, action, option) => both(ids, (on, some) => on.runAction(some, action, option)),
    check: (installation) => (previews.has(installation) ? previews : center).checkNow(installation),
    previewState: () => previews.state(),
    showBanner: (id) => (previews.has(id) ? previews : center).showBanner(id)
  }
}
