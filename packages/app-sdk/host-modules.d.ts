/* eslint-disable @typescript-eslint/no-explicit-any -- Renshi's own components in @renshi/ui are typed loosely; the primitives come typed from @renshi/design */
/**
 * The modules Renshi gives an installed app, for the app's TypeScript: add this file to its program
 * (`"types": ["@renshi/app-sdk/host-modules"]` or an include). One export per name of api/v1.json: a test holds them equal.
 * Kept a script (no top-level import), so each `declare module` declares the module instead of augmenting it.
 */

declare module '@renshi/ui' {
  // The shadcn primitives, typed by their source in @renshi/design (the names app-kit.ts re-exports).
  export { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@renshi/design/components/accordion'
  export { Alert, AlertAction, AlertDescription, AlertTitle } from '@renshi/design/components/alert'
  export { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogMedia, AlertDialogOverlay, AlertDialogPortal, AlertDialogTitle, AlertDialogTrigger } from '@renshi/design/components/alert-dialog'
  export { AspectRatio } from '@renshi/design/components/aspect-ratio'
  export { Avatar, AvatarBadge, AvatarFallback, AvatarGroup, AvatarGroupCount, AvatarImage } from '@renshi/design/components/avatar'
  export { Badge, badgeVariants } from '@renshi/design/components/badge'
  export { Breadcrumb, BreadcrumbEllipsis, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@renshi/design/components/breadcrumb'
  export { Bubble, BubbleContent, BubbleGroup, BubbleReactions } from '@renshi/design/components/bubble'
  export { Button, buttonVariants } from '@renshi/design/components/button'
  export { ButtonGroup, ButtonGroupSeparator, ButtonGroupText, buttonGroupVariants } from '@renshi/design/components/button-group'
  export { Calendar, CalendarDayButton } from '@renshi/design/components/calendar'
  export { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@renshi/design/components/card'
  export { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, useCarousel, type CarouselApi } from '@renshi/design/components/carousel'
  export { ChartContainer, ChartLegend, ChartLegendContent, ChartStyle, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@renshi/design/components/chart'
  export { Checkbox } from '@renshi/design/components/checkbox'
  export { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton, CodeBlockFooter, CodeBlockHeader, CodeBlockLine, CodeBlockTitle } from '@renshi/design/components/code-block'
  export { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@renshi/design/components/collapsible'
  export { Combobox, ComboboxChip, ComboboxChips, ComboboxChipsInput, ComboboxCollection, ComboboxContent, ComboboxEmpty, ComboboxGroup, ComboboxInput, ComboboxItem, ComboboxLabel, ComboboxList, ComboboxSeparator, ComboboxTrigger, ComboboxValue, useComboboxAnchor } from '@renshi/design/components/combobox'
  export { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from '@renshi/design/components/command'
  export { ContextMenu, ContextMenuCheckboxItem, ContextMenuContent, ContextMenuGroup, ContextMenuItem, ContextMenuLabel, ContextMenuPortal, ContextMenuRadioGroup, ContextMenuRadioItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from '@renshi/design/components/context-menu'
  export { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger } from '@renshi/design/components/dialog'
  export { DirectionProvider, useDirection } from '@renshi/design/components/direction'
  export { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerOverlay, DrawerPortal, DrawerTitle, DrawerTrigger } from '@renshi/design/components/drawer'
  export { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@renshi/design/components/dropdown-menu'
  export { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renshi/design/components/empty'
  export { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSeparator, FieldSet, FieldTitle } from '@renshi/design/components/field'
  export { HoverCard, HoverCardContent, HoverCardTrigger } from '@renshi/design/components/hover-card'
  export { Input } from '@renshi/design/components/input'
  export { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText, InputGroupTextarea } from '@renshi/design/components/input-group'
  export { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '@renshi/design/components/input-otp'
  export { Item, ItemActions, ItemContent, ItemDescription, ItemFooter, ItemGroup, ItemHeader, ItemMedia, ItemSeparator, ItemTitle } from '@renshi/design/components/item'
  export { Kbd, KbdGroup } from '@renshi/design/components/kbd'
  export { Label } from '@renshi/design/components/label'
  export { Marker, MarkerContent, MarkerIcon, markerVariants } from '@renshi/design/components/marker'
  export { Menubar, MenubarCheckboxItem, MenubarContent, MenubarGroup, MenubarItem, MenubarLabel, MenubarMenu, MenubarPortal, MenubarRadioGroup, MenubarRadioItem, MenubarSeparator, MenubarShortcut, MenubarSub, MenubarSubContent, MenubarSubTrigger, MenubarTrigger } from '@renshi/design/components/menubar'
  export { Message, MessageAvatar, MessageContent, MessageFooter, MessageGroup, MessageHeader } from '@renshi/design/components/message'
  export { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport, useMessageScroller, useMessageScrollerScrollable, useMessageScrollerVisibility } from '@renshi/design/components/message-scroller'
  export { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@renshi/design/components/native-select'
  export { NavigationMenu, NavigationMenuContent, NavigationMenuIndicator, NavigationMenuItem, NavigationMenuLink, NavigationMenuList, NavigationMenuTrigger, NavigationMenuViewport, navigationMenuTriggerStyle } from '@renshi/design/components/navigation-menu'
  export { Pagination, PaginationContent, PaginationEllipsis, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from '@renshi/design/components/pagination'
  export { Popover, PopoverAnchor, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@renshi/design/components/popover'
  export { Progress } from '@renshi/design/components/progress'
  export { RadioGroup, RadioGroupItem } from '@renshi/design/components/radio-group'
  export { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@renshi/design/components/resizable'
  export { ScrollArea, ScrollBar } from '@renshi/design/components/scroll-area'
  export { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectScrollDownButton, SelectScrollUpButton, SelectSeparator, SelectTrigger, SelectValue } from '@renshi/design/components/select'
  export { Separator } from '@renshi/design/components/separator'
  export { Sheet, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from '@renshi/design/components/sheet'
  export { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupAction, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarInput, SidebarInset, SidebarMenu, SidebarMenuAction, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarMenuSkeleton, SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem, SidebarProvider, SidebarRail, SidebarSeparator, SidebarTrigger, useSidebar } from '@renshi/design/components/sidebar'
  export { Skeleton } from '@renshi/design/components/skeleton'
  export { Slider } from '@renshi/design/components/slider'
  export { Toaster } from '@renshi/design/components/sonner'
  export { Spinner } from '@renshi/design/components/spinner'
  export { Switch } from '@renshi/design/components/switch'
  export { Table, TableBody, TableCaption, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@renshi/design/components/table'
  export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants } from '@renshi/design/components/tabs'
  export { Textarea } from '@renshi/design/components/textarea'
  export { Toggle, toggleVariants } from '@renshi/design/components/toggle'
  export { ToggleGroup, ToggleGroupItem } from '@renshi/design/components/toggle-group'
  export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@renshi/design/components/tooltip'
  export { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle } from '@renshi/design/components/trace'
  // Renshi's own components and helpers.
  import type { ComponentType } from 'react'
  import type { RichTextEditorProps, RichTextToolbarProps, UiModule } from '@renshi/app-sdk'
  type UiComponent = ComponentType<any>
  export const AppToolbar: UiComponent
  export const AppToolbarSpacer: UiComponent
  export const MarkdownContent: UiComponent
  export const RichTextEditor: ComponentType<RichTextEditorProps>
  export const RichTextToolbar: ComponentType<RichTextToolbarProps>
  export type {
    RichTextAsk,
    RichTextPictures,
    RichTextEditorHandle,
    RichTextEditorProps,
    RichTextFormat,
    RichTextMention,
    RichTextMentions,
    RichTextRange,
    RichTextSelection,
    RichTextSignatureChoice,
    RichTextSignatures,
    RichTextToolbarProps,
    RichTextWebPicture
  } from '@renshi/app-sdk'
  export const StatusDot: UiComponent
  export const ViewLayout: UiComponent
  export const ViewLayoutContent: UiComponent
  export const ViewLayoutMain: UiComponent
  export const ViewLayoutSection: UiComponent
  export const ViewLayoutSidebar: UiComponent
  export const ViewLayoutToolbar: UiComponent
  export const cn: UiModule['cn']
  export const toast: UiModule['toast']
}

declare module '@renshi/app' {
  import type { AppModule } from '@renshi/app-sdk'
  export const AttachToChatButton: AppModule['AttachToChatButton']
  export const AttachToChatMenuItem: AppModule['AttachToChatMenuItem']
  export const addAppView: AppModule['addAppView']
  export const askAgent: AppModule['askAgent']
  /** @deprecated Use the other members; `api` is not part of SDK 2. */
  export const api: AppModule['api']
  export const attachToChat: AppModule['attachToChat']
  export const chat: AppModule['chat']
  export const composeSkill: AppModule['composeSkill']
  export const currentProject: AppModule['currentProject']
  export const db: AppModule['db']
  export const draggable: AppModule['draggable']
  export const fetch: AppModule['fetch']
  export const fetchDataUrl: AppModule['fetchDataUrl']
  export const fileUrl: AppModule['fileUrl']
  export const mcp: AppModule['mcp']
  export const openAccountDialog: AppModule['openAccountDialog']
  export const openAppSettings: AppModule['openAppSettings']
  export const openEnvironments: AppModule['openEnvironments']
  export const openSession: AppModule['openSession']
  export const openFile: AppModule['openFile']
  export const openUrl: AppModule['openUrl']
  export const openVariables: AppModule['openVariables']
  export const readFile: AppModule['readFile']
  export const removeAppView: AppModule['removeAppView']
  export const renameAppView: AppModule['renameAppView']
  export const saveFile: AppModule['saveFile']
  export const saveFiles: AppModule['saveFiles']
  export const server: AppModule['server']
  export const setCount: AppModule['setCount']
  export const setTitle: AppModule['setTitle']
  export const showInFiles: AppModule['showInFiles']
  export const showInFolder: AppModule['showInFolder']
  export const startSession: AppModule['startSession']
  export const useAccounts: AppModule['useAccounts']
  export const useAppViews: AppModule['useAppViews']
  export const useChatOnScreen: AppModule['useChatOnScreen']
  export const useChatWorking: AppModule['useChatWorking']
  export const useCommands: AppModule['useCommands']
  export const useData: AppModule['useData']
  export const useEmbedded: AppModule['useEmbedded']
  export const useLinkedSessions: AppModule['useLinkedSessions']
  export const useProjects: AppModule['useProjects']
  export const useQuery: AppModule['useQuery']
  export const useRefresh: AppModule['useRefresh']
  export const useScreenContext: AppModule['useScreenContext']
  export const useSession: AppModule['useSession']
  export const useSessions: AppModule['useSessions']
  export const useSetting: AppModule['useSetting']
  export const useSql: AppModule['useSql']
  export const useStored: AppModule['useStored']
  export const useToolCall: AppModule['useToolCall']
  export const useViewState: AppModule['useViewState']
  export const write: AppModule['write']
}

/** The POC's name for @renshi/app. */
declare module '@renshi/inbox' {
  export * from '@renshi/app'
}

declare module '@renshi/server' {
  import type { ServerModule } from '@renshi/app-sdk/server'
  export const accounts: ServerModule['accounts']
  export const dataDir: ServerModule['dataDir']
  export const db: ServerModule['db']
  export const dir: ServerModule['dir']
  export const fetch: ServerModule['fetch']
  export const mailConnection: ServerModule['mailConnection']
  export const mailServers: ServerModule['mailServers']
  export const notifications: ServerModule['notifications']
  export const projects: ServerModule['projects']
  export const sessions: ServerModule['sessions']
  export const setting: ServerModule['setting']
  export const sqlite: ServerModule['sqlite']
  export const tool: ServerModule['tool']
}
