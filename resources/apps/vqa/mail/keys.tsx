import { useNavigate } from 'react-router'
import { useCommands } from '@renshi/app'
import { useCompose } from './compose/compose'
import { useMail } from './shell'

/**
 * Mail's own commands, the "Mail" group of ⌘K and its keys (the usual mail apps'): moving around, going to a box,
 * writing, Undo. Mounted first in the shell, so the list's and the conversation's groups come before it. What acts on
 * a conversation is the conversation's (`conversation.tsx`), on a selection the list's (`list.tsx`).
 */
export function MailCommands() {
  const m = useMail()
  const compose = useCompose()
  const navigate = useNavigate()
  const { rows, thread, focus } = m

  const step = (d: 1 | -1) => {
    if (!rows.length) return
    const at = rows.findIndex((r) => r.thread === (thread ?? focus))
    const next = at < 0 ? rows[d > 0 ? 0 : rows.length - 1] : rows[at + d]
    if (!next) return
    if (thread) m.open(next.thread, { replace: true })
    else m.setFocus(next.thread)
  }
  const current = thread ?? focus
  const toggle = (t: string) => m.setSelection(m.selection.includes(t) ? m.selection.filter((x) => x !== t) : [...m.selection, t])
  const search = () => {
    if (thread && m.width === 'narrow') m.open()
    // The list may only now be drawn.
    setTimeout(() => document.getElementById('mail-search')?.focus(), 50)
  }
  const go = (box: string) => () => void navigate(`/${box}`)

  useCommands([
    {
      title: 'Mail',
      commands: [
        { id: 'new-message', label: 'New message', icon: 'pen', keys: 'c', run: () => compose.newMessage() },
        { id: 'search', label: 'Search mail', icon: 'search', keys: '/', run: search },
        { id: 'next-conversation', label: 'Next conversation', icon: 'chevron-down', keys: ['j', 'down'], run: () => step(1) },
        { id: 'previous-conversation', label: 'Previous conversation', icon: 'chevron-up', keys: ['k', 'up'], run: () => step(-1) },
        ...(!thread && focus ? [{ id: 'open', label: 'Open', icon: 'arrow-right', keys: ['enter', 'o'], run: () => m.open(focus) }] : []),
        ...(thread ? [{ id: 'back', label: 'Back to the list', icon: 'arrow-left', keys: 'u', run: () => m.open() }] : []),
        ...(current ? [{ id: 'select', label: m.selection.includes(current) ? 'Unselect' : 'Select', icon: 'list-checks', keys: 'x', run: () => toggle(current) }] : []),
        ...(rows.length ? [{ id: 'select-all', label: 'Select all', icon: 'list-checks', run: () => m.setSelection(rows.map((r) => r.thread)) }] : []),
        ...(m.undoLast ? [{ id: 'undo', label: 'Undo', icon: 'undo-2', keys: 'z', run: m.undoLast }] : []),
        { id: 'go-inbox', label: 'Go to Inbox', icon: 'inbox', keys: 'g i', run: go('inbox') },
        { id: 'go-starred', label: 'Go to Starred', icon: 'star', keys: 'g s', run: go('starred') },
        { id: 'go-sent', label: 'Go to Sent', icon: 'send', keys: 'g t', run: go('sent') },
        { id: 'go-drafts', label: 'Go to Drafts', icon: 'file', keys: 'g d', run: go('drafts') },
        { id: 'go-archive', label: 'Go to Archive', icon: 'archive', run: go('archive') },
        { id: 'go-spam', label: 'Go to Spam', icon: 'circle-alert', run: go('spam') },
        { id: 'go-trash', label: 'Go to Trash', icon: 'trash-2', run: go('trash') }
      ]
    }
  ])
  return null
}
