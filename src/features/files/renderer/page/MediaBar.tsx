import { ImageIcon, TriangleAlertIcon, XIcon } from 'lucide-react'
import { Button } from '@renshi/design/components/button'
import { Spinner } from '@renshi/design/components/spinner'
import { keepFocus } from './keep-focus'
import type { MediaMessage } from './media-note'
import { StatusBar } from './StatusBar'

const ICONS = { busy: <Spinner aria-hidden />, refused: <TriangleAlertIcon />, offer: <ImageIcon /> }

/** What a document's media need said, in one line under the strip of its state (`mediaMessage`). */
export function MediaBar({ message, onSave, onDismiss }: { message: MediaMessage; onSave: () => void; onDismiss: () => void }) {
  return (
    <StatusBar
      tone={message.tone === 'refused' ? 'error' : 'neutral'}
      icon={ICONS[message.tone]}
      actions={
        message.tone !== 'busy' && (
          <>
            {message.save && (
              <Button variant="outline" size="xs" onMouseDown={keepFocus} onClick={onSave}>
                {message.save.label}
              </Button>
            )}
            <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onMouseDown={keepFocus} onClick={onDismiss}>
              <XIcon />
            </Button>
          </>
        )
      }
    >
      {/* A reason is read to its end, on a second line where the page is narrow. */}
      <span className="whitespace-normal">{message.words}</span>
    </StatusBar>
  )
}
