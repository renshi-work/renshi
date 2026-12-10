import { useContext, useEffect, useLayoutEffect, useRef } from 'react'
import { RevealContext } from '@/chat/transcript/transcript-quote'

/**
 * For a fold or row of the transcript: opens it (`open`) when an item it holds is to be shown (the chat's
 * `Revealer`, a sent reply's pill clicked), also when it mounts during one (a row inside a fold that just opened).
 * `holds` names those items.
 */
export function useRevealItem(holds: (itemId: string) => boolean, open: () => void) {
  const revealer = useContext(RevealContext)
  const latest = useRef({ holds, open })
  useLayoutEffect(() => {
    latest.current = { holds, open }
  })
  useEffect(() => {
    if (!revealer) return
    const reveal = (itemId: string | null) => {
      if (itemId && latest.current.holds(itemId)) latest.current.open()
    }
    reveal(revealer.pending())
    return revealer.listen(reveal)
  }, [revealer])
}
