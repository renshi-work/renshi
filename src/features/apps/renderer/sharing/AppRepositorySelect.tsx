import { useRef } from 'react'
import { FolderGit2Icon, PlusIcon } from 'lucide-react'
import type { AppRepositoryInfo } from '../../shared'
import { Field, FieldLabel } from '@renshi/design/components/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@renshi/design/components/select'

const NEW = ':new'
const ANOTHER = ':another'

/** Where to share an app: the repositories known to hold Renshi apps, then a new one (signed in to GitHub) or any other by its address. */
export function AppRepositorySelect({
  repositories,
  value,
  canCreate,
  onChange,
  onNew,
  onAnother
}: {
  repositories: AppRepositoryInfo[]
  value: AppRepositoryInfo
  canCreate: boolean
  onChange: (id: string) => void
  onNew: () => void
  onAnother: () => void
}) {
  // Opens the other fields once the list has closed: before, the list would take the focus back from them.
  const next = useRef<(() => void) | null>(null)
  const pick = (id: string) => {
    if (id === NEW) next.current = onNew
    else if (id === ANOTHER) next.current = onAnother
    else onChange(id)
  }
  const label = (r: AppRepositoryInfo) => (
    <>
      <span className="truncate">{r.name}</span>
      <span className="text-muted-foreground">
        · {r.apps} {r.apps === 1 ? 'app' : 'apps'}
      </span>
    </>
  )
  return (
    <Field>
      <FieldLabel htmlFor="share-repository">Repository</FieldLabel>
      <Select value={value.id} onValueChange={pick}>
        <SelectTrigger id="share-repository" className="w-full *:data-[slot=select-value]:min-w-0">
          <SelectValue>{label(value)}</SelectValue>
        </SelectTrigger>
        <SelectContent
          position="popper"
          onCloseAutoFocus={(e) => {
            if (!next.current) return
            e.preventDefault()
            next.current()
            next.current = null
          }}
        >
          <SelectGroup>
            {repositories.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                <FolderGit2Icon />
                {label(r)}
              </SelectItem>
            ))}
          </SelectGroup>
          <SelectSeparator />
          <SelectGroup>
            {canCreate && (
              <SelectItem value={NEW}>
                <PlusIcon />
                New repository…
              </SelectItem>
            )}
            <SelectItem value={ANOTHER}>
              <FolderGit2Icon />
              Another repository…
            </SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
    </Field>
  )
}
