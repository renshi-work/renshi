import { useState } from 'react'
import { CameraIcon, FolderIcon, PaperclipIcon, UploadIcon } from 'lucide-react'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { fileType } from '@/lib/file-formats'
import type { AgentArtifact } from '../../../../features/agent-artifacts/shared'
import type { Attachable } from '../../../../shared/attachables'
import { Button } from '@renshi/design/components/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@renshi/design/components/command'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { AttachableIcon } from '@/chat/composer/AttachableIcon'
import { useArtifactImage } from '@/hooks/use-artifact-image'
import { relativeTime } from '@/lib/time'
import { attachableKindLabel, attachablePageUrl, attachableSummary, attachableThumbnail, attachableTitle, rendererKind } from '@/attachables'
import { PAPERCLIP_GROUPS, type PaperclipGroup } from '@/attachables/kind'
import { attachableTime } from '@/lib/artifacts'

/**
 * Paperclip in the composer: "Upload from computer…" and "Screenshot the page" first, then one
 * searchable list, the agent's artifacts (documents, folders), the earlier uploads, then the
 * captures and downloads; picking one attaches or detaches it.
 */
export function ArtifactPicker({
  sessionId,
  groups,
  agentArtifacts,
  attached,
  attachedAgent,
  disabled,
  onToggle,
  onToggleAgent,
  onUpload,
  onScreenshot
}: {
  sessionId: string
  /** What each group offers, newest first (`paperclipGroups`). */
  groups: Record<PaperclipGroup, Attachable[]>
  agentArtifacts: AgentArtifact[]
  /** Ids going out with the next message. */
  attached: string[]
  /** Agent artifacts with a ref going out with the next message. */
  attachedAgent: Set<string>
  disabled?: boolean
  onToggle: (artifactId: string, attach: boolean) => void
  onToggleAgent: (artifactId: string, attach: boolean) => void
  /** "Upload from computer…": the OS file picker. */
  onUpload: () => void
  /** "Screenshot the page", for a chat with a browser. */
  onScreenshot?: () => void
}) {
  const [open, setOpen] = useState(false)
  const agent = agentArtifacts.filter((a) => !a.gone).sort((a, b) => b.updatedAt - a.updatedAt)
  const run = (action: () => void) => {
    setOpen(false)
    action()
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="quiet" size="icon-xs" disabled={disabled} title="Attach artifacts" aria-label="Attach artifacts">
          <PaperclipIcon className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80 gap-0 p-0">
        <Command>
          <CommandInput placeholder="Search artifacts and captures" />
          <CommandList>
            <CommandEmpty className="px-4 py-6 text-center text-xs text-muted-foreground">No matching artifacts.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="action:upload" keywords={['upload', 'file', 'folder', 'computer']} onSelect={() => run(onUpload)}>
                <UploadIcon className="size-4 text-muted-foreground" />
                <span className="text-xs">Upload from computer…</span>
              </CommandItem>
              {onScreenshot && (
                <CommandItem value="action:screenshot" keywords={['screenshot', 'page', 'browser', 'image']} onSelect={() => run(onScreenshot)}>
                  <CameraIcon className="size-4 text-muted-foreground" />
                  <span className="text-xs">Screenshot the page</span>
                </CommandItem>
              )}
            </CommandGroup>
            {agent.length > 0 && (
              <CommandGroup heading="Artifacts">
                {agent.map((a) => (
                  <CommandItem
                    key={a.id}
                    value={`agent:${a.id}`}
                    keywords={[a.title, a.path, a.type]}
                    data-checked={attachedAgent.has(a.id)}
                    onSelect={() => onToggleAgent(a.id, !attachedAgent.has(a.id))}
                  >
                    {a.type === 'folder' ? <FolderIcon className="size-4 text-muted-foreground" /> : <FileTypeIcon file={a.path} className="size-4 text-muted-foreground" />}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-xs font-medium">{a.title}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {a.type === 'folder' ? `Folder · ${a.files ?? 0} files` : a.type === 'document' ? 'Document' : fileType(a.path)} · {relativeTime(a.updatedAt)}
                      </span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {PAPERCLIP_GROUPS.map(
              (group) =>
                groups[group].length > 0 && (
                  <CommandGroup key={group} heading={group}>
                    {groups[group].map((a) => (
                      <PickerItem
                        key={a.id}
                        sessionId={sessionId}
                        artifact={a}
                        checked={attached.includes(a.id)}
                        onSelect={() => onToggle(a.id, !attached.includes(a.id))}
                      />
                    ))}
                  </CommandGroup>
                )
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function PickerItem({
  sessionId,
  artifact,
  checked,
  onSelect
}: {
  sessionId: string
  artifact: Attachable
  checked: boolean
  onSelect: () => void
}) {
  const thumbnail = useArtifactImage(sessionId, artifact.id, attachableThumbnail(artifact))
  const kind = rendererKind(artifact)
  return (
    <CommandItem
      value={artifact.id}
      keywords={[attachableTitle(artifact), attachableSummary(artifact), attachableKindLabel(artifact.kind), attachablePageUrl(artifact)]}
      data-checked={checked}
      onSelect={onSelect}
    >
      <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-sm border bg-muted text-muted-foreground">
        {thumbnail ? (
          <img src={thumbnail} alt="" className="size-full object-cover object-top" />
        ) : kind.selfDescribing ? (
          <kind.pill.Icon attachable={artifact} className="size-3.5" />
        ) : (
          <AttachableIcon kind={artifact.kind} className="size-3.5" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-xs font-medium">{attachableTitle(artifact)}</span>
        <span className="truncate text-xs text-muted-foreground">
          {/* A self-describing kind says what it is in its summary ("PNG image"); the others name their kind. */}
          {kind.selfDescribing ? `${attachableTime(artifact)} · ` : `${attachableKindLabel(artifact.kind)} · ${attachableTime(artifact)} · `}
          {attachableSummary(artifact)}
        </span>
      </span>
    </CommandItem>
  )
}
