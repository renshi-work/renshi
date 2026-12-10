import { TextQuoteIcon } from 'lucide-react'
import type { TranscriptQuote } from '../shared'
import type { RendererKind } from '@/attachables/kind'
import { QuoteAttachmentDetails } from './QuoteAttachmentDetails'

/**
 * A reply on a passage of the chat, as the renderer shows it. A click on its pill is the chat's own (`Chat` edits the
 * comment beside an unsent one, shows a sent one's passage): never in a tab, the paperclip or @.
 */
export const quoteRendererKind: RendererKind<TranscriptQuote> = {
  label: 'Reply',
  icon: TextQuoteIcon,
  tabLabel: () => 'Chat',
  summary: (a) => a.comment.replace(/\s+/g, ' '),
  // The chat handles its pill's click; this is only where a stray reveal lands.
  reveal: () => ({ tab: 'captures' }),
  pill: {
    Icon: function QuoteIcon({ className }) {
      return <TextQuoteIcon className={className} />
    },
    Details: function QuoteDetails({ attachable }) {
      return <QuoteAttachmentDetails quote={attachable} />
    }
  }
}
