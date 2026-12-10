import type { ReactNode } from 'react'
import { FolderIcon } from 'lucide-react'
import type { ArtifactEntry } from '../../../../features/agent-artifacts/shared'
import { formatSize } from '../../../../features/files/shared'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
import { folderCounts, folderStats } from '@/workspace/list-tab'

/**
 * A folder open in a list tab (a folder upload or artifact, or a folder inside one), where a file
 * would show its preview: its name and what it holds ("12 files · 3 folders · 48 MB").
 */
export function FolderSummary({ name, entries, dir = '', children }: { name: string; entries: ArtifactEntry[]; dir?: string; children?: ReactNode }) {
  const stats = folderStats(entries, dir)
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia>
          <FolderIcon className="size-14 stroke-1 text-muted-foreground" />
        </EmptyMedia>
        <EmptyTitle className="max-w-full truncate">{name}</EmptyTitle>
        <EmptyDescription>{[folderCounts(stats), ...(stats.size ? [formatSize(stats.size)] : [])].join(' · ')}</EmptyDescription>
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  )
}
