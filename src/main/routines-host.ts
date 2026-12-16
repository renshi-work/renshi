import { errorMessage } from '../shared/core/errors'
import { findEnvironment } from '../shared/core/environments'
import { isNoProject } from '../shared/core/no-project'
import type { Project } from '../shared/core/projects'
import type { ChatMeta } from '../shared/core/sessions'
import type { TranscriptItem } from '../shared/core/transcript'
import type { Settings } from '../shared/app-settings'
import type { RoutineCenterHost, RunOutcome } from '../features/routines/main'
import type { SessionManager } from './sessions/manager'

/** What the routines' host needs of the app: the window's sessions, the settings, and Electron behind functions (plain Node). */
export interface RoutinesApp extends Pick<RoutineCenterHost, 'file' | 'banner' | 'onResume' | 'changed' | 'track'> {
  /** The window's session manager; null while there is no window. */
  manager(): Pick<SessionManager, 'started' | 'create' | 'find' | 'isActive'> | null
  /** The app's window has the focus. */
  focused(): boolean
  settings(): Settings
  project(path: string): Project | undefined
  playSound(sound: Settings['notificationSound']): void
}

/**
 * How a run's chat ended, from its status and transcript: from the routine's message to the user's next one, so a turn
 * the agent began by itself counts and what the user asks afterwards does not.
 */
export function runOutcome(status: ChatMeta['status'], items: TranscriptItem[]): RunOutcome {
  const [from = -1, to] = items.flatMap((i, index) => (i.kind === 'user' ? [index] : []))
  const run = items.slice(from + 1, to)
  const followed = to !== undefined && { followed: true as const }
  const end = run.findLast((i) => i.kind === 'turn-end')
  if (end?.kind === 'turn-end' && end.stopped) return { state: 'stopped', ...followed }
  if (status === 'error' && !followed) {
    const error = run.findLast((i) => i.kind === 'notice' && i.level === 'error')
    return { state: 'failed', text: error?.kind === 'notice' ? error.text : undefined }
  }
  const last = run.findLast((i) => i.kind === 'assistant' && !!i.text.trim())
  return { state: 'done', text: last?.kind === 'assistant' ? last.text : undefined, ...followed }
}

/** The routines' view of the app (features/routines): their runs are sessions of the window's manager. */
export function routinesHost(app: RoutinesApp): RoutineCenterHost {
  const watching = (id: string) => app.focused() && !!app.manager()?.isActive(id)
  return {
    file: app.file,
    banner: app.banner,
    onResume: app.onResume,
    changed: app.changed,
    track: app.track,
    ready: () => !!app.manager()?.started,
    async start(routine, run) {
      const manager = app.manager()
      if (!manager) throw new Error('The window is closed.')
      // Its environment was deleted since: the project's default, as the routine's page shows.
      const environment = findEnvironment(app.settings().projects[routine.project], routine.environment)?.id
      const { project, worktree, provider, model, effort, fast, permissionMode, profile, message } = routine
      const meta = await manager.create(
        { project, environment, worktree, provider, model, effort, fast, permissionMode, profile, prompt: message },
        { id: routine.id, name: routine.name, run: run.id, at: run.due }
      )
      return meta.id
    },
    session(id) {
      const session = app.manager()?.find(id)
      if (!session) return undefined
      const chat = session.meta.chats[0]
      return { meta: session.meta, onScreen: watching(id), background: !!chat && !!session.chats.get(chat.id)?.background.length }
    },
    outcome(id) {
      const session = app.manager()?.find(id)
      // The run is its first chat; the user may have opened others since.
      const chat = session?.meta.chats[0]
      // Deleted while its agent worked.
      if (!session || !chat) return { state: 'stopped' }
      return runOutcome(chat.status, session.data.chats[chat.id]?.items ?? [])
    },
    markRead: (id) => app.manager()?.find(id)?.setUnread(false),
    settle(id) {
      try {
        app.manager()?.find(id)?.setSettled(true)
      } catch (err) {
        // It needs the user, or holds messages: it stays in the list.
        console.warn('Could not settle a run:', errorMessage(err))
      }
    },
    sound(kind) {
      const settings = app.settings()
      if (kind === 'finish' ? settings.soundOnFinish : settings.soundOnApproval) app.playSound(settings.notificationSound)
    },
    watching,
    problem({ project }) {
      if (isNoProject(project)) return undefined
      return app.project(project) ? undefined : 'That project is not in Renshi any more. Choose another one.'
    },
    now: () => Date.now(),
    setTimeout(fn, ms) {
      const timer = setTimeout(fn, ms)
      return () => clearTimeout(timer)
    }
  }
}
