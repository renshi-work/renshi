import { useState, type ComponentProps, type ReactNode } from 'react'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  cn,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  MarkdownContent,
  Popover,
  PopoverContent,
  PopoverTrigger
} from '@renshi/ui'
import {
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  CircleDotIcon,
  CircleIcon,
  CircleUserIcon,
  CircleXIcon,
  EllipsisIcon,
  SignalHighIcon,
  SignalLowIcon,
  SignalMediumIcon
} from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { initials, withFiles, type Comment, type User } from './data'

export function StateIcon({ type, className }: { type: string; className?: string }) {
  const c = cn('size-4 shrink-0', className)
  switch (type) {
    case 'triage':
      return <CircleDotDashedIcon className={cn(c, 'text-warning')} />
    case 'backlog':
      return <CircleDashedIcon className={cn(c, 'text-muted-foreground')} />
    case 'unstarted':
      return <CircleIcon className={cn(c, 'text-muted-foreground')} />
    case 'started':
      return <CircleDotIcon className={cn(c, 'text-warning')} />
    case 'completed':
      return <CircleCheckIcon className={cn(c, 'text-success')} />
    default:
      return <CircleXIcon className={cn(c, 'text-muted-foreground')} />
  }
}

export function PriorityIcon({ priority, className }: { priority: number; className?: string }) {
  const c = cn('size-4 shrink-0', className)
  switch (priority) {
    case 1:
      return <CircleAlertIcon className={cn(c, 'text-destructive')} />
    case 2:
      return <SignalHighIcon className={c} />
    case 3:
      return <SignalMediumIcon className={c} />
    case 4:
      return <SignalLowIcon className={c} />
    default:
      return <EllipsisIcon className={cn(c, 'text-muted-foreground')} />
  }
}

export function UserAvatar({ user, className }: { user: User | null | undefined; className?: string }) {
  if (!user) return <CircleUserIcon className={cn('size-5 shrink-0 text-muted-foreground', className)} />
  return (
    <Avatar className={cn('size-5 shrink-0', className)}>
      {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt={user.name} />}
      <AvatarFallback className="text-xs">{initials(user.name)}</AvatarFallback>
    </Avatar>
  )
}

/** The ref of the comment a page was opened on: scrolls to it as it appears. */
const showIt = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' })

export function CommentCard({ comment, marked, ...props }: { comment: Comment; marked?: boolean } & ComponentProps<typeof Item>) {
  return (
    <Item ref={marked ? showIt : undefined} size="sm" variant="outline" className={cn('items-start', marked && 'ring-2 ring-ring')} {...props}>
      <ItemMedia>
        <UserAvatar user={comment.user} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemDescription>
          <span className="text-foreground">{comment.user?.name ?? 'Someone'}</span> · {formatDistanceToNow(new Date(comment.createdAt), { addSuffix: true })}
        </ItemDescription>
        <div className="text-sm">
          <MarkdownContent text={withFiles(comment.body)} />
        </div>
      </ItemContent>
    </Item>
  )
}

export type Option = { value: string; label: string; icon?: ReactNode }

/** Linear's picker: a searchable list in a popover. `multi` keeps it open and toggles values. */
export function Picker({
  options,
  value,
  multi,
  onChange,
  open,
  onOpenChange,
  placeholder,
  align = 'start',
  children
}: {
  options: Option[]
  value: string | string[]
  multi?: boolean
  onChange: (value: string | string[]) => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
  placeholder: string
  align?: 'start' | 'end' | 'center'
  children: ReactNode
}) {
  const selected = Array.isArray(value) ? value : [value]
  const [inner, setInner] = useState(false)
  const isOpen = open ?? inner
  const setOpen = (v: boolean) => (onOpenChange ? onOpenChange(v) : setInner(v))
  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-60 p-0" align={align} onClick={(e) => e.stopPropagation()}>
        <Command>
          <CommandInput placeholder={placeholder} />
          <CommandList>
            <CommandEmpty>No results</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={o.label + ' ' + o.value}
                  onSelect={() => {
                    if (multi) onChange(selected.includes(o.value) ? selected.filter((v) => v !== o.value) : [...selected, o.value])
                    else {
                      onChange(o.value)
                      setOpen(false)
                    }
                  }}
                >
                  {o.icon}
                  <span className="flex-1 truncate">{o.label}</span>
                  {selected.includes(o.value) && <CheckIcon />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
