import { useEffect } from 'react'
import { anyUnsaved, saveByThemselves } from '../../../features/files/renderer'
import { askUnsaved } from '../../../features/project-files/renderer'
import { systemClient } from '@/lib/clients'

/**
 * The window's side of main's `Leaving` (main/shell/leaving.ts): says whether a file has edits that are not on disk, and
 * answers when the window is about to close, quit or restart: the files that save by themselves are saved, or their text
 * kept, then the user is asked about the others, and about those where neither worked.
 */
export function useLeaving() {
  useEffect(() => {
    const say = () => systemClient.setUnsaved(anyUnsaved.get())
    say()
    const offUnsaved = anyUnsaved.subscribe(say)
    let asked: number | null = null
    const offLeaving = systemClient.on('leaving', ({ id }) => {
      systemClient.leavingHeard(id)
      // Close pressed again: the question is on screen.
      if (asked === id) return
      asked = id
      saveByThemselves()
        .then((stuck) => askUnsaved(undefined, stuck))
        .then(
          (may) => systemClient.leavingAnswer(id, may),
          () => systemClient.leavingAnswer(id, false)
        )
    })
    return () => {
      offUnsaved()
      offLeaving()
    }
  }, [])
}
