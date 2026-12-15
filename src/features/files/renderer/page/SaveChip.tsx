import { useEffect, useState } from 'react'
import { CheckIcon } from 'lucide-react'
import { ToolbarButton } from '@/components/ToolbarButton'
import { SHORTCUTS } from '../../../../shared/core/shortcuts'
import { keepFocus } from './keep-focus'
import type { OpenFile } from './open-files'

/** How long "Saved" shows after a save. */
const SAVED_MS = 2000

/** After the name of a file saved by hand: "● Save" while it has unsaved edits, then "Saved" for a moment, nothing at rest. */
export function SaveChip({ file, onSave }: { file: OpenFile; onSave: () => void }) {
  const saved = useJust(file.savedAt)
  // A choice or a deletion comes first, in the strip: only the dot says there is something unsaved.
  if (file.theirs || file.deleted) return <span role="img" aria-label="Unsaved" className="size-1.75 shrink-0 rounded-full bg-foreground" />
  if (file.dirty) {
    return (
      <ToolbarButton
        variant="secondary"
        size="xs"
        side="bottom"
        tooltip="Save"
        shortcut={SHORTCUTS.saveFile.keys}
        className="h-5.5 gap-1.5 rounded-md pr-2 pl-1.75"
        disabled={file.saving || !!file.writing}
        onMouseDown={keepFocus}
        onClick={onSave}
      >
        <span aria-hidden className="size-1.5 rounded-full bg-foreground" />
        Save
      </ToolbarButton>
    )
  }
  if (!saved) return null
  return (
    <span role="status" className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
      <CheckIcon aria-hidden className="size-3" />
      Saved
    </span>
  )
}

/** Whether `at` was less than SAVED_MS ago, until it no longer is. */
function useJust(at: number): boolean {
  const [over, setOver] = useState(at)
  useEffect(() => {
    if (!at) return
    const timer = setTimeout(() => setOver(at), Math.max(0, at + SAVED_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [at])
  return at !== 0 && over !== at
}
