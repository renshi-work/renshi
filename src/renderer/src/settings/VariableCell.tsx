import { useState } from 'react'
import { EyeIcon, EyeOffIcon } from 'lucide-react'
import type { VariableCell as Cell } from '../../../shared/variables'
import { Button } from '@renshi/design/components/button'
import { CodeBlockCopyButton } from '@renshi/design/components/code-block'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@renshi/design/components/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@renshi/design/components/popover'
import { cn } from '@/lib/utils'

const MASK = '••••••••'

/** A wider scope's value, shown under the field while a cell is edited. */
export interface ChainLink {
  label: string
  /** Undefined: nothing set there. */
  value?: string
}

/**
 * One scope of one variable in the Variables grid: its value (masked when secret), where an
 * inherited one comes from, or "Missing". A click edits it in place: the field, then the wider
 * scopes it would otherwise inherit from, and Remove override / Remove value.
 */
export function VariableCell({
  name,
  scopeLabel,
  cell,
  secret,
  ownValue,
  chain,
  sourceLabel,
  open,
  onOpenChange,
  onSave,
  onRemove
}: {
  name: string
  /** The column, for the field's label. */
  scopeLabel: string
  cell: Cell
  secret: boolean
  /** The value saved at this scope; undefined when the scope holds no entry. */
  ownValue: string | undefined
  /** The wider scopes, widest first. */
  chain: ChainLink[]
  /** Label of a scope (for "inherited from" and "Overrides …"). */
  sourceLabel: (scope: string) => string
  open: boolean
  onOpenChange: (open: boolean) => void
  onSave: (value: string) => void
  /** Drops this scope's entry; unset when it holds none. */
  onRemove?: () => void
}) {
  const inheritedFrom = chain.some((c) => c.value)
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${name} in ${scopeLabel}`}
          className={cn(
            'flex min-h-12 w-full min-w-0 flex-col justify-center gap-0.5 px-2.5 py-1.5 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50',
            open && 'bg-muted/70'
          )}
        >
          <CellValue cell={cell} secret={secret} sourceLabel={sourceLabel} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="bottom" sideOffset={-44} className="flex w-72 flex-col gap-2 p-2">
        <ValueEditor
          key={String(open)}
          label={`${name} in ${scopeLabel}`}
          value={ownValue ?? ''}
          secret={secret}
          onSave={(value) => {
            onSave(value)
            onOpenChange(false)
          }}
          onCancel={() => onOpenChange(false)}
        />
        {(chain.length > 0 || onRemove) && (
          <div className="flex flex-col gap-1 rounded-md border bg-muted/30 px-2 py-1.5">
            {chain.map((link) => (
              <div key={link.label} className="flex min-w-0 items-center gap-2 text-xs">
                <span className="w-20 shrink-0 truncate text-muted-foreground">{link.label}</span>
                <span className={cn('min-w-0 flex-1 truncate font-mono text-muted-foreground', !link.value && 'opacity-50')}>
                  {link.value ? (secret ? MASK : link.value) : '—'}
                </span>
              </div>
            ))}
            {onRemove && (
              <div>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    onRemove()
                    onOpenChange(false)
                  }}
                >
                  {inheritedFrom ? 'Remove override' : 'Remove value'}
                </Button>
              </div>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

function CellValue({ cell, secret, sourceLabel }: { cell: Cell; secret: boolean; sourceLabel: (scope: string) => string }) {
  switch (cell.state) {
    case 'set':
      return (
        <>
          <span className="truncate font-mono text-xs">{secret ? MASK : cell.value}</span>
          {cell.overrides && <span className="truncate text-xs text-muted-foreground">Overrides {sourceLabel(cell.overrides)}</span>}
        </>
      )
    case 'inherited':
      return (
        <>
          <span className="truncate font-mono text-xs text-muted-foreground">{secret ? MASK : cell.value}</span>
          <span className="truncate text-xs text-muted-foreground">{sourceLabel(cell.from)}</span>
        </>
      )
    case 'missing':
      return (
        <span className="inline-flex h-5 items-center self-start rounded-md border border-dashed border-warning px-1.5 text-xs text-warning">
          Missing
        </span>
      )
    case 'declared':
      return <span className="text-xs text-muted-foreground">No value</span>
    case 'empty':
      return <span className="text-xs text-muted-foreground/40">—</span>
  }
}

/** The value field: Enter saves, Escape cancels; secrets stay masked until revealed. */
function ValueEditor({
  label,
  value,
  secret,
  onSave,
  onCancel
}: {
  label: string
  value: string
  secret: boolean
  onSave: (value: string) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(value)
  const [revealed, setRevealed] = useState(false)
  return (
    <InputGroup>
      <InputGroupInput
        autoFocus
        aria-label={label}
        className="font-mono text-xs"
        placeholder="value"
        spellCheck={false}
        type={secret && !revealed ? 'password' : 'text'}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (draft !== value) onSave(draft)
            else onCancel()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            onCancel()
          }
        }}
      />
      <InputGroupAddon align="inline-end">
        {secret && (
          <InputGroupButton size="icon-xs" aria-label={revealed ? 'Hide value' : 'Show value'} onClick={() => setRevealed((r) => !r)}>
            {revealed ? <EyeOffIcon /> : <EyeIcon />}
          </InputGroupButton>
        )}
        {draft && <CodeBlockCopyButton value={draft} aria-label="Copy value" />}
      </InputGroupAddon>
    </InputGroup>
  )
}
