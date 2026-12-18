import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@renshi/design/components/alert-dialog'
import { Button } from '@renshi/design/components/button'
import { agentAccessWarning } from '../../../shared/extension-copy'
import { ExtensionCallout } from '../ExtensionCallout'
import { ExtensionIcon } from '../ExtensionIcon'

/**
 * "Let agents use 1Password in Work?" (4f, 4g): asked once when "Agents can use it" is turned on, saying plainly what it
 * means: harder for a password manager. Cancel is the easy button (it holds the focus); the switch stays off until
 * "Let agents use it". Turning it off again asks nothing.
 */
export function AgentAccessDialog({
  target,
  identity,
  projects,
  onAnswer
}: {
  /** The extension asked about (null: closed). */
  target: { id: string; name: string; icon?: string } | null
  identity: string
  /** The projects the identity is given to, by name. */
  projects: string[]
  onAnswer: (yes: boolean) => void
}) {
  // The words stay while the dialog fades out.
  const [shown, setShown] = useState(target)
  if (target && target !== shown) setShown(target)
  const words = shown ? agentAccessWarning(shown, identity, projects) : null
  return (
    <AlertDialog open={!!target} onOpenChange={(open) => !open && onAnswer(false)}>
      <AlertDialogContent className="data-[size=default]:sm:max-w-md" {...(words?.heading && { 'aria-describedby': undefined })}>
        <AlertDialogHeader>
          <div className="flex items-center gap-3">
            <ExtensionIcon icon={shown?.icon} className="size-6" />
            <AlertDialogTitle>{words?.title}</AlertDialogTitle>
          </div>
          {words && !words.heading && <AlertDialogDescription>{words.lines.join(' ')}</AlertDialogDescription>}
        </AlertDialogHeader>
        {words?.heading && (
          <ExtensionCallout title={words.heading}>
            {words.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </ExtensionCallout>
        )}
        <p className="text-xs text-muted-foreground">{words?.scope}</p>
        <AlertDialogFooter>
          <AlertDialogCancel autoFocus>Cancel</AlertDialogCancel>
          <Button onClick={() => onAnswer(true)}>Let agents use it</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
