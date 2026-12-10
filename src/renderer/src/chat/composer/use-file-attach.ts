import { useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type RefObject } from 'react'
import { APP_OBJECT_DRAG_TYPE, type AppObject } from '../../../../features/apps/shared'
import type { UploadItem } from '../../../../features/uploads/shared'
import { filesToItems, pasteUploads } from '../../../../features/uploads/renderer'
import { AGENT_ARTIFACT_DRAG_TYPE, AGENT_ARTIFACT_PART_DRAG_TYPE, ARTIFACT_DRAG_TYPE, UPLOAD_PART_DRAG_TYPE } from '@/lib/artifacts'
import { PROJECT_FILE_DRAG_TYPE } from '../../../../features/project-files/renderer'
import { draggedAppObject } from '../../../../features/apps/renderer'
import { systemClient } from '@/lib/clients'
import { report } from '@/lib/report'


const ARTIFACT_TYPES = [ARTIFACT_DRAG_TYPE, AGENT_ARTIFACT_DRAG_TYPE, UPLOAD_PART_DRAG_TYPE, AGENT_ARTIFACT_PART_DRAG_TYPE, PROJECT_FILE_DRAG_TYPE, APP_OBJECT_DRAG_TYPE]
const carriesArtifact = (e: DragEvent) => ARTIFACT_TYPES.some((type) => e.dataTransfer.types.includes(type))
const carriesFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')

/**
 * Whether a drop is the composer's (files, artifacts, app items) rather than text for the message box. A drag may
 * carry both: an app's item dragged by a link inside it also carries the link's text.
 */
export const composerTakesDrop = (types: readonly string[]): boolean => ['Files', ...ARTIFACT_TYPES].some((type) => types.includes(type))

/** Files being dragged (the browser tells their count, not their names, until the drop). */
const draggedFiles = (e: DragEvent) => [...e.dataTransfer.items].filter((item) => item.kind === 'file').length

/** The `{ id, file }` an UPLOAD_PART_DRAG_TYPE or AGENT_ARTIFACT_PART_DRAG_TYPE drag carries; null when there is none. */
function readPart(data: string): { id: string; file: string } | null {
  if (!data) return null
  try {
    const part = JSON.parse(data) as { id?: unknown; file?: unknown }
    return typeof part.id === 'string' && typeof part.file === 'string' ? { id: part.id, file: part.file } : null
  } catch {
    return null
  }
}

/** Where something was dropped (client coordinates), so it lands there in the message. */
export interface DropPoint {
  x: number
  y: number
}

/**
 * Every way to hand the agent something, for a message field:
 * - drops: artifacts from the workspace tabs (Captures, Downloads, Artifacts, Uploads, a file of an uploaded folder or of a folder artifact) and files or folders
 *   from the OS, with the point they were dropped at;
 * - pastes into a textarea `field` (`onPaste`): see `pasteUploads` (features/uploads); anything else pastes as usual;
 * - mod+shift+V in that textarea (`onKeyDown`) pastes the clipboard as plain text, always.
 * The message editor handles its own pastes and keys, and only uses the drops.
 * `over` is set while something is dragged over the target: `files` how many files, `label` what an app's item
 * dragged says ("Attach ACM-142").
 */
export function useFileAttach({
  field,
  focus,
  onItems,
  onArtifact,
  onAgentArtifact,
  onAgentArtifactPart,
  onUploadPart,
  onProjectFile,
  onAppObject
}: {
  field?: RefObject<HTMLTextAreaElement | null>
  /** Puts the caret back in the field after a drop (default: focuses `field`). */
  focus?: () => void
  onItems: (items: UploadItem[], at?: DropPoint) => void
  onArtifact?: (artifactId: string, at?: DropPoint) => void
  onAgentArtifact?: (artifactId: string, at?: DropPoint) => void
  /** A file or sub-folder inside a folder artifact (the Artifacts tab). */
  onAgentArtifactPart?: (artifactId: string, file: string, at?: DropPoint) => void
  /** A file or folder inside an uploaded folder (the Uploads tab). */
  onUploadPart?: (uploadId: string, file: string, at?: DropPoint) => void
  /** A file or folder of the Files tab (its path relative to the session's folder). */
  onProjectFile?: (file: string, at?: DropPoint) => void
  /** An item an app's page made draggable (`draggable` of `@renshi/app`). */
  onAppObject?: (object: AppObject, at?: DropPoint) => void
}) {
  const [over, setOver] = useState<{ files: number; label?: string } | null>(null)
  // dragenter/dragleave fire for every child crossed; count them to know when the pointer really left.
  const depth = useRef(0)
  const accepts = (e: DragEvent) => carriesFiles(e) || (!!onArtifact && carriesArtifact(e))

  const dropProps = {
    onDragEnter: (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      depth.current += 1
      const app = e.dataTransfer.types.includes(APP_OBJECT_DRAG_TYPE) ? draggedAppObject() : null
      setOver({ files: carriesArtifact(e) ? 0 : draggedFiles(e), ...(app && { label: `Attach ${app.key || app.title}` }) })
    },
    onDragOver: (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: (e: DragEvent) => {
      if (!accepts(e)) return
      depth.current = Math.max(0, depth.current - 1)
      if (!depth.current) setOver(null)
    },
    onDrop: (e: DragEvent) => {
      if (!accepts(e)) return
      e.preventDefault()
      depth.current = 0
      setOver(null)
      const at = { x: e.clientX, y: e.clientY }
      const id = e.dataTransfer.getData(ARTIFACT_DRAG_TYPE)
      if (id) onArtifact?.(id, at)
      const agentId = e.dataTransfer.getData(AGENT_ARTIFACT_DRAG_TYPE)
      if (agentId) onAgentArtifact?.(agentId, at)
      const part = readPart(e.dataTransfer.getData(UPLOAD_PART_DRAG_TYPE))
      if (part) onUploadPart?.(part.id, part.file, at)
      const agentPart = readPart(e.dataTransfer.getData(AGENT_ARTIFACT_PART_DRAG_TYPE))
      if (agentPart) onAgentArtifactPart?.(agentPart.id, agentPart.file, at)
      const projectFile = e.dataTransfer.getData(PROJECT_FILE_DRAG_TYPE)
      if (projectFile) onProjectFile?.(projectFile, at)
      const app = e.dataTransfer.getData(APP_OBJECT_DRAG_TYPE)
      if (app) {
        try {
          onAppObject?.(JSON.parse(app) as AppObject, at)
        } catch {
          // Not an app's object after all.
        }
      }
      const files = [...e.dataTransfer.files]
      if (!id && !agentId && !part && !agentPart && !projectFile && !app && files.length) report(filesToItems(files).then((items) => onItems(items, at)), 'Could not attach the files')
      if (focus) focus()
      else field?.current?.focus()
    }
  }

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (pasteUploads(e.clipboardData, onItems)) e.preventDefault()
  }

  /** True when it handled the key (mod+shift+V). */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!isPlainPaste(e)) return false
    e.preventDefault()
    report(systemClient.clipboardText().then((text) => insertAtCaret(field?.current ?? null, text)), 'Could not paste')
    return true
  }

  return { over, dropProps, onPaste, onKeyDown }
}

/** Types `text` at the caret of the field (replacing its selection), as typing would: React sees it and undo works. */
function insertAtCaret(field: HTMLTextAreaElement | null, text: string) {
  if (!field || !text) return
  field.focus()
  if (!document.execCommand('insertText', false, text)) {
    field.setRangeText(text, field.selectionStart, field.selectionEnd, 'end')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

/** mod+shift+V: paste as plain text. */
export const isPlainPaste = (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; key: string }) =>
  (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'v'
