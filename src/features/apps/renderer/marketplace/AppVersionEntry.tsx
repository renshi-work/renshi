import type { AppVersion } from '../../shared'
import { Badge } from '@renshi/design/components/badge'
import { versionDay } from '../sharing/app-updates'

/** One published version of an app: its number, when and by whom, and what is new in it. */
export function AppVersionEntry({ version, state }: { version: AppVersion; state?: 'new' | 'installed' }) {
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <div className="flex items-center gap-2">
        <span className="font-semibold tabular-nums">{version.version}</span>
        <span className="truncate text-muted-foreground">
          {versionDay(version.at)} · {version.by}
        </span>
        {state && <Badge variant={state === 'new' ? 'info' : 'secondary'}>{state === 'new' ? 'New' : 'Installed'}</Badge>}
      </div>
      {version.news.length > 0 && (
        <ul className="flex list-disc flex-col gap-1 pl-4">
          {version.news.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
