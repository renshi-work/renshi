import { useState } from 'react'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@renshi/design/components/alert-dialog'
import { Button } from '@renshi/design/components/button'
import { FileTypeIcon } from '@/components/FileTypeIcon'

/** A file with unsaved edits, as the dialog lists it. */
export interface UnsavedFile {
  id: string
  name: string
  /** Where it is: "config". */
  folder?: string
}

/**
 * Asked before something that holds unsaved files closes (the tab, the session, the window): save them all, drop their
 * edits, or stay. A file that could not be saved (it changed on disk, or the save failed) keeps the dialog's caller
 * where it is: `onSaveAll` resolves false, and the file's own strip says why.
 */
export function UnsavedFilesDialog({ files, onSaveAll, onDiscard, onCancel, onClosed }: {
  /** Null or none: closed. */
  files: UnsavedFile[] | null
  onSaveAll: () => Promise<boolean>
  onDiscard: () => void
  onCancel: () => void
  /** Everything was saved or dropped: what asked may close. */
  onClosed: () => void
}) {
  const [saving, setSaving] = useState(false)
  const open = !!files?.length
  const save = async () => {
    setSaving(true)
    const saved = await onSaveAll().finally(() => setSaving(false))
    if (saved) onClosed()
    else onCancel()
  }
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onCancel()}>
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
          <Button
            variant="ghost"
            size="sm"
            className="mr-auto -ml-2.5 text-destructive hover:text-destructive"
            disabled={saving}
            onClick={() => {
              onDiscard()
              onClosed()
            }}
          >
            Don’t save
          </Button>
          <AlertDialogCancel size="sm" disabled={saving}>
            Cancel
          </AlertDialogCancel>
          <Button size="sm" autoFocus disabled={saving} onClick={() => void save()}>
            Save all
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
