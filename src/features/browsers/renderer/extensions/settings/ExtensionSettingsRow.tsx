import { useState } from 'react'
import { ChevronDownIcon, ChevronUpIcon, EllipsisIcon, PinIcon, RotateCwIcon, SlidersHorizontalIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
import { Spinner } from '@renshi/design/components/spinner'
import { Switch } from '@renshi/design/components/switch'
import { MiddleText } from '@/components/MiddleText'
import { cn } from '@/lib/utils'
import type { ExtensionGap } from '../../../shared'
import { lowerFirst } from '../../../shared/extension-copy'
import { ExtensionIcon } from '../ExtensionIcon'
import type { ExtensionRowModel } from './extension-rows'

/** The list's columns after the name: "Agents can use it", "On", ⋯ (the header and every row). */
export const AGENTS_COLUMN = 'flex w-29 shrink-0 justify-center'
export const ON_COLUMN = 'flex w-9 shrink-0 justify-center'
export const MORE_COLUMN = 'w-7 shrink-0'

/** What a row's controls do (IdentityExtensions applies them). */
export interface ExtensionRowActions {
  on(on: boolean): void
  agents(on: boolean): void
  pinned(on: boolean): void
  options(): void
  checkUpdate(): void
  review(): void
  reload(): void
  remove(): void
}

/**
 * One extension on an identity's page (4a): its icon, name and pin, its line (version, folder, Off, a waiting update),
 * "n features don’t work in Renshi" opening what and why in place (4e), Review or Reload, the two switches and ⋯ (4i:
 * the pin, Options, Check for an update, Remove…; nothing about agents: that is the switch, in view).
 */
export function ExtensionSettingsRow({
  row,
  gaps,
  identity,
  flash,
  actions
}: {
  row: ExtensionRowModel
  gaps: ExtensionGap[]
  /** The identity's name, for "Remove from Work…". */
  identity: string
  /** Just turned on for agents (4h): the row is tinted for a moment. */
  flash?: boolean
  actions: ExtensionRowActions
}) {
  const [open, setOpen] = useState(false)
  const detailId = `extension-gaps-${row.id}`
  return (
    <div className={cn('flex flex-col transition-colors duration-700', flash && 'bg-muted/50')}>
      <div className="flex min-h-14 items-center gap-3 py-2 pr-2 pl-4">
        <ExtensionIcon icon={row.icon} off={!row.on} className="size-6" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className={cn('truncate text-sm font-medium', !row.on && 'text-muted-foreground')}>{row.name}</span>
            {row.pinned && <PinIcon role="img" aria-label="Pinned to the toolbar" className="size-3.5 shrink-0 text-muted-foreground" />}
          </div>
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <span className="flex min-w-0 items-center">
              {row.line.map((part, i) => (
                <span key={i} className={cn('flex min-w-0 whitespace-pre', !part.path && 'shrink-0')}>
                  {i > 0 && ' · '}
                  {part.path ? <MiddleText text={part.text} tail={24} tooltip={part.text} /> : part.text}
                </span>
              ))}
            </span>
            {row.gaps && (
              <button
                type="button"
                className="flex shrink-0 items-center gap-1 rounded-sm font-medium text-warning-text outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                aria-expanded={open}
                aria-controls={detailId}
                onClick={() => setOpen(!open)}
              >
                <TriangleAlertIcon aria-hidden className="size-3" />
                {row.gaps}
                {open ? <ChevronUpIcon aria-hidden className="size-3" /> : <ChevronDownIcon aria-hidden className="size-3" />}
              </button>
            )}
          </div>
          {row.error && <p className="text-xs text-destructive">{row.error}</p>}
        </div>
        {row.action === 'review' && (
          <Button variant="outline" size="sm" onClick={actions.review}>
            Review
          </Button>
        )}
        {row.action === 'reload' && (
          <Button variant="outline" size="sm" onClick={actions.reload}>
            <RotateCwIcon data-icon="inline-start" />
            Reload
          </Button>
        )}
        <span className={AGENTS_COLUMN}>
          <Switch aria-label={`Agents can use ${row.name}`} checked={row.agents} disabled={row.agentsDisabled} onCheckedChange={actions.agents} />
        </span>
        <span className={ON_COLUMN}>
          <Switch aria-label={`${row.name} is on`} checked={row.on} onCheckedChange={actions.on} />
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className={MORE_COLUMN} aria-label={`${row.name}: more`}>
              <EllipsisIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuCheckboxItem checked={row.pinned} onCheckedChange={(on) => actions.pinned(on)}>
                Pinned to the toolbar
              </DropdownMenuCheckboxItem>
            </DropdownMenuGroup>
            {(row.options || row.store) && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  {row.options && (
                    <DropdownMenuItem disabled={!row.on} onSelect={actions.options}>
                      <SlidersHorizontalIcon />
                      Options
                    </DropdownMenuItem>
                  )}
                  {row.store && (
                    <DropdownMenuItem onSelect={actions.checkUpdate}>
                      <RotateCwIcon />
                      Check for an update
                    </DropdownMenuItem>
                  )}
                </DropdownMenuGroup>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem variant="destructive" onSelect={actions.remove}>
                <Trash2Icon />
                Remove from {identity}…
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {open && (
        <div id={detailId} className="flex flex-col gap-1.5 pr-4 pb-3.5 pl-13 text-2sm">
          {gaps.map((gap) => (
            <div key={gap.what} className="flex flex-col gap-1.5">
              <p>
                <span className="font-semibold">Doesn’t work:</span> {lowerFirst(gap.what)} {gap.why}
              </p>
              {gap.works && <p className="text-muted-foreground">Works: {lowerFirst(gap.works)}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** An extension being added (4d): its line says how far, Cancel stops it; its switches and ⋯ come once it is added. */
export function AddingExtensionRow({ name, line, onCancel }: { name: string; line: string; onCancel: () => void }) {
  return (
    <div className="flex min-h-14 items-center gap-3 py-2 pr-2 pl-4" aria-busy>
      <ExtensionIcon className="size-6" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">{line}</span>
      </div>
      <Button variant="ghost" size="sm" onClick={onCancel}>
        Cancel
      </Button>
      <span className={AGENTS_COLUMN} />
      <span className={ON_COLUMN}>
        <Spinner aria-label={`Adding ${name}`} className="text-muted-foreground" />
      </span>
      <span className={MORE_COLUMN} />
    </div>
  )
}
