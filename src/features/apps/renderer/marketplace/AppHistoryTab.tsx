import type { AppListing } from '../../shared'
import { AppVersionEntry } from './AppVersionEntry'

/** Every published version of an app, newest first; which one is installed here, and the ones since. */
export function AppHistoryTab({ app, installed }: { app: AppListing; installed: boolean }) {
  const at = installed ? app.history.findIndex((v) => v.version === app.version) : -1
  return (
    <div className="flex flex-col gap-6">
      {app.history.map((version, i) => (
        <AppVersionEntry key={version.version} version={version} state={i === at ? 'installed' : i < at ? 'new' : undefined} />
      ))}
    </div>
  )
}
