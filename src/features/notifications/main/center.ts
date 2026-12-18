import { AsyncLocalStorage } from 'node:async_hooks'
import type { ServerNotifications } from '@renshi/app-sdk'
import {
  effectiveAlerts,
  type AppNotification,
  type NotificationApp,
  type NotificationSettings,
  type NotificationSound,
  type NotificationsState,
  type NotificationTrouble
} from '../shared'
import { isRecord, readJson, writeJsonAtomic } from '../../../main/platform'
import { appBackground, reportsNotifications, type AppBackground, type SentNotification } from './background'
import { errorMessage } from '../../../shared/core/errors'
import { untrusted } from '../../../shared/core/untrusted'

/**
 * The notification center's main side: runs each installed app's background check while Renshi is open (on macOS
 * with the window closed too), keeps the list (`<userData>/notifications.json`), tells the app's service what
 * the user did with one, and raises banners and sounds where the user turned them on (shared/notifications.ts).
 * The apps are reached only through `NotificationSourcesHost`: this feature never imports their code.
 */

/** One older than this is no news: it came into its app's list because newer ones left it. */
const NEWS_AGE = 24 * 3600_000
/** Ones that no list holds (`notifications.send`) leave after this, read or not. */
const SENT_AGE = 30 * 24 * 3600_000
/** At most this many per installation are kept, the newest: an app that sends at every check cannot grow the file without end. */
const PER_INSTALLATION = 200
/** Archived ones are kept apart: at most this many per installation, the newest, whatever the live ones. */
const ARCHIVED_PER_INSTALLATION = 500
const CHECK_TIMEOUT = 30_000
/** Failed checks in a row before the list is said to be out of date, and checks slow down. */
const FAILURES = 3
const SLOWEST = 15 * 60_000
const BANNERS_PER_CHECK = 3

/** An installed app that may notify, as the apps describe it. */
export interface NotificationSource {
  /** The installation's id. */
  id: string
  /** Its app's id (`vqa/linear`). */
  app: string
  /** The installation's name (for the logs). */
  name: string
  /** Changes whenever what its check depends on changes (the app's files, its keys): its server.ts is loaded again. */
  signature: string
  /** The key its service refuses (by the app's own check of its keys): its checks wait for another one. */
  refusedKey?: string
  /** Nobody looks at it (a preview whose Notifications tab is hidden): loaded, never checked by itself. */
  paused?: boolean
}

/** What the notifications need of the apps (features/apps' main side implements it). */
export interface NotificationSourcesHost {
  /** The installations now (asked often: from the settings alone, no file read). */
  sources(): NotificationSource[]
  /** The installation's server.ts exports (loaded again with `reload`); undefined when it has none. */
  serverExports(installationId: string, reload: boolean): Promise<Record<string, unknown> | undefined>
  /** The app's name, from its manifest. */
  appName(app: string): string
  /** Every key its app asks for is saved: without them there is nothing to ask its service. */
  keysSet(installationId: string): boolean
  /** The app's own check of its keys, after a failed check: refused, or only unreachable? `sources()` then says. */
  checkKeys(installationId: string): Promise<unknown>
}

/** What the notification center needs of the app. */
export interface NotificationCenterHost {
  /** The list's file (`<userData>/notifications.json`); none for the previews' center, which keeps its lists in memory. */
  file?(): string
  /**
   * The previews' center (apps being built, their Notifications tab): lists in memory, no banner or sound from a
   * check, a failed check is trouble at once with its error, and the state says which are being checked.
   */
  preview?: true
  sources: NotificationSourcesHost
  settings(): { notifications: NotificationSettings; notificationSound: NotificationSound }
  /** Calls back after any change of the settings (an installation, its keys, what an app may do). */
  onSettingsChange(listener: () => void): void
  /** Calls back when the computer wakes up: every app checks then. */
  onResume(listener: () => void): void
  /** Renshi is in front: the count is there to see, no banner. */
  focused(): boolean
  /** Shows the computer's own banner, `onClick` when it is clicked; false when the computer has none. */
  banner(title: string, body: string, onClick: () => void): boolean
  playSound(sound: NotificationSound): void
  /** The list or its trouble changed: the renderer is told. */
  changed(state: NotificationsState): void
  /** Brings Renshi up (its window may be closed) on a notification. */
  open(id: string): void
}

/** `notifications` of `@renshi/server`, as an app's server.ts gets it (@renshi/app-sdk). */
export type { ServerNotifications }

export interface NotificationCenter {
  /** Loads the list, follows the installed apps and starts their checks. */
  start(): void
  state(): NotificationsState
  /** "Try again". */
  checkNow(installationId: string): Promise<void>
  /** It holds this notification, or this installation (a preview's holder id) is one of its sources. */
  has(id: string): boolean
  /** The computer's banner for one, now, even with Renshi in front; its sound when its kind's Sound is on. False when the computer has none. */
  showBanner(id: string): boolean
  /** check_app: the sources read again, then one check of this one, for the agent. Lines; none when it reports nothing. */
  tryCheck(installationId: string): Promise<string[]>
  /** Each one changes here at once, then in its service; those it refuses are put back. Resolve with how many. */
  mark(ids: string[], read: boolean): Promise<number>
  /** Archive: read here and in the service (only what was unread). Unarchive: back to the live list, read, no service told. */
  archive(ids: string[], archived: boolean): Promise<number>
  delete(ids: string[]): Promise<number>
  runAction(ids: string[], actionId: string, option?: string): Promise<number>
  /** `notifications` of `@renshi/server` for an installation; a preview's (none) only collects, for `tryBackground`. */
  serverNotifications(installationId: string | undefined): ServerNotifications
}

interface Stored extends AppNotification {
  data?: unknown
  /** Sent on its own (`notifications.send`): the app's next list does not remove it. */
  sent?: true
  /** The app cannot tell its service what is read, so the user's word stays. */
  readHere?: true
  /** Unarchived by the user: back in Inbox, and the app's next list does not remove it. */
  kept?: true
  /** A frozen copy of an archived one, re-keyed (`<id>~<at>`) when newer activity came under its id: never told to the service. */
  of?: string
}

/** Kept by Renshi whatever the app's next list says. */
const survives = (n: Stored) => !!(n.sent || n.archived || n.kept || n.of)

interface List {
  items: Stored[]
  /** When each installation first checked. */
  since: Record<string, number>
  /** Deleted here by the user when the app cannot delete them in its service, with their date: newer ones come back. */
  dismissed: Record<string, number>
}

interface Watch {
  /** What made it load: the app's files, its keys. */
  signature: string
  background?: AppBackground
  timer?: NodeJS.Timeout
  failures: number
  checkedAt?: number
  /** The first check since Renshi started catches up without a noise. */
  caughtUp: boolean
  checking?: Promise<void>
  /** Its server.ts being read (`follow`): `tryCheck` waits for it. */
  loading?: Promise<void>
  /** The last check's error, until one works. */
  error?: string
  paused?: boolean
}

/** The check `notifications.sync` is called from (one store for the process: an app's check, or `tryBackground`'s). */
const run = new AsyncLocalStorage<{ startedAt: number; quiet: boolean; stopped: boolean }>()

export function createNotificationCenter(host: NotificationCenterHost): NotificationCenter {
  let list: List = { items: [], since: {}, dismissed: {} }
  const watches = new Map<string, Watch>()
  /** What the user changed, by notification: until its service took it (Infinity), then since when. An older list does not undo it. */
  const settled = new Map<string, number>()
  const source = (id: string) => host.sources.sources().find((s) => s.id === id)
  /** Failed checks in a row before the list says so: a preview says it at once, with the error. */
  const troubleAfter = host.preview ? 1 : FAILURES

  // ---- the list --------------------------------------------------------------------------------------

  function load() {
    if (!host.file) return
    // A broken file is kept aside (json-file.ts); the services' lists come back with the next checks.
    const guard = (v: unknown) =>
      isRecord(v) && (v.items === undefined || Array.isArray(v.items)) && (v.since === undefined || isRecord(v.since)) && (v.dismissed === undefined || isRecord(v.dismissed))
    const stored = readJson<Partial<List>>(host.file(), { fallback: {}, guard })
    list = { items: stored.items ?? [], since: stored.since ?? {}, dismissed: stored.dismissed ?? {} }
  }

  /**
   * Newest first; sent ones past their age leave (not archived ones), and each installation keeps its newest
   * `PER_INSTALLATION` live ones and, apart, its newest `ARCHIVED_PER_INSTALLATION` archived ones.
   */
  function prune() {
    const old = Date.now() - SENT_AGE
    const kept = new Map<string, number>()
    list.items = list.items
      .filter((n) => n.archived || !n.sent || n.at > old)
      .sort((a, b) => b.at - a.at)
      .filter((n) => {
        const bucket = `${n.installation}${n.archived ? '\0archived' : ''}`
        const count = (kept.get(bucket) ?? 0) + 1
        kept.set(bucket, count)
        return count <= (n.archived ? ARCHIVED_PER_INSTALLATION : PER_INSTALLATION)
      })
  }

  /**
   * An archived one that newer activity came for keeps its state under another id, the live one takes its own. Its
   * date may repeat (a service's row can fall back to an older date, and be archived again): a taken id gets a number.
   */
  function rekeyed(n: Stored, taken: (id: string) => boolean): Stored {
    let id = `${n.id}~${n.at}`
    for (let i = 2; taken(id); i++) id = `${n.id}~${n.at}~${i}`
    return { ...n, id, of: n.id }
  }

  function changed() {
    prune()
    if (host.file) writeJsonAtomic(host.file(), list)
    host.changed(state())
  }

  /** What one installation holds in the list, to tell whether a check changed anything. */
  const snapshot = (installationId: string) =>
    JSON.stringify([
      list.items.filter((n) => n.installation === installationId).sort((a, b) => b.at - a.at || a.id.localeCompare(b.id)),
      list.since[installationId],
      Object.entries(list.dismissed).filter(([id]) => id.startsWith(`${installationId}:`))
    ])

  const appOf = (n: AppNotification): NotificationApp | undefined => watches.get(n.installation)?.background?.app
  const kindOf = (n: AppNotification) => appOf(n)?.kinds.find((k) => k.id === n.kind)

  function state(): NotificationsState {
    const settings = host.settings().notifications
    const apps = new Map<string, NotificationApp>()
    const trouble: NotificationTrouble[] = []
    for (const [id, watch] of watches) {
      const found = source(id)
      if (!found || !watch.background) continue
      apps.set(found.app, watch.background.app)
      const about = { installation: id, app: found.app, ...(watch.checkedAt && { checkedAt: watch.checkedAt }) }
      if (found.refusedKey) trouble.push({ ...about, kind: 'refused', key: found.refusedKey })
      else if (watch.failures >= troubleAfter) trouble.push({ ...about, kind: 'unreachable', ...(host.preview && watch.error && { error: watch.error }) })
    }
    return {
      ...(host.preview && { checking: [...watches].filter(([, w]) => w.checking).map(([id]) => id) }),
      items: list.items
        .filter((n) => effectiveAlerts(settings, n.app, kindOf(n)).list)
        .map(({ data: _data, sent: _sent, readHere: _here, kept: _kept, of: _of, ...n }) => n),
      apps: [...apps.values()],
      trouble
    }
  }

  function stored(found: NotificationSource, n: SentNotification): Stored {
    if (!n || typeof n.id !== 'string' || typeof n.title !== 'string') throw new Error('A notification needs an id and a title.')
    const at = n.at == null ? Date.now() : new Date(n.at).getTime()
    if (Number.isNaN(at)) throw new Error(`The notification "${n.title}" has an \`at\` that is not a date.`)
    // What the app gave crosses to the screen and the file as JSON.
    return JSON.parse(
      JSON.stringify({
        id: `${found.id}:${n.id}`,
        installation: found.id,
        app: found.app,
        kind: String(n.kind ?? ''),
        title: n.title,
        text: String(n.text ?? ''),
        key: n.key,
        page: n.page,
        url: n.url,
        item: n.item,
        at,
        read: n.read === true,
        data: n.data
      })
    ) as Stored
  }

  /** The app's current list: what is new arrives, what changed follows, what is gone leaves. */
  function sync(installationId: string, sent: SentNotification[]) {
    const found = source(installationId)
    if (!found) return
    if (!Array.isArray(sent)) throw new Error('notifications.sync takes the list of notifications.')
    const check = run.getStore()
    const startedAt = check?.startedAt ?? Date.now()
    const was = snapshot(found.id)
    // What the user changed before this check started is settled for it, and for every later one.
    for (const [id, at] of settled) if (id.startsWith(`${found.id}:`) && at < startedAt) settled.delete(id)
    const first = !list.since[found.id]
    list.since[found.id] ??= Date.now()
    const before = new Map(list.items.filter((n) => n.installation === found.id).map((n) => [n.id, n]))
    // Several about the same thing are one row: the latest.
    const incoming = new Map<string, Stored>()
    for (const one of sent) {
      const n = stored(found, one)
      if ((incoming.get(n.id)?.at ?? -1) < n.at) incoming.set(n.id, n)
    }
    // Sent, archived, unarchived ones and frozen copies stay when the list no longer holds them.
    const next: Stored[] = [...before.values()].filter((n) => survives(n) && !incoming.has(n.id))
    const arrived: Stored[] = []
    for (const n of incoming.values()) {
      let known = before.get(n.id)
      const busy = (settled.get(n.id) ?? 0) >= startedAt
      if (busy) {
        if (known) next.push(known)
        continue
      }
      if (known?.archived) {
        // An archived one stays as it was; newer activity is a new notification beside it.
        if (n.at <= known.at) {
          next.push(known)
          continue
        }
        next.push(rekeyed(known, (id) => before.has(id) || next.some((other) => other.id === id)))
        known = undefined
      } else if (!known && n.at <= (list.dismissed[n.id] ?? 0)) continue
      const news = !known || n.at > known.at
      const updated = known?.readHere && !news ? { ...n, read: known.read, readHere: true as const } : n
      next.push(known?.kept ? { ...updated, kept: true } : updated)
      if (news && !n.read && n.at > Date.now() - NEWS_AGE) arrived.push(n)
    }
    // Changed here while this list was being fetched without it: what the user did stands.
    for (const n of before.values()) if (!incoming.has(n.id) && !survives(n) && settled.get(n.id) === Infinity) next.push(n)
    for (const id of Object.keys(list.dismissed)) if (id.startsWith(`${found.id}:`) && !incoming.has(id)) delete list.dismissed[id]
    list.items = [...list.items.filter((n) => n.installation !== found.id), ...next]
    prune()
    // Every minute per app: the file and the screen only hear of a list that changed.
    if (snapshot(found.id) !== was) changed()
    if (!first && !check?.quiet) alert(arrived)
  }

  /** One notification on its own, for something that happens and has no list to be read from again. */
  function send(installationId: string, one: SentNotification) {
    const found = source(installationId)
    if (!found) return
    const n: Stored = { ...stored(found, one), sent: true }
    const known = list.items.find((other) => other.id === n.id)
    if (known?.archived && n.at <= known.at) return
    const kept = known?.archived ? [rekeyed(known, (id) => list.items.some((other) => other.id === id))] : []
    list.items = [...list.items.filter((other) => other.id !== n.id), ...kept, n]
    changed()
    if (!n.read && !run.getStore()?.quiet) alert([n])
  }

  // ---- banners and sounds -----------------------------------------------------------------------------

  function alert(arrived: Stored[]) {
    if (host.preview) return
    const settings = host.settings()
    const alerts = arrived.map((n) => ({ n, ...effectiveAlerts(settings.notifications, n.app, kindOf(n)) }))
    if (alerts.some((a) => a.sound)) host.playSound(settings.notificationSound)
    // With Renshi in front, the count is there to see.
    if (host.focused()) return
    for (const { n } of alerts.filter((a) => a.banner).slice(0, BANNERS_PER_CHECK)) {
      if (!host.banner([n.key, n.title].filter(Boolean).join(' '), n.text, () => host.open(n.id))) return
    }
  }

  // ---- background checks ------------------------------------------------------------------------------

  async function check(id: string): Promise<void> {
    const watch = watches.get(id)
    const work = watch?.background?.run
    if (!watch || !work) return
    // One at a time.
    if (watch.checking) return watch.checking
    clearTimeout(watch.timer)
    const context = { startedAt: Date.now(), quiet: !watch.caughtUp, stopped: false }
    let late: NodeJS.Timeout | undefined
    watch.checking = (async () => {
      try {
        await Promise.race([
          run.run(context, async () => work()),
          new Promise((_, reject) => (late = setTimeout(() => reject(new Error('Took over 30 seconds.')), CHECK_TIMEOUT)))
        ])
        watch.failures = 0
        watch.error = undefined
        watch.checkedAt = Date.now()
        watch.caughtUp = true
      } catch (err) {
        context.stopped = true
        watch.failures++
        watch.error = errorMessage(err)
        console.warn(`Background check of ${source(id)?.name ?? id}:`, err)
        // Refused, or unreachable? The app's own check of its key says.
        if (watch.failures === 1 || watch.failures === FAILURES) await host.sources.checkKeys(id).catch(() => {})
      } finally {
        clearTimeout(late)
        watch.checking = undefined
      }
      // Uninstalled or loaded again meanwhile.
      if (watches.get(id) !== watch) return
      schedule(id, watch)
      host.changed(state())
    })()
    // A preview's Refresh turns into a spinner.
    if (host.preview) host.changed(state())
    return watch.checking
  }

  function schedule(id: string, watch: Watch) {
    const every = watch.background?.every
    const found = source(id)
    // A refused key waits for another one; nobody looks at a paused one.
    if (!every || !found || found.refusedKey || found.paused) return
    const slower = watch.failures >= FAILURES ? 2 ** (watch.failures - FAILURES + 1) : 1
    watch.timer = setTimeout(() => void check(id), Math.max(every, Math.min(every * slower, SLOWEST)))
  }

  /** Follows the installed apps: a new one, an updated one or a new key checks at once; an uninstalled one's list goes. */
  async function follow() {
    const installed = host.sources.sources()
    const ids = new Set(installed.map((a) => a.id))
    for (const [id, watch] of watches) {
      if (ids.has(id)) continue
      clearTimeout(watch.timer)
      watches.delete(id)
    }
    if (list.items.some((n) => !ids.has(n.installation)) || Object.keys(list.since).some((id) => !ids.has(id))) {
      list.items = list.items.filter((n) => ids.has(n.installation))
      for (const id of Object.keys(list.since)) if (!ids.has(id)) delete list.since[id]
      changed()
    }
    for (const found of installed) {
      const known = watches.get(found.id)
      if (known?.signature === found.signature) {
        // Looked at again (a preview's tab shows): checked now; hidden, its checks stop.
        if (!!known.paused !== !!found.paused) {
          known.paused = found.paused
          if (found.paused) clearTimeout(known.timer)
          else if (known.background && !found.refusedKey && host.sources.keysSet(found.id)) void check(found.id)
        }
        continue
      }
      clearTimeout(known?.timer)
      const watch: Watch = {
        signature: found.signature,
        failures: 0,
        caughtUp: known?.caughtUp ?? false,
        checkedAt: known?.checkedAt,
        background: known?.background,
        paused: found.paused
      }
      watches.set(found.id, watch)
      watch.loading = (async () => {
        try {
          const exports = await host.sources.serverExports(found.id, known?.signature !== undefined)
          if (watches.get(found.id) !== watch) return
          watch.background = exports && reportsNotifications(exports) ? appBackground(found.app, host.sources.appName(found.app), exports) : undefined
          host.changed(state())
          // Without its key there is nothing to ask its service; a paused one waits to be looked at.
          if (!found.refusedKey && !found.paused && host.sources.keysSet(found.id)) void check(found.id)
        } catch (err) {
          watch.error = errorMessage(err)
          console.warn(`Notifications of ${found.name}:`, err)
        }
      })()
      await watch.loading
    }
  }

  function start() {
    load()
    let before = ''
    const onSources = () => {
      const now = JSON.stringify(host.sources.sources().map((s) => [s.id, s.signature, !!s.paused]))
      if (now !== before) {
        before = now
        void follow()
      }
    }
    onSources()
    let alerts = JSON.stringify(host.settings().notifications.apps)
    host.onSettingsChange(() => {
      onSources()
      // A kind shown or hidden.
      if (alerts === (alerts = JSON.stringify(host.settings().notifications.apps))) return
      host.changed(state())
    })
    host.onResume(() => watches.forEach((watch, id) => watch.paused || void check(id)))
  }

  // ---- what the user does ------------------------------------------------------------------------------

  /** What server.ts gets back. */
  const given = ({ installation: from, app: _app, readHere: _here, sent: _sent, archived: _archived, kept: _kept, of: _of, id, ...n }: Stored): SentNotification => ({
    ...n,
    id: id.slice(from.length + 1)
  })
  /** The ids archived or not: an archived one is always read, and nothing of its app acts on it. */
  const whichAre = (ids: string[], archived: boolean) => {
    const found = new Set(list.items.filter((n) => !!n.archived === archived).map((n) => n.id))
    return ids.filter((id) => found.has(id))
  }

  /** Changes some here at once, then in their service; those it refuses are put back. Returns how many. */
  async function change(ids: string[], apply: (n: Stored) => Stored | null, tell: (n: Stored, background: AppBackground | undefined) => unknown): Promise<number> {
    const wanted = new Set(ids)
    const targets = list.items.filter((n) => wanted.has(n.id))
    if (!targets.length) return 0
    for (const n of targets) settled.set(n.id, Infinity)
    list.items = list.items.flatMap((n) => (wanted.has(n.id) ? (apply(n) ?? []) : n))
    changed()
    let failed = 0
    const queue = [...targets]
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        for (let n = queue.shift(); n; n = queue.shift()) {
          try {
            await tell(n, watches.get(n.installation)?.background)
          } catch (err) {
            console.warn(`Notification "${n.title}":`, err)
            failed++
            const back = n
            list.items = [...list.items.filter((other) => other.id !== back.id), back]
          }
          settled.set(n.id, Date.now())
        }
      })
    )
    if (failed) changed()
    return failed
  }

  const readHere = (n: Stored) => !watches.get(n.installation)?.background?.read && { readHere: true as const }

  const mark = (ids: string[], read: boolean) =>
    change(
      whichAre(ids, false),
      (n) => ({ ...n, read, ...readHere(n) }),
      (n, background) => n.read !== read && !n.sent && !n.of && background?.read?.(given(n), read)
    )

  const archive = (ids: string[], archived: boolean) =>
    archived
      ? change(
          whichAre(ids, false),
          ({ kept: _kept, ...n }) => ({ ...n, archived: true, read: true, ...readHere(n) }),
          // Archiving reads it in its service, as reading does; nothing is archived there.
          (n, background) => !n.read && !n.sent && !n.of && background?.read?.(given(n), true)
        )
      : change(
          whichAre(ids, true),
          ({ archived: _archived, ...n }) => ({ ...n, kept: true }),
          () => undefined
        )

  const remove = (ids: string[]) =>
    change(
      ids,
      (n) => {
        // Its app cannot delete it in its service: kept away here, saved with the deletion itself (one write).
        // A frozen copy is Renshi's own: its service's notification is the live one.
        if (!n.sent && !n.of && !watches.get(n.installation)?.background?.delete) list.dismissed[n.id] = n.at
        return null
      },
      (n, background) => !n.sent && !n.of && background?.delete?.(given(n))
    )

  async function runAction(ids: string[], actionId: string, option?: string): Promise<number> {
    const actions = new Map(
      list.items.flatMap((n) => {
        const action = ids.includes(n.id) && !n.archived && !n.of && watches.get(n.installation)?.background?.actions.get(actionId)
        return action ? [[n.id, action] as const] : []
      })
    )
    if (!actions.size) return ids.length
    const failed = await change([...actions.keys()], (n) => (actions.get(n.id)?.gone ? null : n), (n) => actions.get(n.id)?.run(given(n), option))
    return failed + ids.length - actions.size
  }

  // ---- server.ts's side ---------------------------------------------------------------------------------

  function serverNotifications(installationId: string | undefined): ServerNotifications {
    const act = (apply: (id: string) => void) => {
      if (run.getStore()?.stopped) return
      if (installationId) apply(installationId)
    }
    return {
      sync: (sent) => act((id) => sync(id, sent)),
      send: (one) => act((id) => send(id, one))
    }
  }

  // ---- previews: a banner on demand, and check_app's lines -------------------------------------------------

  const has = (id: string) => watches.has(id) || list.items.some((n) => n.id === id)

  function showBanner(id: string): boolean {
    const n = list.items.find((one) => one.id === id)
    if (!n) return false
    const settings = host.settings()
    if (effectiveAlerts(settings.notifications, n.app, kindOf(n)).sound) host.playSound(settings.notificationSound)
    return host.banner([n.key, n.title].filter(Boolean).join(' '), n.text, () => host.open(n.id))
  }

  async function tryCheck(id: string): Promise<string[]> {
    await follow()
    await watches.get(id)?.loading
    const watch = watches.get(id)
    const found = source(id)
    if (!watch || !found) return []
    // What the app read from its service (a ticket's title, an error's text) goes to the agent fenced, as its source's.
    const fenced = (text: string) => untrusted(host.sources.appName(found.app), text)
    if (!watch.background) return watch.error ? [`Its notifications could not be read: ${fenced(watch.error)}`] : []
    // Without its key the key's own lines say what to do.
    if (!watch.background.run || found.refusedKey || !host.sources.keysSet(id)) return []
    await check(id)
    if (watch.failures) return [`The background check fails: ${fenced(watch.error ?? 'unknown error')}`]
    const listed = list.items.filter((n) => n.installation === id)
    const kinds = new Set(watch.background.app.kinds.map((k) => k.id))
    const unknown = [...new Set(listed.filter((n) => !kinds.has(n.kind)).map((n) => n.kind))]
    const shown = listed.slice(0, 3).map((n) => `- [${n.kind}] ${[n.key, n.title].filter(Boolean).join(' ')}: ${n.text} → ${n.page ?? 'no page'}`)
    return [
      `The background check works: it lists ${listed.length} notification${listed.length === 1 ? '' : 's'}.`,
      ...(shown.length ? [fenced(shown.join('\n'))] : []),
      ...(unknown.length ? [`notificationKinds does not declare: ${fenced(unknown.join(', '))}.`] : [])
    ]
  }

  return { start, state, checkNow: check, mark, archive, delete: remove, runAction, serverNotifications, has, showBanner, tryCheck }
}
