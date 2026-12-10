import type { AppListing, AppsSettingsPart, AppUpdateFailure, AppVersion } from '../../shared'

/** Under way, wherever an update was started. */
export const UPDATING_LINE = 'Trying the update on a copy of your data…'

/** What an update that does not work here changed: nothing. */
export function updateFailedLine(failure: AppUpdateFailure, settings: Pick<AppsSettingsPart, 'apps'>): string {
  if (!failure.installation) return 'This update does not work. Nothing was changed.'
  const name = settings.apps.find((a) => a.id === failure.installation)?.name ?? failure.installation
  return `This update does not work with your data in ${name}. Nothing was changed.`
}

/** The versions published since the installed one, newest first. */
export const newerVersions = (app: AppListing): AppVersion[] => {
  const installed = app.history.findIndex((v) => v.version === app.version)
  return installed > 0 ? app.history.slice(0, installed) : app.update ? app.history.slice(0, 1) : []
}

/** "today", "yesterday", "18 Nov", with the year when it is another one. */
export function versionDay(at: number, now = Date.now()): string {
  const date = new Date(at)
  const today = new Date(now)
  if (date.toDateString() === today.toDateString()) return 'today'
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return 'yesterday'
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(date.getFullYear() !== today.getFullYear() && { year: 'numeric' }) })
}
