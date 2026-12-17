import { useRef, useState } from 'react'
import { Button, ButtonGroup, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Spinner, toast } from '@renshi/ui'
import { AttachToChatMenuItem, openFile, saveFile, saveFiles } from '@renshi/app'
import { ChevronDownIcon, DownloadIcon, FileTextIcon, ImageIcon, PaperclipIcon } from 'lucide-react'
import { mail } from './calls'
import { sizeText } from './format'
import type { AttachmentInfo } from './types'

/**
 * A message's attachments: a press on one opens it; its arrow opens it, saves it, or gives it to a chat as the file
 * itself (`AttachToChatMenuItem` with the item's `file`). "Save all" saves them in a folder. The bytes come from
 * server.ts when first asked, then are kept while the message is open.
 */

type File = { name: string; type: string; data: string }

const failed = (what: string) => (err: unknown) => toast.error(what, { description: err instanceof Error ? err.message : String(err) })

export function Attachments({ messageId, list, subject }: { messageId: number; list: AttachmentInfo[]; subject: string }) {
  const kept = useRef(new Map<string, Promise<File>>())
  const bytes = (a: AttachmentInfo) => {
    let found = kept.current.get(a.ref)
    if (!found) {
      found = mail.attachment(messageId, a.ref)
      // A failure is asked again next time.
      found.catch(() => kept.current.delete(a.ref))
      kept.current.set(a.ref, found)
    }
    return found
  }
  // The promise goes as it is: Renshi takes the press now, the bytes when they arrived (a large file takes a while).
  const saveAll = () => saveFiles(Promise.all(list.map(bytes))).catch(failed('Could not save the attachments'))
  return (
    <div className="flex flex-wrap items-center gap-2">
      {list.map((a) => (
        <AttachmentChip key={a.ref} attachment={a} bytes={() => bytes(a)} subject={subject} />
      ))}
      {list.length > 1 && (
        <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => void saveAll()}>
          Save all
        </Button>
      )}
    </div>
  )
}

function AttachmentChip({ attachment: a, bytes, subject }: { attachment: AttachmentInfo; bytes: () => Promise<File>; subject: string }) {
  const [file, setFile] = useState<File | 'failed'>()
  const Icon = a.type.startsWith('image/') ? ImageIcon : FileTextIcon
  const open = () => openFile(bytes()).catch(failed(`Could not open ${a.name}`))
  const save = () => saveFile(bytes()).catch(failed(`Could not save ${a.name}`))
  return (
    <ButtonGroup className="max-w-full min-w-0">
      <Button variant="outline" size="sm" className="min-w-0" onClick={() => void open()}>
        <Icon data-icon="inline-start" className="text-muted-foreground" />
        <span className="truncate">{a.name}</span>
        <span className="shrink-0 text-xs font-normal text-muted-foreground">{sizeText(a.size)}</span>
      </Button>
      <DropdownMenu
        onOpenChange={(on) => {
          if (on && (!file || file === 'failed')) bytes().then(setFile, () => setFile('failed'))
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon-sm" aria-label={`More for ${a.name}`}>
            <ChevronDownIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-50">
          <DropdownMenuItem onSelect={() => void open()}>
            <FileTextIcon />
            Open
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void save()}>
            <DownloadIcon />
            Save as…
          </DropdownMenuItem>
          {file && file !== 'failed' ? (
            <AttachToChatMenuItem object={{ title: a.name, kind: 'Attachment', meta: `${sizeText(a.size)} · ${subject.trim() || 'No subject'}`, text: `${a.name}, attached to the email “${subject.trim() || 'No subject'}”.`, file }} />
          ) : (
            <DropdownMenuItem disabled>
              <PaperclipIcon />
              Attach to chat
              {file === 'failed' ? <span className="ml-auto text-xs">Could not load it</span> : <Spinner className="ml-auto" />}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  )
}
