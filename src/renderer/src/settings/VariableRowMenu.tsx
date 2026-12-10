import { EllipsisIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'

/** A Variables grid row's ⋯: edit name, description and secrecy; delete it. */
export function VariableRowMenu({
  name,
  deleteLabel = 'Delete',
  onEdit,
  onDelete
}: {
  name: string
  deleteLabel?: string
  onEdit: () => void
  /** Unset: nothing to delete from here. */
  onDelete?: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label={`${name} actions`}>
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onEdit}>
          <PencilIcon />
          Edit…
        </DropdownMenuItem>
        {onDelete && (
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            <Trash2Icon />
            {deleteLabel}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
