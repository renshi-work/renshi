import { useEffect, useRef } from 'react'
import { ChevronRightIcon, FolderIcon, PaperclipIcon, TriangleAlertIcon } from 'lucide-react'
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from '@renshi/design/components/command'
import { Spinner } from '@renshi/design/components/spinner'
import { FileTypeIcon } from '@/components/FileTypeIcon'
import { PluginIcon } from '../../../../features/codex-plugins/renderer'
import { MENTION_GROUPS, type MentionItem } from '@/chat/composer/use-mentions'
import { cn } from '@/lib/utils'

const isFolder = (item: MentionItem): item is Extract<MentionItem, { kind: 'file' }> => item.kind === 'file' && item.file.type === 'dir'

/**
 * The composer's @ menu: what can be attached, grouped (Plugins, Artifacts, Captures, Uploads, Downloads, Tests, Files),
 * each row an icon, the name and one muted fact. `pluginsNote`: the Plugins group's one line that cannot be picked while
 * Codex's plugins are being read or could not be. Drawn inline like the "/" menu, so the message box keeps the focus.
 */
export function MentionMenu({
  items,
  active,
  loading,
  pluginsNote,
  icon,
  side = 'top',
  onActiveChange,
  onSelect,
  onDrill
}: {
  items: MentionItem[]
  active: number
  loading: boolean
  pluginsNote?: 'loading' | 'unreadable' | null
  /** A session item's icon. */
  icon: (item: Extract<MentionItem, { kind: 'item' }>) => React.ReactNode
  side?: 'top' | 'bottom'
  onActiveChange: (index: number) => void
  onSelect: (item: MentionItem) => void
  onDrill: (folder: Extract<MentionItem, { kind: 'file' }>) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const selected = items[active]

  useEffect(() => {
    listRef.current?.querySelector('[data-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  return (
    <div
      className={cn('absolute inset-x-0 z-10 overflow-hidden rounded-xl border bg-popover shadow-md', side === 'top' ? 'bottom-full mb-2' : 'top-full mt-2')}
      onMouseDown={(e) => e.preventDefault()}
    >
      <Command
        shouldFilter={false}
        loop
        value={selected?.key ?? ''}
        onValueChange={(value) => {
          const index = items.findIndex((i) => i.key === value)
          if (index !== -1) onActiveChange(index)
        }}
      >
        <CommandList ref={listRef} className="max-h-80">
          {loading ? (
            <div className="flex items-center justify-center py-6">
              <Spinner />
            </div>
          ) : (
            !pluginsNote && <CommandEmpty>Nothing matches.</CommandEmpty>
          )}
          {MENTION_GROUPS.map((group) => {
            const rows = items.filter((i) => i.group === group)
            const note = group === 'Plugins' ? pluginsNote : null
            if (!rows.length && !note) return null
            return (
              <CommandGroup key={group} heading={group}>
                {note && (
                  <div className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
                    {note === 'loading' ? <Spinner className="size-3.5" /> : <TriangleAlertIcon aria-hidden className="size-3.5 shrink-0 text-warning" />}
                    {note === 'loading' ? 'Reading Codex’s plugins…' : 'Codex’s plugins could not be read'}
                  </div>
                )}
                {rows.map((item) => (
                  // The primitive ends every row with a hidden check mark; nothing here is checked, so it only takes room.
                  <CommandItem key={item.key} value={item.key} className="[&>svg:last-child]:hidden" onSelect={() => onSelect(item)}>
                    {item.kind === 'plugin' ? (
                      <PluginIcon plugin={item.plugin} />
                    ) : item.kind === 'file' ? (
                      item.file.type === 'dir' ? (
                        <FolderIcon className="text-muted-foreground" />
                      ) : (
                        <FileTypeIcon file={item.file.file} className="size-4" />
                      )
                    ) : (
                      icon(item)
                    )}
                    <span className="max-w-3/5 shrink-0 truncate">
                      {item.title}
                      {/* A folder reads as one, like "@src/" opens it. */}
                      {isFolder(item) && <span className="text-muted-foreground">/</span>}
                    </span>
                    {item.kind !== 'file' && item.attached && <PaperclipIcon className="size-3 shrink-0 text-muted-foreground" aria-label="In the message" />}
                    {/* A path loses its start when it does not fit: the folders nearest the file stay in sight. */}
                    <span dir={item.kind === 'file' ? 'rtl' : undefined} className="min-w-0 flex-1 truncate pl-2 text-right text-xs text-muted-foreground">
                      <span dir="ltr">{item.fact}</span>
                    </span>
                    {/* Into the highlighted folder (→ does the same, ← comes back): only that row gives room to it. */}
                    {isFolder(item) && item.key === selected?.key && (
                      <button
                        type="button"
                        className="-my-1 -mr-1 shrink-0 rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                        aria-label={`Open ${item.title}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          onDrill(item)
                        }}
                      >
                        <ChevronRightIcon className="size-3.5" />
                      </button>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
            )
          })}
        </CommandList>
      </Command>
    </div>
  )
}
