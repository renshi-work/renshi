import { useState } from 'react'
import { useNavigate } from 'react-router'
import {
  Button,
  Checkbox,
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
  NativeSelectOption,
  Spinner,
  Textarea,
  toast
} from '@renshi/ui'
import { useQuery } from '@renshi/app'
import { ado } from './data'
import { itemPath } from './items'
import { asAdoError, Said } from './parts'
import { useApp } from './shared'
import type { AdoError, Scope } from './types'

/** The types a new work item most often is, the process' word for a story first. */
const LIKELY = ['User Story', 'Product Backlog Item', 'Requirement', 'Issue', 'Bug', 'Task']

/**
 * New work item: a type, a title, a project of those on screen, the team's area and iteration. A bug gets its repro
 * steps. Everything else is set on the work item afterwards.
 */
export function NewItemDialog({ open, onOpenChange, project, onCreated }: { open: boolean; onOpenChange: (open: boolean) => void; project?: string; onCreated: () => void }) {
  const { scope = [], me } = useApp()
  const navigate = useNavigate()
  const [picked, setPicked] = useState<Scope>()
  const [type, setType] = useState<string>()
  const [title, setTitle] = useState('')
  const [repro, setRepro] = useState('')
  const [mine, setMine] = useState(true)
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<AdoError>()

  // A project can be there with several teams: the team decides the area and iteration.
  const team = (picked && scope.find((s) => s.project === picked.project && s.team === picked.team)) ?? scope.find((s) => s.project === project) ?? scope[0]
  const shared = (p: string) => scope.filter((s) => s.project === p).length > 1
  const types = useQuery(async () => (open && team ? (await ado.types(team.project)).filter((t) => !t.disabled) : []), [open, team?.project], { key: 'types', fresh: 10 * 60_000 })
  const plan = useQuery(async () => (open && team ? ado.planning(team) : undefined), [open, team?.project, team?.team], { key: 'planning', fresh: 5 * 60_000 })
  const names = (types.data ?? []).map((t) => t.name)
  const chosen = type && names.includes(type) ? type : (LIKELY.find((n) => names.includes(n)) ?? names[0])
  const bug = types.data?.find((t) => t.name === chosen)?.kind === 'bug'

  const close = (next: boolean) => {
    onOpenChange(next)
    if (next) return
    setTitle('')
    setRepro('')
    setRefused(undefined)
  }
  const submit = async () => {
    if (!title.trim() || !team || !chosen) return
    setBusy(true)
    setRefused(undefined)
    try {
      const id = await ado.create(team.project, chosen, title, { area: plan.data?.area, iteration: plan.data?.iteration, repro: bug ? repro : undefined, assignee: mine ? me : undefined })
      close(false)
      onCreated()
      toast.success(`Created #${id}`, { action: { label: 'Open', onClick: () => void navigate(itemPath(id)) } })
    } catch (error) {
      setRefused(asAdoError(error))
    }
    setBusy(false)
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-sm">New work item</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <FieldGroup className="gap-3">
            <div className="flex gap-3">
              <Field className="min-w-0 flex-1 gap-1.5">
                <FieldLabel htmlFor="new-type">Type</FieldLabel>
                <NativeSelect id="new-type" className="w-full" value={chosen ?? ''} onChange={(e) => setType(e.target.value)} disabled={!names.length}>
                  {names.map((n) => (
                    <NativeSelectOption key={n} value={n}>
                      {n}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              {scope.length > 1 && (
                <Field className="min-w-0 flex-1 gap-1.5">
                  <FieldLabel htmlFor="new-project">Project</FieldLabel>
                  <NativeSelect id="new-project" className="w-full" value={team ? String(scope.indexOf(team)) : ''} onChange={(e) => setPicked(scope[Number(e.target.value)])}>
                    {scope.map((s, i) => (
                      <NativeSelectOption key={`${s.project}:${s.team}`} value={String(i)}>
                        {shared(s.project) ? `${s.project} › ${s.team}` : s.project}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              )}
            </div>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="new-title">Title</FieldLabel>
              <Input id="new-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            {bug && (
              <Field className="gap-1.5">
                <FieldLabel htmlFor="new-repro">Repro steps</FieldLabel>
                <Textarea id="new-repro" rows={5} value={repro} onChange={(e) => setRepro(e.target.value)} />
              </Field>
            )}
            <Field orientation="horizontal" className="gap-2">
              <Checkbox id="new-mine" checked={mine} onCheckedChange={(v) => setMine(v === true)} />
              <FieldLabel htmlFor="new-mine" className="font-normal">
                Assign to me
              </FieldLabel>
            </Field>
            {plan.data && (
              <span className="truncate text-muted-foreground">
                {plan.data.area} · {plan.data.iteration}
              </span>
            )}
          </FieldGroup>
          {(refused || types.error) && (
            <div role="alert" className="flex flex-col gap-1 text-sm">
              <span className="text-destructive">{refused ? (refused.kind === 'refused' ? 'Azure DevOps refused the work item.' : refused.message) : types.error}</span>
              {refused && <Said lines={refused.said} />}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !title.trim() || !chosen}>
              {busy && <Spinner data-icon="inline-start" />}
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
