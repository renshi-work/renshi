import { useEffect, useState, type ReactNode } from 'react'
import { MessagesSquareIcon } from 'lucide-react'
import type { ChatId } from '../../../shared/core/ids'
import { chatTraceNote, type ChatShare, type ChatTurnsText } from '../shared'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@renshi/design/components/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
import { Spinner } from '@renshi/design/components/spinner'
import { errorMessage } from '@/lib/errors'
import { feedbackClient } from './client'
import type { ChatOnScreen } from './FeedbackPreview'
import { setChat } from './flow'
import { AddTile, AttachedTile, SentText, TileText } from './Tiles'

/** "Last message", "Last 3 messages", "Whole conversation": the choices, the tile's line and Preview's heading. */
export function chatShareLabel(share: ChatShare, total: number): string {
  if (share === 'all' || share >= total) return total === 1 ? 'Last message' : 'Whole conversation'
  return share === 1 ? 'Last message' : `Last ${share} messages`
}

/**
 * The choices that differ for this chat (the last message, the last 3, all of them), each with what it holds: the
 * user's own messages it starts from (at most 3 known), or how many for a longer whole.
 */
function choices({ total, recent }: ChatOnScreen): Array<{ share: ChatShare; quotes: string[]; more?: string }> {
  const list: Array<{ share: ChatShare; quotes: string[]; more?: string }> = [{ share: 1, quotes: recent.slice(-1) }]
  if (total > 3) list.push({ share: 3, quotes: recent.slice(-3) })
  if (total > 1) list.push(total > 3 ? { share: 'all', quotes: [], more: `All ${total} of your messages` } : { share: 'all', quotes: recent })
  return list
}

/** A choice's messages, each its own one-line quote. */
function Quotes({ lines }: { lines: string[] }) {
  return (
    <span className="flex w-full min-w-0 flex-col gap-1 text-xs text-muted-foreground">
      {lines.map((line, i) => (
        <span key={i} className="truncate border-l-2 pl-2">
          {line}
        </span>
      ))}
    </span>
  )
}

/** Add conversation: a menu of how much, each choice showing what it holds; a pick adds it. */
export function AddChatTile({ chat }: { chat: ChatOnScreen }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <AddTile icon={<MessagesSquareIcon />} label="Add conversation" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        <DropdownMenuLabel>How much to share</DropdownMenuLabel>
        {choices(chat).map((c) => (
          <DropdownMenuItem key={String(c.share)} className="flex-col items-start gap-1 py-1.5" onSelect={() => setChat(c.share)}>
            <span>{chatShareLabel(c.share, chat.total)}</span>
            {c.more ? <span className="text-xs text-muted-foreground">{c.more}</span> : <Quotes lines={c.quotes} />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <p className="px-1.5 py-1 text-xs text-muted-foreground">With the agent’s replies and what it did</p>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The conversation in the report: how much; a press shows what is sent, × leaves it out (add it again to change). */
export function ChatTile({ chat, share }: { chat: ChatOnScreen; share: ChatShare }) {
  const [seeing, setSeeing] = useState(false)
  const label = chatShareLabel(share, chat.total)
  return (
    <>
      <AttachedTile label={`See the conversation: ${label}`} removeLabel="Leave out the conversation" onOpen={() => setSeeing(true)} onRemove={() => setChat(null)}>
        <TileText icon={<MessagesSquareIcon />} title="Conversation" detail={label} />
      </AttachedTile>
      <Viewer open={seeing} onOpenChange={setSeeing} title={`Conversation: ${label.toLowerCase()}`}>
        <ChatText chatId={chat.id} turns={share} />
      </Viewer>
    </>
  )
}

/** What the conversation tile sends, as sent (read when it opens). */
function Viewer({ open, onOpenChange, title, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; children: ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Your messages, the agent’s replies and what it did to answer. Folder names are hidden.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-muted/40 p-3">{open && children}</div>
      </DialogContent>
    </Dialog>
  )
}

/** The chat's turns as sent, read from main: `chat.md`, then what each tool call received and returned (its trace). */
export function ChatText({ chatId, turns }: { chatId: ChatId; turns: ChatShare }) {
  const [sent, setSent] = useState<ChatTurnsText | null>(null)
  const [failed, setFailed] = useState('')
  useEffect(() => {
    let live = true
    feedbackClient.chatTurns(chatId, turns).then(
      (r) => live && setSent(r),
      (err: unknown) => live && setFailed(errorMessage(err))
    )
    return () => {
      live = false
    }
  }, [chatId, turns])
  if (failed) return <div className="text-xs text-destructive">{failed}</div>
  if (sent === null) return <Spinner />
  return (
    <div className="flex flex-col gap-2">
      <SentText text={sent.text} />
      {sent.trace && (
        <div className="flex flex-col gap-1">
          <div className="text-xs font-medium">{chatTraceNote}</div>
          <SentText text={sent.trace} />
        </div>
      )}
    </div>
  )
}
