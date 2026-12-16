import { toast } from 'sonner'
import { RENSHI_TOASTER } from '@/lib/toasts'
import type { OpenFiles } from './open-files'

const told = new WeakSet<OpenFiles>()

/**
 * Says once that edits an earlier window left unsaved (a crash, a reload) are back in these files. `add` puts the tab's
 * pill in the bar; `show` opens a file.
 */
export async function tellRestored(files: OpenFiles, { add, show }: { add: () => void; show: (id: string) => void }): Promise<void> {
  if (told.has(files)) return
  told.add(files)
  const ids = await files.restored
  if (!ids.length) return
  add()
  toast(`Unsaved edits to ${ids.length === 1 ? files.nameOf(ids[0]).split('/').pop() : `${ids.length} files`} are back`, {
    toasterId: RENSHI_TOASTER,
    action: { label: 'Show', onClick: () => show(ids[0]) }
  })
}
