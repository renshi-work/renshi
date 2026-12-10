import { useEffect, useState } from 'react'
import { transcriptSelection, type TranscriptSelection } from '@/chat/transcript/transcript-quote'

/**
 * The passage of the transcript the user has selected (`transcriptSelection`), followed through `selectionchange`
 * (settled for 150 ms) and taken at once when the pointer lets go; none while a drag is still selecting. Off
 * (`enabled` false) it keeps the last one, so the comment form keeps its passage once the field takes the focus.
 */
export function useTranscriptSelection(container: HTMLElement | null, enabled: boolean): [TranscriptSelection | null, () => void] {
  const [selection, setSelection] = useState<TranscriptSelection | null>(null)
  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let pressed = false
    const read = () => {
      clearTimeout(timer)
      setSelection(container ? transcriptSelection(container) : null)
    }
    const onChange = () => {
      clearTimeout(timer)
      if (!pressed) timer = setTimeout(read, 150)
    }
    const onDown = (e: PointerEvent) => {
      if (container?.contains(e.target as Node)) pressed = true
    }
    const onUp = () => {
      if (!pressed) return
      pressed = false
      // After the click that ends the selection has been handled (a click inside it collapses it).
      timer = setTimeout(read, 0)
    }
    document.addEventListener('selectionchange', onChange)
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointerup', onUp, true)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', onChange)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointerup', onUp, true)
    }
  }, [container, enabled])
  return [selection, () => setSelection(null)]
}
