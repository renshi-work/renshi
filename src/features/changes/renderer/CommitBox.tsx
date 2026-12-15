import { useEffect, useRef, useState } from 'react'
import { ChevronDownIcon, GitCommitHorizontalIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { ButtonGroup } from '@renshi/design/components/button-group'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Spinner } from '@renshi/design/components/spinner'
import { Textarea } from '@renshi/design/components/textarea'
import { errorMessage } from '@/lib/errors'
import { shortcutLabel } from '@/lib/shortcuts'
import { ignore, report } from '@/lib/report'
import { changesClient } from './client'

/** Commit message and the Commit / Commit and push button for the selected files. */
export function CommitBox({
  sessionId,
  paths,
  focusKey,
  branch,
  onDone
}: {
  sessionId: string
  /** What gets committed. */
  paths: string[]
  /** Named on the button when the session works in the project folder: the commit lands on the user's own branch. */
  branch?: string
  /** Changes when something asks to focus the message (the strip's Commit button). */
  focusKey: number
  onDone: () => void
}) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState<'commit' | 'push' | null>(null)
  const [error, setError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (focusKey) input.current?.focus()
  }, [focusKey])

  const run = async (andPush: boolean) => {
    setBusy(andPush ? 'push' : 'commit')
    setError('')
    try {
      await changesClient.commit(sessionId, message, paths)
      setMessage('')
      onDone()
      if (andPush) {
        // Once committed this box is hidden, so a refused push says so in a toast; its Push stays under the message box.
        const pushed = changesClient.push(sessionId)
        report(pushed, 'Could not push')
        await pushed.then(onDone, ignore)
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const disabled = !!busy || !message.trim() || !paths.length

  return (
    <div className="flex flex-col gap-2 border-t p-3">
      <Textarea
        ref={input}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !disabled) {
            e.preventDefault()
            void run(e.shiftKey)
          }
        }}
        placeholder="Commit message"
        rows={2}
        className="min-h-14 resize-none text-xs"
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <ButtonGroup className="w-full">
        <Button size="sm" className="min-w-0 flex-1 shrink" disabled={disabled} onClick={() => void run(false)} title={shortcutLabel('mod+enter')}>
          {busy === 'commit' ? <Spinner data-icon="inline-start" /> : <GitCommitHorizontalIcon data-icon="inline-start" />}
          <span className="truncate">
            Commit {paths.length} file{paths.length === 1 ? '' : 's'}
            {branch && ` to ${branch}`}
          </span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" disabled={disabled} aria-label="More commit options">
              {busy === 'push' ? <Spinner /> : <ChevronDownIcon />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => void run(true)}>Commit and push ({shortcutLabel('mod+shift+enter')})</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </ButtonGroup>
    </div>
  )
}
