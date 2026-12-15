import { toast } from 'sonner'
import { RENSHI_TOASTER } from '@/lib/toasts'
import { baseName } from '@/workspace/list-tab'
import { sessionFiles } from './session-files'

const told = new Set<string>()

/**
 * Says once that edits an earlier window left unsaved (a crash, a reload) are back in the session's files. `add` puts
 * the Files pill in the bar; `show` opens a file.
 */
export async function tellRestored(sessionId: string, { add, show }: { add: () => void; show: (path: string) => void }): Promise<void> {
  if (told.has(sessionId)) return
  told.add(sessionId)
  const paths = await sessionFiles(sessionId).restored
  if (!paths.length) return
  add()
  toast(`Unsaved edits to ${paths.length === 1 ? baseName(paths[0]) : `${paths.length} files`} are back`, {
    toasterId: RENSHI_TOASTER,
    action: { label: 'Show', onClick: () => show(paths[0]) }
  })
}
