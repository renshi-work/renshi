import { UPLOAD_SKIPPED_NAMES, uploadTitle, type Upload } from '../shared'
import { Button } from '@renshi/design/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { baseName } from '@/workspace/list-tab'
import { notableLeftOut } from './lib'

/**
 * Shown once a folder the user gave a chat is copied, only when its copy left something out (the
 * OS's own files aside, `notableLeftOut`): what, and why (skipped on purpose, or unreadable or a
 * link). Every other upload lands without a word.
 */
export function UploadLeftOutDialog({ upload, onClose }: { upload: Upload | null; onClose: () => void }) {
  const leftOut = upload ? notableLeftOut(upload) : []
  return (
    <Dialog open={!!upload} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {upload && (
          <>
            <DialogHeader className="min-w-0">
              <DialogTitle className="truncate pr-6">Not all of “{uploadTitle(upload)}” was copied</DialogTitle>
              <DialogDescription>
                The agent gets the folder without these. Version control folders and dependencies are never copied; other entries could not be
                read, or are links.
              </DialogDescription>
            </DialogHeader>
            {/* Not a ScrollArea: its viewport's table wrapper grows to the longest path, widening the dialog. */}
            <div className="max-h-64 min-w-0 overflow-y-auto rounded-md border">
              <ul className="flex flex-col py-1">
                {leftOut.map((path) => (
                  <li key={path} className="flex items-center gap-3 px-3 py-1 text-xs">
                    {/* Cut from the start: the end names what was left out. */}
                    <span dir="rtl" title={path} className="min-w-0 flex-1 truncate text-left font-mono">
                      <bdi dir="ltr">{path}</bdi>
                    </span>
                    <span className="shrink-0 text-muted-foreground">{UPLOAD_SKIPPED_NAMES.has(baseName(path)) ? 'Never copied' : 'Unreadable or a link'}</span>
                  </li>
                ))}
              </ul>
            </div>
            <DialogFooter>
              <Button size="sm" onClick={onClose}>
                OK
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
