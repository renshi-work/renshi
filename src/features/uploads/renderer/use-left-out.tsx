import { useState } from 'react'
import { isUpload, type Upload } from '../shared'
import { notableLeftOut } from './lib'
import { UploadLeftOutDialog } from './UploadLeftOutDialog'

/**
 * Uploads added from a composer, until checked: a folder whose copy left something out says so once (`UploadLeftOutDialog`,
 * one at a time); every other upload lands without a word. `uploaded` takes the ids `uploads.add` gave back; `dialog`
 * goes in the composer's tree.
 */
export function useLeftOutNotice(attachables: ReadonlyArray<{ kind: string; id: string }>) {
  const [justUploaded, setJustUploaded] = useState<string[]>([])
  // Checked once they reach the session's list (the event can come after the ids): only folders that left something out stay, one dialog each.
  const unremarkable = justUploaded.filter((id) => {
    const a = attachables.find((a) => a.id === id)
    return a && (!isUpload(a) || !notableLeftOut(a).length)
  })
  if (unremarkable.length) setJustUploaded(justUploaded.filter((id) => !unremarkable.includes(id)))
  const leftOut = attachables.find((a): a is Upload => isUpload(a) && justUploaded.includes(a.id) && notableLeftOut(a).length > 0) ?? null
  return {
    uploaded: (ids: string[]) => setJustUploaded((before) => [...before, ...ids]),
    dialog: <UploadLeftOutDialog upload={leftOut} onClose={() => leftOut && setJustUploaded(justUploaded.filter((id) => id !== leftOut.id))} />
  }
}
