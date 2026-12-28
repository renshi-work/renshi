import { Button } from '@renshi/design/components/button'
import { FieldError } from '@renshi/design/components/field'
import { CopyDetailsButton } from '@/components/CopyDetailsButton'
import type { ProblemView, ShareAction } from './share-lines'

const LABELS: Record<Exclude<ShareAction, 'copy'>, string> = {
  'sign-in': 'Sign in to GitHub',
  'other-account': 'Sign in with another account',
  create: 'Create it',
  fix: 'Fix with the agent',
  'install-git': 'Install Git',
  'install-gh': 'Install GitHub CLI',
  'install-page': 'Open the install page',
  use: 'Use it'
}

/** Why Share or Publish failed: the line (red, announced), the host's words under it, and the buttons that help. */
export function ShareProblem({ view, disabled, onAction }: { view: ProblemView; disabled?: boolean; onAction: (action: Exclude<ShareAction, 'copy'>) => void }) {
  const button = (action: ShareAction) =>
    action === 'copy' ? (
      view.details && <CopyDetailsButton key={action} details={view.details} />
    ) : (
      <Button key={action} type="button" variant="outline" size="xs" disabled={disabled} onClick={() => onAction(action)}>
        {LABELS[action]}
      </Button>
    )
  // A taken name keeps its "Use it" at the end of its line, as before.
  if (view.actions.length === 1 && view.actions[0] === 'use' && !view.details) {
    return (
      <FieldError className="flex items-center wrap-anywhere">
        <span className="mr-2">{view.line}</span>
        {button('use')}
      </FieldError>
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <FieldError className="wrap-anywhere whitespace-pre-line">{view.line}</FieldError>
      {view.details && <p className="line-clamp-3 font-mono text-xs wrap-anywhere whitespace-pre-line text-muted-foreground">{view.details}</p>}
      {view.actions.length > 0 && <div className="flex flex-wrap gap-2">{view.actions.map(button)}</div>}
    </div>
  )
}
