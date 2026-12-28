/**
 * `@renshi/ui`: what an app builds its screen from. Renshi's shadcn/ui components (@renshi/design, all of the registry's)
 * with Renshi's theme, plus a few of Renshi's own components. Loaded only when an app renders. The build-app skill's
 * references/components.md lists them.
 *
 * Surface v1 of @renshi/app-sdk, frozen: every name is spelled out (no `export *`, so a component added to @renshi/design
 * never reaches apps by accident), and the runtime names equal `@renshi/ui` in packages/app-sdk/api/v1.json (a test holds
 * it). Adding one is a minor of the SDK: add it here, in v1.json and in host-modules.d.ts; removing one is a major.
 */
import { createElement, type ComponentProps } from 'react'
import { MarkdownContent as CoreMarkdownContent } from '@/components/MarkdownContent'

export { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@renshi/design/components/accordion'
export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger
} from '@renshi/design/components/alert-dialog'
export { Alert, AlertAction, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
export { AspectRatio } from '@renshi/design/components/aspect-ratio'
export { Avatar, AvatarBadge, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from '@renshi/design/components/avatar'
export { Badge, badgeVariants } from '@renshi/design/components/badge'
export {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator
} from '@renshi/design/components/breadcrumb'
export { Bubble, BubbleContent, BubbleGroup, BubbleReactions } from '@renshi/design/components/bubble'
export { ButtonGroup, ButtonGroupSeparator, ButtonGroupText, buttonGroupVariants } from '@renshi/design/components/button-group'
export { Button, buttonVariants } from '@renshi/design/components/button'
export { Calendar, CalendarDayButton } from '@renshi/design/components/calendar'
export { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@renshi/design/components/card'
export {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  useCarousel,
  type CarouselApi
} from '@renshi/design/components/carousel'
export {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartStyle,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig
} from '@renshi/design/components/chart'
export { Checkbox } from '@renshi/design/components/checkbox'
export {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle
} from '@renshi/design/components/code-block'
export { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
export {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor
} from '@renshi/design/components/combobox'
export {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut
} from '@renshi/design/components/command'
export {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuPortal,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger
} from '@renshi/design/components/context-menu'
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger
} from '@renshi/design/components/dialog'
export { DirectionProvider, useDirection } from '@renshi/design/components/direction'
export {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerOverlay,
  DrawerPortal,
  DrawerTitle,
  DrawerTrigger
} from '@renshi/design/components/drawer'
export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@renshi/design/components/dropdown-menu'
export { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
export {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle
} from '@renshi/design/components/field'
export { HoverCard, HoverCardContent, HoverCardTrigger } from '@renshi/design/components/hover-card'
export {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  InputGroupTextarea
} from '@renshi/design/components/input-group'
export { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '@renshi/design/components/input-otp'
export { Input } from '@renshi/design/components/input'
export {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemHeader,
  ItemMedia,
  ItemSeparator,
  ItemTitle
} from '@renshi/design/components/item'
export { Kbd, KbdGroup } from '@renshi/design/components/kbd'
export { Label } from '@renshi/design/components/label'
export { Marker, MarkerContent, MarkerIcon, markerVariants } from '@renshi/design/components/marker'
export {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarGroup,
  MenubarItem,
  MenubarLabel,
  MenubarMenu,
  MenubarPortal,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger
} from '@renshi/design/components/menubar'
export {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
  useMessageScrollerScrollable,
  useMessageScrollerVisibility
} from '@renshi/design/components/message-scroller'
export {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
  MessageGroup,
  MessageHeader
} from '@renshi/design/components/message'
export { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@renshi/design/components/native-select'
export {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuIndicator,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
  navigationMenuTriggerStyle
} from '@renshi/design/components/navigation-menu'
export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious
} from '@renshi/design/components/pagination'
export {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger
} from '@renshi/design/components/popover'
export { Progress } from '@renshi/design/components/progress'
export { RadioGroup, RadioGroupItem } from '@renshi/design/components/radio-group'
export { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@renshi/design/components/resizable'
export { ScrollArea, ScrollBar } from '@renshi/design/components/scroll-area'
export { Select } from './select'
export {
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue
} from '@renshi/design/components/select'
export { Separator } from '@renshi/design/components/separator'
export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger
} from '@renshi/design/components/sheet'
export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar
} from '@renshi/design/components/sidebar'
export { Skeleton } from '@renshi/design/components/skeleton'
export { Slider } from '@renshi/design/components/slider'
export { Toaster } from '@renshi/design/components/sonner'
export { Spinner } from '@renshi/design/components/spinner'
export { Switch } from '@renshi/design/components/switch'
export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow
} from '@renshi/design/components/table'
export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants } from '@renshi/design/components/tabs'
export { Textarea } from '@renshi/design/components/textarea'
export { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
export { Toggle, toggleVariants } from '@renshi/design/components/toggle'
export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@renshi/design/components/tooltip'
export {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle
} from '@renshi/design/components/trace'
export { toast } from 'sonner'
/** `@renshi/ui`'s MarkdownContent: an app's text (Linear's issues and their files) shows its images, unlike an agent's. */
export const MarkdownContent = (props: Omit<ComponentProps<typeof CoreMarkdownContent>, 'images'>) => createElement(CoreMarkdownContent, { ...props, images: true })
export { StatusDot } from '@/components/StatusDot'
export { cn } from '@/lib/utils'
export {
  ViewLayout,
  ViewLayoutContent,
  ViewLayoutMain,
  ViewLayoutSection,
  ViewLayoutSidebar,
  ViewLayoutToolbar
} from '@/components/ViewLayout'
export { AppToolbar, AppToolbarSpacer } from './AppToolbar'
export { RichTextEditor } from './RichTextEditor'
export { RichTextToolbar } from './RichTextToolbar'
