# A page for writing: create, edit, reply

A form that keeps what is typed, says what is wrong where it is wrong, and stays filled when the service refuses.

- **Create** or edit several fields: a page of its own (`/new`), like this one. **Change one field** of an open item: edit it where it stands, saved on blur or on pick, no form. **Reply**: the same parts under the last message, opened by a Reply button, with the focus in it, and scrolled so that its Send button shows too.
- The draft lives in `useStored` (one per thing written: `'reply:' + id`), or in the service's drafts when it has them. It goes when it is sent, and Cancel on a filled form keeps it.
- The form is one column, and what acts on it (Add Cc, Send, Discard) is in that column or on its edge, never at the far side of a wide window.
- What cannot be taken back (a message sent) says so in its button ("Send reply") and, when it is easy to press by mistake, waits a few seconds with Undo before it calls the service.
- A reply left half written is there again when its item is opened again, in the same place: "Draft saved" is not enough when it can only be found in Drafts. The quoted text is added on sending, not put in the field.
- A field that turns text into chips counts what is in it when the field is left, whatever the key, and when the form is sent: `people.tsx` below.

```tsx
// form.tsx
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router'
import { Alert, AlertDescription, AlertTitle, Button, Field, FieldError, FieldGroup, FieldLabel, Input, Spinner, Textarea, toast, ViewLayout, ViewLayoutContent, ViewLayoutMain } from '@renshi/ui'
import { setTitle, useStored } from '@renshi/app'
import { createRequest } from './data'

const EMPTY = { title: '', body: '' }

export function NewRequest() {
  const navigate = useNavigate()
  // Kept as the user types: leaving the page loses nothing.
  const [draft, setDraft, loaded] = useStored('draft', EMPTY)
  const [problems, setProblems] = useState<Partial<typeof EMPTY>>({})
  const [failed, setFailed] = useState<string>()
  const [saving, setSaving] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => setTitle('New request'), [])

  const set = (name: keyof typeof EMPTY, value: string) => {
    setDraft({ ...draft, [name]: value })
    if (problems[name]) setProblems({ ...problems, [name]: undefined })
  }
  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (saving) return
    const found: typeof problems = {}
    if (!draft.title.trim()) found.title = 'Add a title'
    setProblems(found)
    const first = Object.keys(found)[0]
    if (first) return form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus()
    setSaving(true)
    setFailed(undefined)
    try {
      const id = await createRequest(draft)
      setDraft(EMPTY)
      toast.success('Request created')
      navigate('/requests/' + id, { replace: true })
    } catch (err) {
      // What was typed stays; the same button tries again.
      setFailed((err as Error).message)
      setSaving(false)
    }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit()
  }
  if (!loaded) return null

  return (
    <ViewLayout>
      <ViewLayoutMain>
        <ViewLayoutContent>
          <form ref={form} noValidate onSubmit={submit} onKeyDown={onKeyDown} className="mx-auto w-full max-w-2xl">
            <FieldGroup>
              <Field data-invalid={!!problems.title}>
                <FieldLabel htmlFor="title">Title</FieldLabel>
                <Input id="title" name="title" autoFocus value={draft.title} aria-invalid={!!problems.title} onChange={(e) => set('title', e.target.value)} />
                {problems.title && <FieldError>{problems.title}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="body">Details</FieldLabel>
                <Textarea id="body" name="body" className="min-h-40" value={draft.body} onChange={(e) => set('body', e.target.value)} />
              </Field>
              {failed && (
                <Alert variant="destructive">
                  <AlertTitle>Not created</AlertTitle>
                  <AlertDescription>{failed}</AlertDescription>
                </Alert>
              )}
              <div className="flex gap-2">
                <Button type="submit" disabled={saving}>{saving && <Spinner data-icon="inline-start" />}Create request</Button>
                <Button type="button" variant="ghost" onClick={() => navigate('/requests')}>Cancel</Button>
              </div>
            </FieldGroup>
          </form>
        </ViewLayoutContent>
      </ViewLayoutMain>
    </ViewLayout>
  )
}
```

## People: contacts and typed addresses

`loadContacts(q)` → `{ name, email }[]`. On send, text still in the field (`onPending`) is a problem to say ("nope" is not an email address), never dropped.

```tsx
// people.tsx
import { useRef, useState } from 'react'
import { Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxContent, ComboboxItem, ComboboxList, ComboboxValue, Field, FieldError, FieldLabel } from '@renshi/ui'
import { useQuery } from '@renshi/app'
import { loadContacts, type Person } from './data'

const ADDRESS = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/
const label = (p: Person) => p.name || p.email

/**
 * People as chips: picked among the contacts, or an address typed or pasted. An address counts as soon as the field is
 * left, whatever the key; what is not one stays in the field and is said. `onPending`: text not turned into a person yet.
 */
export function PeopleField({ id, title, value, onChange, problem, onPending, autoFocus }: { id: string; title: string; value: Person[]; onChange: (people: Person[]) => void; problem?: string; onPending?: (text: string) => void; autoFocus?: boolean }) {
  const anchor = useRef<HTMLDivElement>(null)
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState<string>()
  const text = typed.trim()
  const { data } = useQuery(() => (text ? loadContacts(text) : Promise.resolve([])), [text])
  const found = text ? (data ?? []).filter((p) => !value.some((v) => v.email === p.email)).slice(0, 6) : []
  const options = ADDRESS.test(text) && !found.some((p) => p.email === text) ? [{ name: '', email: text }, ...found] : found

  const show = (next: string) => {
    setTyped(next)
    setWrong(undefined)
    onPending?.(next.trim())
  }
  /** Every address of the text becomes a person; the rest stays in the field. */
  const take = (all: string, say: boolean) => {
    const parts = all.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean)
    const people = parts.map((p) => ({ name: p.match(/^(.*?)\s*<.+>$/)?.[1] ?? '', email: p.match(/<(.+)>$/)?.[1] ?? p })).filter((p) => ADDRESS.test(p.email) && !value.some((v) => v.email === p.email))
    const left = parts.filter((p) => !ADDRESS.test(p.match(/<(.+)>$/)?.[1] ?? p)).join(', ')
    if (people.length) onChange([...value, ...people])
    show(left)
    if (left && say) setWrong(`“${left}” is not an email address`)
  }

  return (
    <Field data-invalid={!!(problem ?? wrong)}>
      <FieldLabel htmlFor={id}>{title}</FieldLabel>
      <Combobox
        multiple
        autoHighlight
        filter={null}
        items={options}
        value={value}
        onValueChange={(people: Person[]) => { onChange(people); show('') }}
        inputValue={typed}
        onInputValueChange={(next, { reason }) => { if (reason === 'input-change') (/[,;\n]/.test(next) ? take(next, true) : show(next)) }}
        itemToStringLabel={label}
        isItemEqualToValue={(a: Person, b: Person) => a.email === b.email}
      >
        <ComboboxChips ref={anchor}>
          <ComboboxValue>
            {(people: Person[]) => people.map((p) => <ComboboxChip key={p.email} title={p.email} className="max-w-full"><span className="min-w-0 truncate">{label(p)}</span></ComboboxChip>)}
          </ComboboxValue>
          <ComboboxChipsInput id={id} name={id} autoFocus={autoFocus} aria-invalid={!!(problem ?? wrong)} placeholder={value.length ? undefined : 'Name or address'} onBlur={() => text && take(text, true)} />
        </ComboboxChips>
        <ComboboxContent anchor={anchor} className={options.length ? undefined : 'hidden'}>
          <ComboboxList>
            {(p: Person) => (
              <ComboboxItem key={p.email} value={p}>
                <span className="truncate">{label(p)}</span>
                {p.name && <span className="truncate text-xs text-muted-foreground">{p.email}</span>}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {(problem ?? wrong) && <FieldError>{problem ?? wrong}</FieldError>}
    </Field>
  )
}
```
