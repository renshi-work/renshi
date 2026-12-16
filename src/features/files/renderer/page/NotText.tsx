import type { ReactNode } from 'react'
import { ExternalLinkIcon, FolderOpenIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { SHOW_IN_FOLDER } from '@/lib/platform'
import type { OpenElsewhere } from './types'

/** A file the page does not show: its icon, its name, why, and where it can be opened instead. */
export function NotText({ name, children, elsewhere }: { name: string; children: ReactNode; elsewhere: OpenElsewhere }) {
  return (
    <div className="m-auto flex max-w-full min-w-0 flex-col items-center gap-3 p-6 text-center">
      <FileTypeIcon file={name} className="size-7 shrink-0 text-muted-foreground" />
      <div className="flex max-w-full min-w-0 flex-col">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="text-xs text-muted-foreground">{children}</span>
      </div>
      {(elsewhere.inDefaultApp || elsewhere.reveal) && (
        <div className="flex flex-wrap justify-center gap-2">
          {elsewhere.inDefaultApp && (
            <Button variant="outline" size="sm" onClick={elsewhere.inDefaultApp}>
              <ExternalLinkIcon data-icon="inline-start" />
              Open in default app
            </Button>
          )}
          {elsewhere.reveal && (
            <Button variant="outline" size="sm" onClick={elsewhere.reveal}>
              <FolderOpenIcon data-icon="inline-start" />
              {SHOW_IN_FOLDER}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
