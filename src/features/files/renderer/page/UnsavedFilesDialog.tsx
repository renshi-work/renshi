import { useRef, useState } from 'react'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@renshi/design/components/alert-dialog'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { FileTypeIcon } from '@/components/FileTypeIcon'

/** A file with unsaved edits, as the dialog lists it. */
export interface UnsavedFile {
  id: string
  name: string
  /** Where it is: "config". */
  folder?: string
}

/**
 * Asked before something that holds unsaved files closes (the tab, a session, the window): save them all, drop their
 * edits, or stay. While they are being saved, the two other answers still work: a save that never ends holds nobody.
 */
export function UnsavedFilesDialog({ files, onSaveAll, onSaved, onNotSaved, onDiscard, onCancel }: {
  /** Null or none: closed. */
  files: UnsavedFile[] | null
  /** Whether all of them are on disk. */
  onSaveAll: () => Promise<boolean>
  onSaved: () => void
  /** One at least could not be saved (it changed on disk, or the save failed): its own strip says why. */
  onNotSaved: () => void
  onDiscard: () => void
  onCancel: () => void
}) {
  const [saving, setSaving] = useState(false)
  /** The save whose end is waited for: another answer meanwhile, and it no longer is. */
  const waited = useRef(0)
  const open = !!files?.length
  const answer = (then: () => void) => {
    waited.current++
    setSaving(false)
    then()
  }
  const save = async () => {
    const mine = ++waited.current
    setSaving(true)
    const saved = await onSaveAll().catch(() => false)
    if (waited.current === mine) answer(saved ? onSaved : onNotSaved)
  }
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && answer(onCancel)}>
      <AlertDialogContent className="gap-4 p-5 data-[size=default]:sm:max-w-105">
        <AlertDialogTitle>{files?.length === 1 ? 'Save changes to 1 file?' : `Save changes to ${files?.length ?? 0} files?`}</AlertDialogTitle>
        <AlertDialogDescription className="sr-only">These files have edits that are not saved.</AlertDialogDescription>
        <ul className="flex max-h-60 flex-col gap-2 overflow-y-auto text-2sm">
          {files?.map((file) => (
            <li key={file.id} className="flex min-w-0 items-center gap-2">
              <FileTypeIcon file={file.name} className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">{file.name}</span>
              {file.folder && <span className="min-w-0 shrink-4 truncate text-muted-foreground">{file.folder}</span>}
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" className="mr-auto -ml-2.5 text-destructive hover:text-destructive" onClick={() => answer(onDiscard)}>
            Don’t save
          </Button>
          <Button variant="outline" size="sm" onClick={() => answer(onCancel)}>
            Cancel
          </Button>
          <Button size="sm" autoFocus disabled={saving} onClick={() => void save()}>
            {saving && <Spinner data-icon="inline-start" />}
            Save all
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
