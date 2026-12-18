import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, CopyIcon, FolderIcon, GitBranchIcon, GitBranchPlusIcon } from 'lucide-react'
import type { CopyBranch } from '../../../../shared/core/sessions'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { BranchStep } from '@/chat/composer/BranchStep'
import { copyLabel, openingStep, previousStep, type PlaceChoice, type PlaceStep } from '@/chat/composer/place-menu'
import type { ProjectBranches } from '@/chat/composer/use-project-branches'

/** The pill's icon: a folder for the project folder, branch-plus for a new branch, a branch for an existing one. */
export function PlaceIcon({ choice }: { choice: PlaceChoice }) {
  if (choice.kind === 'folder') return <FolderIcon data-icon="inline-start" />
  return 'existing' in choice.copy ? <GitBranchIcon data-icon="inline-start" /> : <GitBranchPlusIcon data-icon="inline-start" />
}

/** The headings of steps 2 and 3, on their back rows. */
const BACK: Record<Exclude<PlaceStep, 'where'>, string> = { kind: 'Separate copy', new: 'New branch from…', existing: 'Existing branch to pick up' }

/**
 * Where a session of a git project works, one step at a time in one menu: the project folder or a separate copy; in a
 * copy, a new branch or an existing one; then which branch. Only a complete choice (the project folder, or a branch in
 * step 3) reaches `onChoose`; going back and forth or closing midway changes nothing. Opens on step 1 with the project
 * folder chosen, on step 2 with a copy. The trigger is the child.
 */
export function PlaceMenu({
  project,
  choice,
  branches,
  onChoose,
  onPicked,
  children
}: {
  project: string
  choice: PlaceChoice
  branches: ProjectBranches
  onChoose: (choice: PlaceChoice) => void
  /** The menu closed after a choice: the keyboard goes back to the message box. */
  onPicked: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<PlaceStep>('where')
  const picked = useRef(false)
  const content = useRef<HTMLDivElement>(null)
  const copy = choice.kind === 'copy' ? choice.copy : undefined

  // A new step's rows replace the old ones: its first row (not the back row) takes the keyboard. Step 3's search takes it itself.
  useEffect(() => {
    if (!open || step === 'new' || step === 'existing') return
    const frame = requestAnimationFrame(() => content.current?.querySelector<HTMLElement>('[role=menuitem]:not([data-back])')?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open, step])

  const choose = (next: PlaceChoice) => {
    picked.current = true
    setOpen(false)
    onChoose(next)
  }
  const go = (next: PlaceStep) => (e: Event) => {
    e.preventDefault()
    setStep(next)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' || step === 'where') return
    e.preventDefault()
    setStep(previousStep(step))
  }

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) return
        picked.current = false
        setStep(openingStep(choice))
      }}
    >
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        ref={content}
        side="top"
        align="start"
        className="w-72"
        aria-label={step === 'where' ? 'Where the session works' : BACK[step]}
        onKeyDown={onKeyDown}
        onCloseAutoFocus={(e) => {
          if (!picked.current) return
          e.preventDefault()
          onPicked()
        }}
      >
        {step === 'where' ? (
          <>
            <DropdownMenuItem onSelect={() => choose({ kind: 'folder' })}>
              <FolderIcon />
              <Lines title="Work in project folder" detail={branches.current && `Branch: ${branches.current}`} />
              {choice.kind === 'folder' && <CheckIcon className="ml-auto" />}
            </DropdownMenuItem>
            <StepItem onSelect={go('kind')} onNext={() => setStep('kind')} checked={!!copy}>
              <CopyIcon />
              <Lines title="Create a separate copy" detail={copy && copyLabel(copy, branches.base)} />
            </StepItem>
          </>
        ) : (
          <>
            <DropdownMenuItem data-back onSelect={go(previousStep(step))}>
              <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ChevronLeftIcon />
                <span className="truncate">{BACK[step]}</span>
              </span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {step === 'kind' ? (
              <>
                <StepItem onSelect={go('new')} onNext={() => setStep('new')} checked={!!copy && !('existing' in copy)}>
                  <GitBranchPlusIcon />
                  <Lines title="Start a new branch from…" detail={copy && !('existing' in copy) ? (copy.base ?? branches.base) : undefined} />
                </StepItem>
                <StepItem onSelect={go('existing')} onNext={() => setStep('existing')} checked={!!copy && 'existing' in copy}>
                  <GitBranchIcon />
                  <Lines title="Pick up an existing branch…" detail={copy && 'existing' in copy ? copy.existing : undefined} />
                </StepItem>
              </>
            ) : (
              <BranchStep
                project={project}
                mode={step}
                copy={copy}
                defaultBase={branches.base}
                onPick={(next: CopyBranch) => choose({ kind: 'copy', copy: next })}
              />
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A row's words: its title, and a second line when there is one. */
function Lines({ title, detail }: { title: string; detail?: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="truncate">{title}</span>
      {detail && (
        <span className="truncate text-xs text-muted-foreground" title={detail}>
          {detail}
        </span>
      )}
    </span>
  )
}

/** A row that leads to the next step: Enter, a click or → goes on. */
function StepItem({ onSelect, onNext, checked, children }: { onSelect: (e: Event) => void; onNext: () => void; checked: boolean; children: ReactNode }) {
  return (
    <DropdownMenuItem
      onSelect={onSelect}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowRight') return
        e.preventDefault()
        onNext()
      }}
    >
      {children}
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {checked && <CheckIcon />}
        <ChevronRightIcon className="text-muted-foreground" />
      </span>
    </DropdownMenuItem>
  )
}
