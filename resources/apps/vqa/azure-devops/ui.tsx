import { type ComponentProps } from 'react'
import {
  Badge as UiBadge,
  Button as UiButton,
  cn,
  CommandGroup as UiCommandGroup,
  CommandShortcut as UiCommandShortcut,
  ContextMenuShortcut as UiContextMenuShortcut,
  DialogTitle as UiDialogTitle,
  DropdownMenuLabel as UiDropdownMenuLabel,
  DropdownMenuShortcut as UiDropdownMenuShortcut,
  ToggleGroupItem as UiToggleGroupItem,
  TooltipContent as UiTooltipContent
} from '@renshi/ui'

/*
 * The components of `@renshi/ui` whose text is smaller or larger than the rest (a small button, a badge, a tooltip, a
 * menu's label or shortcut, a group's heading, a dialog's title), at the one size the app writes everything in. The app
 * takes them from here, so its call sites keep `className` for layout.
 */

const SIZE = 'text-sm'

export const Button = ({ className, ...props }: ComponentProps<typeof UiButton>) => <UiButton className={cn(SIZE, className)} {...props} />
export const Badge = ({ className, ...props }: ComponentProps<typeof UiBadge>) => <UiBadge className={cn(SIZE, className)} {...props} />
export const ToggleGroupItem = ({ className, ...props }: ComponentProps<typeof UiToggleGroupItem>) => <UiToggleGroupItem className={cn(SIZE, className)} {...props} />
export const TooltipContent = ({ className, ...props }: ComponentProps<typeof UiTooltipContent>) => <UiTooltipContent className={cn(SIZE, className)} {...props} />
export const DropdownMenuLabel = ({ className, ...props }: ComponentProps<typeof UiDropdownMenuLabel>) => <UiDropdownMenuLabel className={cn(SIZE, className)} {...props} />
export const DialogTitle = ({ className, ...props }: ComponentProps<typeof UiDialogTitle>) => <UiDialogTitle className={cn(SIZE, className)} {...props} />
export const CommandGroup = ({ className, ...props }: ComponentProps<typeof UiCommandGroup>) => <UiCommandGroup className={cn('**:[[cmdk-group-heading]]:text-sm', className)} {...props} />

// The app's shortcuts are a letter or a count: written as text, not spaced out.
const SHORTCUT = cn(SIZE, 'tracking-normal')
export const CommandShortcut = ({ className, ...props }: ComponentProps<typeof UiCommandShortcut>) => <UiCommandShortcut className={cn(SHORTCUT, className)} {...props} />
export const DropdownMenuShortcut = ({ className, ...props }: ComponentProps<typeof UiDropdownMenuShortcut>) => <UiDropdownMenuShortcut className={cn(SHORTCUT, className)} {...props} />
export const ContextMenuShortcut = ({ className, ...props }: ComponentProps<typeof UiContextMenuShortcut>) => <UiContextMenuShortcut className={cn(SHORTCUT, className)} {...props} />
