import { Button } from '@renshi/design/components/button'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { useSettings } from '@/hooks/use-settings'
import { mediaKind, servedMediaType } from '../../../../shared/core/media'
import type { AppToolRow } from '../../shared'
import { AppLogo } from '../AppLogo'
import { showAppPage } from '../pages/app-pages'
import { useAppIcon } from '../use-app-icons'

/** A file of the row, served by main once it checked it is still the app's (`appToolFile`). */
const fileUrl = (sessionId: string, chatId: string, itemId: string, index: number) =>
  `renshi-artifact://app-tool/${[sessionId, chatId, itemId, String(index)].map(encodeURIComponent).join('/')}`

const nameOf = (file: { path: string; name?: string }) => file.name || file.path.split(/[/\\]/).pop() || file.path

/**
 * Under an opened row of an agent's call of an app's own tool: what the tool gave the person (`AgentAnswer.files`:
 * pictures and videos small, other files by name) and its button, which shows the app's page in this session. The agent
 * never sees any of it.
 */
export function AppToolAnswer({ row, sessionId, chatId, itemId }: { row: AppToolRow; sessionId: string; chatId: string; itemId: string }) {
  const installation = useSettings().apps.find((a) => a.id === row.holder)
  const icon = useAppIcon(installation?.app)
  const files = (row.files ?? []).map((file, index) => ({ file, index, kind: servedMediaType(file.path) ? mediaKind(file.path) : null }))
  const media = files.filter((f) => f.kind === 'image' || f.kind === 'video')
  const others = files.filter((f) => f.kind !== 'image' && f.kind !== 'video')
  // A preview's pages are its Artifacts tab's: only an installation's open here.
  const open = installation && row.open
  if (!media.length && !others.length && !open) return null
  return (
    <div className="flex flex-col items-start gap-2" data-quote-skip>
      {media.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {media.map(({ file, index, kind }) => {
            const src = fileUrl(sessionId, chatId, itemId, index)
            return kind === 'video' ? (
              <video key={index} src={src} controls preload="metadata" aria-label={nameOf(file)} className="h-24 rounded-md border bg-muted" />
            ) : (
              <img key={index} src={src} alt={nameOf(file)} loading="lazy" className="h-24 rounded-md border bg-muted object-cover" />
            )
          })}
        </div>
      )}
      {others.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {others.map(({ file, index }) => (
            <span key={index} className="flex items-center gap-1 font-mono">
              <FileTypeIcon file={file.path} className="size-3.5" />
              {nameOf(file)}
            </span>
          ))}
        </div>
      )}
      {open && (
        <Button variant="outline" size="xs" onClick={() => showAppPage(sessionId, { installationId: installation.id, path: open.path })}>
          <AppLogo icon={icon} name={installation.name} size="xs" />
          {open.label}
        </Button>
      )}
    </div>
  )
}
