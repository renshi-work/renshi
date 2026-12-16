import { toast } from 'sonner'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { isFilesFolderName } from '../../../shared/core/legacy-names'
import { linkedPaths } from '../../files/renderer'
import { projectFilesClient as client } from './client'

/** Whether the session's folder has this file (Renshi's own files are not shown in Files). */
async function isFile(sessionId: string, path: string): Promise<boolean> {
  const slash = path.lastIndexOf('/')
  if (isFilesFolderName(path.split('/')[0])) return false
  const entries = await client.list(sessionId, slash < 0 ? '' : path.slice(0, slash)).catch(() => [])
  return entries.some((entry) => entry.path === path && !entry.dir)
}

/**
 * A link of a document to a file was clicked: `show` gets the path in the session's folder (`cwd`), the first of those it
 * may mean that is there. `from`: the document's own folder, relative to it.
 */
export async function openFileLink({ sessionId, cwd, from, href, own, show }: {
  sessionId: string
  cwd: string
  from: string
  href: string
  /** A file the tab shows itself (an artifact): shown, and true. */
  own?: (path: string) => boolean
  show: (path: string) => void
}): Promise<void> {
  for (const path of linkedPaths(href, { from, root: cwd })) {
    if (own?.(path)) return
    if (await isFile(sessionId, path)) return show(path)
  }
  toast('This file is not in the project', { toasterId: RENSHI_TOASTER, description: href })
}
