import { CircleQuestionMarkIcon } from 'lucide-react'
import type { Attachable } from '../../../shared/attachables'
import { NEEDS_NEWER } from '../../../shared/core/newer'
import type { RendererKind } from './kind'

/** An Attachable of a kind only a newer Renshi knows: a quiet pill, which opens nothing and is offered nowhere. */
export const unknownRendererKind: RendererKind<Attachable> = {
  label: NEEDS_NEWER,
  icon: CircleQuestionMarkIcon,
  tabLabel: () => '',
  summary: () => '',
  reveal: () => ({ tab: 'captures' }),
  open: () => () => {},
  pill: {
    Icon: function UnknownIcon({ className }) {
      return <CircleQuestionMarkIcon className={className} />
    },
    Details: function UnknownDetails() {
      return <span className="max-w-56 px-1 pb-0.5 text-muted-foreground">A newer Renshi made this. Update Renshi to see it.</span>
    }
  }
}
