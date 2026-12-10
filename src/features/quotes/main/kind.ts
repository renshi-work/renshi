import type { MainKind } from '../../../main/attachables/kind'
import type { TranscriptQuote } from '../shared'
import { quotePrompt } from './quotes'

/** A reply on a passage of the chat, as main sees it: the passage and the comment for the agent (quote.json in its folder). */
export const quoteKind: MainKind<TranscriptQuote> = {
  folder: 'quotes',
  prompt: (a) => quotePrompt(a),
  mainFile: (a) => a.dir
}
