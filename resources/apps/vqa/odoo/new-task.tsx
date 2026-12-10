import { useState } from 'react'
import { useNavigate } from 'react-router'
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
  Spinner,
  toast
} from '@renshi/ui'
import { odoo } from './data'
import { useOdooBasics } from './menu'
import { asOdooError, isRefusal, PersonMark, Said } from './parts'
import { useOdoo } from './shared'
import type { OdooError, Project } from './types'

/**
 * New task: a title, a project, the user as assignee. Odoo puts it in the project's first stage; everything else is set
 * on the task afterwards. `project`: the one on screen (a board's), else the first starred one.
 */
export function NewTaskDialog({ open, onOpenChange, project, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; project?: number; onCreated: () => void }) {
  const { scope = [] } = useOdoo()
  const { me, projects = [] } = useOdooBasics()
  const navigate = useNavigate()
  const listed = projects.filter((p) => !scope.length || scope.includes(p.id) || p.id === project)
  const first = project ?? (listed.find((p) => p.favorite) ?? listed[0])?.id
  const [title, setTitle] = useState('')
  const [picked, setPicked] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<OdooError>()
  const projectId = picked ?? first
  const name = listed.find((p) => p.id === projectId)?.name

  const close = (open: boolean) => {
    onOpenChange(open)
    if (open) return
    setTitle('')
    setPicked(undefined)
    setRefused(undefined)
  }
  const submit = async () => {
    if (!title.trim() || !projectId) return
    setBusy(true)
    setRefused(undefined)
    try {
      const id = await odoo.createTask(title, projectId)
      close(false)
      onCreated()
      toast.success(`Created #${id}${name ? ` in ${name}` : ''}`, { action: { label: 'Open', onClick: () => void navigate(`/tasks/${id}`) } })
    } catch (error) {
      setRefused(asOdooError(error))
    }
    setBusy(false)
  }

  // By company when there are several.
  const companies = [...new Set(listed.map((p) => p.company?.name ?? ''))]
  const option = (p: Project) => (
    <NativeSelectOption key={p.id} value={p.id}>
      {p.name}
    </NativeSelectOption>
  )

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New task</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <FieldGroup className="gap-3">
            <Field className="gap-1.5">
              <FieldLabel htmlFor="new-title">Title</FieldLabel>
              <Input id="new-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="new-project">Project</FieldLabel>
              <NativeSelect id="new-project" className="w-full" value={projectId ?? ''} onChange={(e) => setPicked(Number(e.target.value))}>
                {companies.length > 1
                  ? companies.map((c) => (
                      <NativeSelectOptGroup key={c} label={c || 'Every company'}>
                        {listed.filter((p) => (p.company?.name ?? '') === c).map(option)}
                      </NativeSelectOptGroup>
                    ))
                  : listed.map(option)}
              </NativeSelect>
            </Field>
            <Field className="gap-1.5">
              <FieldLabel>Assignee</FieldLabel>
              <span className="flex h-8 items-center gap-2 text-sm">
                <PersonMark person={me ?? null} />
                Me
              </span>
            </Field>
          </FieldGroup>
          {refused && (
            <div role="alert" className="flex flex-col gap-1 text-sm">
              <span className="text-destructive">{isRefusal(refused) ? 'Odoo refused the task.' : refused.message}</span>
              <Said lines={refused.said} />
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !title.trim() || !projectId}>
              {busy && <Spinner data-icon="inline-start" />}
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
