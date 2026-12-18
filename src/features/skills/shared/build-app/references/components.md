# `@renshi/ui`

Renshi's own components: every component of shadcn/ui (style radix-nova: Radix primitives, `asChild` for custom triggers; only `Combobox` is on Base UI and takes `render`), with Renshi's theme. Import what you use: `import { Button, Badge } from '@renshi/ui'`. Every component takes `className` for layout (width, gap, margin, grid placement), never to change its colours or type. They behave as shadcn documents them (`npx shadcn@latest docs <component>`; rules in `shadcn/rules/`); this page says which to reach for in an app.

## Frame (use these first)
A page is a column: its `AppToolbar` (when it has controls), then its `ViewLayout`.

```tsx
<div className="flex min-h-0 flex-1 flex-col">
  <AppToolbar>…</AppToolbar>
  <ViewLayout className="min-h-0 flex-1">
    <ViewLayoutMain>
      <ViewLayoutContent>…</ViewLayoutContent>
    </ViewLayoutMain>
  </ViewLayout>
</div>
```

- `AppToolbar`: the app's own row at the top of a page, right under Renshi's row (40 px, a bottom border, the same edges in every app): tabs (`TabsList variant="line"`), search, filters, display options, previous / next, a breadcrumb, the page's actions. Controls in it are `size="sm"`. Never a back arrow or a refresh button. Leave it out on a page with nothing to put there. A second row of chips (active filters) is another `AppToolbar className="h-auto min-h-10 flex-wrap gap-2 py-1.5"`.
- `AppToolbarSpacer`: pushes what follows to the right end of the row.
- `ViewLayout`: the page's frame under the toolbar. A row filling the rest of the pane.
- `ViewLayoutSidebar side="left" | "right"`: a 256 px side panel with its border, padding and its own scroll. `className="w-72"` to widen.
- `ViewLayoutMain`: the column beside the sidebars.
- `ViewLayoutContent`: what scrolls, padded on every side; `bleed` drops the side padding (a table or board edge to edge). Its children stack with `gap-6`.
- `ViewLayoutSection title action?`: a titled group (a filter in the sidebar, a block of the content).
- `ViewLayoutToolbar`: an older row above the content, inside `ViewLayoutMain`. Use `AppToolbar` for the page's controls instead.

## Actions
- `Button`: `variant` default | outline | secondary | ghost | quiet | destructive | link; `size` default | xs | sm | lg | icon | icon-xs | icon-sm | icon-lg. An icon inside: `<PlayIcon data-icon="inline-start" />`. Icon-only buttons need `aria-label`. In rows use `size="sm"` and `variant="ghost"`.
- `DropdownMenu`, `DropdownMenuTrigger asChild`, `DropdownMenuContent align="end"`, `DropdownMenuItem onSelect`, `DropdownMenuCheckboxItem checked onCheckedChange`, `DropdownMenuRadioGroup value onValueChange` + `DropdownMenuRadioItem value`, `DropdownMenuLabel`, `DropdownMenuSeparator`, `DropdownMenuSub` / `DropdownMenuSubTrigger` / `DropdownMenuSubContent`, `DropdownMenuShortcut`. A row's secondary actions go in a ⋯ menu (`MoreHorizontalIcon`).
- `ToggleGroup type="single" value onValueChange size="sm"` + `ToggleGroupItem value`: a switch between 2 to 5 options (List / Board, a period).
- `Tabs value onValueChange` + `TabsList variant="default" | "line"` + `TabsTrigger value` + `TabsContent value`. A page's tabs in an `AppToolbar`: `variant="line"`, the value read from the query and set with `replace`, no `TabsContent` (the page renders from the param). The same for a `ToggleGroup` that changes the page (List / Board).

## Inputs
- `Input`. A search, or any field with an icon or a button in it: `InputGroup` + `InputGroupAddon` + `InputGroupInput` (layouts.md, recipe 1), never an icon placed over an `Input`.
- `Checkbox checked onCheckedChange` with a `Label` (`<Label className="flex items-center gap-2"><Checkbox …/> In Progress</Label>`).
- `Switch checked onCheckedChange size="sm" | "default"`.
- `Select value onValueChange` + `SelectTrigger size="sm"` + `SelectValue placeholder` + `SelectContent` + `SelectGroup` + `SelectItem value`.
- `Label`, `Kbd`.

## Showing data
- `Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`. Number columns: `className="text-right tabular-nums"`. A cell that must truncate: `className="max-w-0"` with a `truncate` child.
- `Item variant="default" | "outline" | "muted" size="default" | "sm" | "xs"`, `ItemGroup`, `ItemSeparator`, `ItemMedia variant="default" | "icon"`, `ItemContent`, `ItemTitle`, `ItemDescription`, `ItemActions`, `ItemHeader`, `ItemFooter`: rows of a list. `ItemTitle` and `ItemDescription` truncate long text.
- `Card size="default" | "sm"`, `CardHeader`, `CardTitle`, `CardDescription`, `CardAction`, `CardContent`, `CardFooter`: summary blocks and board cards. `CardTitle` keeps its own size: a large number is a `span` in `CardContent` (page-dashboard.md).
- `Badge variant`: default | secondary | outline | ghost | success | warning | destructive | link. Statuses and labels: `outline` or `secondary`; done = `success`; at risk, high priority = `warning`; blocked, urgent, failed = `destructive`.
- `StatusDot status="idle" | "running" | "waiting" | "error" | "off"`: a session's state (from `useLinkedSessions`).
- `Progress value={0..100}`.
- `MarkdownContent text`: a ticket's description in markdown.
- `RichTextEditor value format="html" | "markdown" onChange onBlur placeholder imageSrc linkAttributes mentions blockHandle onReady` (SDK 1.2): a ticket's description edited as formatted text, like Renshi's Notes; `onChange` gives the text back in the same format. `value` is read once (new `key` to start again). Save from `onChange` after a pause and on `onBlur`: no Save button. `onReady` gives `insert(html)` (at the caret) and `focus()`. `blockHandle={false}` hides the drag / + handle beside blocks (a comment box). `mentions={{ search, insert, selector }}`: "@" lists who `search(query)` finds (`{ id, label, detail? }`), `insert` gives the picked one's HTML; with `selector` (`'a[data-vss-mention]'`, HTML only) a mention is one piece, written back as it came. `pictures={{ add, accept?, maxBytes? }}` (SDK 1.6): the editor takes pictures pasted, dropped or picked with `RichTextToolbar`'s picture button (`picture={false}` hides it); each is checked (PNG, JPEG, GIF, WebP, 10 MB by default), then `add({ name, type, data })` (base64) keeps it and resolves to the address the text writes (`{ src: 'cid:…' }`), shown through `imageSrc` (asked again for any address added later, a placeholder meanwhile); reject with words for the user. A drop holding another file (or a picture of a type not in `accept`) is left to the page's own drop zone. The handle's `settled()` resolves once no picture is being added: a Send awaits it before saving. Without `pictures` it takes none. In `mode="mail"` pictures of the web in a paste are left out.
- `Separator orientation="horizontal" | "vertical"`.
- `Collapsible open onOpenChange` + `CollapsibleTrigger asChild` + `CollapsibleContent`: a group that folds (put a `ChevronRightIcon` in the trigger, `rotate-90` when open).

## Overlays
- `Tooltip` + `TooltipTrigger asChild` + `TooltipContent`: only for icon-only buttons and truncated text.
- `HoverCard` + `HoverCardTrigger asChild` + `HoverCardContent`: a preview of an item.
- `Popover` + `PopoverTrigger asChild` + `PopoverContent align="start"`, `PopoverHeader`, `PopoverTitle`, `PopoverDescription`: a filter or a small form.

## States
- `Skeleton className="h-12 w-full"`: loading, shaped like what is coming (a few rows, cards).
- `Spinner`: inside a button or a small area while it works.
- `Empty`, `EmptyHeader`, `EmptyMedia variant="icon"` (an icon inside), `EmptyTitle`, `EmptyDescription`, `EmptyContent` (a button): nothing to show, or nothing matches the filters (then offer "Clear filters").
- `Alert variant="default" | "destructive"` + `AlertTitle` + `AlertDescription`: an error the user should see (the API refused, a key is missing).

## More of shadcn/ui (all in `@renshi/ui`)
- Forms: `Field`, `FieldGroup`, `FieldSet`, `FieldLegend`, `FieldLabel`, `FieldDescription`, `FieldError`, `FieldContent`, `FieldTitle`, `FieldSeparator`; `Textarea`; `RadioGroup` + `RadioGroupItem`; `Slider`; `InputGroup`, `InputGroupAddon`, `InputGroupInput`, `InputGroupTextarea`, `InputGroupButton`, `InputGroupText` (a search with an icon, an input with a button); `InputOTP`, `InputOTPGroup`, `InputOTPSlot`, `InputOTPSeparator`; `NativeSelect`, `NativeSelectOption`, `NativeSelectOptGroup`; `Toggle`.
- Pickers: `Combobox`, `ComboboxInput`, `ComboboxContent`, `ComboboxList`, `ComboboxItem`, `ComboboxGroup`, `ComboboxLabel`, `ComboboxEmpty`, `ComboboxChips`, `ComboboxChip`, `ComboboxChipsInput`, `ComboboxTrigger`, `ComboboxValue` (a searchable pick among many: a project, an assignee); `Command`, `CommandInput`, `CommandList`, `CommandEmpty`, `CommandGroup`, `CommandItem`, `CommandSeparator`, `CommandShortcut`, `CommandDialog`; `Calendar` (react-day-picker: a date or a range, in a `Popover` for a date field).
- Overlays: `Dialog` (+ `DialogTrigger`, `DialogContent`, `DialogHeader`, `DialogTitle`, `DialogDescription`, `DialogFooter`, `DialogClose`), `AlertDialog` (+ `…Action`, `…Cancel`: confirm before something that cannot be undone), `Sheet` (+ `SheetContent side`: an item's details from the side), `Drawer`, `ContextMenu` (right-click on a row), `Menubar`. Every Dialog, Sheet and Drawer has a Title.
- Navigation: `Breadcrumb…`, `Pagination…`, `NavigationMenu…`, `Accordion`, `AccordionItem`, `AccordionTrigger`, `AccordionContent`, `Carousel…`, `Sidebar…` (an app-style navigation; in a page prefer `ViewLayoutSidebar`, and routes for what changes the page).
- Layout: `ResizablePanelGroup`, `ResizablePanel`, `ResizableHandle` (a list and its detail side by side, resizable); `ButtonGroup`, `ButtonGroupSeparator`, `ButtonGroupText`; `AspectRatio`; `ScrollArea`.
- People: `Avatar`, `AvatarImage`, `AvatarFallback` (always), `AvatarGroup`, `AvatarGroupCount`, `AvatarBadge`.
- Charts: `ChartContainer config`, `ChartTooltip`, `ChartTooltipContent`, `ChartLegend`, `ChartLegendContent` around `recharts` (`import { Bar, BarChart, XAxis } from 'recharts'`); colours `var(--chart-1)` to `var(--chart-5)` in the `config` (layouts.md, recipe 7).
- Feedback: `toast('Saved')`, `toast.success(…)`, `toast.error(…)` (shown by the app; no `<Toaster />` needed).

## Helpers
- `cn(...classes)`: joins class names, drops falsy ones.
