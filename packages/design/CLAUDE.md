# @renshi/design

The shadcn primitives, `cn`, `use-mobile` and the theme, shared by Renshi's window and the apps (ADR 0004). It never
imports the app or `@renshi/app-sdk`.

- Tailwind CSS v4 + shadcn/ui (`radix-nova` style, Radix primitives, lucide icons): the primitives
  (`@renshi/design/components/<name>`), `cn`
  (`@renshi/design/lib/utils`, which app code reaches as `@/lib/utils`), `use-mobile` and the theme
  (`packages/design/src/styles/theme.css`: Tailwind, the tokens, `@custom-variant`s and the `@utility` rules apps share).
  The renderer's `src/renderer/src/styles/globals.css` imports it and keeps only what Renshi's own window uses (launch
  animations, find highlights, `titlebar-spacer`, the editor CSS).
- Config: two `components.json` (shadcn's monorepo setup): the root's routes `ui` / `utils` to `@renshi/design/…`,
  `packages/design`'s points at itself; same `style`, `baseColor`, `iconLibrary`. The root's `css` is the renderer's
  `globals.css`, because `@shadcn/lint` reads the known classes there: CSS that `shadcn add` writes into it (a new
  token) moves to `theme.css`.
- Add components with the CLI from the repo root, never by hand-copying: `pnpm dlx shadcn@latest add <name>` (it writes
  into `packages/design/src/components/`). The CLI may add the component's npm packages to `packages/design/package.json`:
  move them to the root `package.json` (the app installs the primitives' packages, one copy of each) and `pnpm install`.
- `packages/design/src/components/` – shadcn primitives (`@renshi/design/components/<name>`), owned by the CLI. Only edit
  to add/adjust variants; otherwise re-add with `pnpm dlx shadcn@latest add <name> -o` from the root. Local edits a
  re-add must keep: `Button`'s `quiet` and `sidebar` variants; `CommandDialog`'s `onCloseAutoFocus` (the palette's) and
  `onOpenAutoFocus` (the lists of projects); `TooltipContent` on the menus' surface (popover, border,
  shadow), no arrow, `sideOffset` 6, a 0.1 s fade (and `Kbd` without the inverted-tooltip classes); Chrome's tooltip
  timing on `TooltipProvider` (0.5 s delay, 0.3 s skip window, not hoverable) and `Tooltip` closing when the pointer
  leaves the window or the window blurs, so a tooltip goes as soon as the pointer leaves its control.
- Also kept on a re-add: every variant listed below.

## Looks are variants

`@shadcn/lint` (all six rules, `eslint.config.js`) reports a page that restyles a primitive. In this order:

1. A variant the primitive already has.
2. `className` for layout, and for what the contracts in `eslint.config.js` leave to the page (the spacing of parts that
   only hold content, everything on the unstyled ones such as `Collapsible`).
3. A new variant here, when the look repeats or has a name (`ghost-destructive`, not `red-hover`). Not a `className`
   prop passed through, nor a wrapper that only adds classes.
4. A true one-off: `// eslint-disable-next-line shadcn/<rule> -- <why>`.

Ours, on top of shadcn's:

- `Button`: variants `quiet`, `sidebar`, `ghost-destructive`; sizes `icon-2xs`, `inline`, `inline-xs` (a link in a
  sentence), `xs-collapsible`; `shape="pill"`. A pressed ghost button is `variant={on ? 'secondary' : 'ghost'}`.
- `Input`: `variant` `mono` / `title`, `textSize`; `Textarea`: `mono`, `textSize` (their `InputGroup` twins take them);
  `InputGroup` `raised`; `FieldLabel` `option`; `FieldError` `size="sm"`.
- `padding` on `Card`, `PopoverContent` and `TableCell`; `divider` on `TableHead` and `TableCell`; `TableRow` `static` /
  `section`; `Item` `row` / `row-link`.
- `Toggle`: variants `find`, `solid`; sizes `xs`, `icon-xs`, `icon-sm`.
- `RadioGroupItem` `swatch` (a round of `--swatch`); `Slider` `hue` (see-through track, thumb of `--slider-thumb`).
- `Empty` `outline`, `EmptyMedia` `icon-lg`, `EmptyTitle` and `EmptyDescription` `size`; `CommandEmpty` `size="sm"`,
  `Command` `outline`, `CommandItem` `unavailable` (greyed, still reached by the arrows); `Badge` `size="count"`.
- `TraceTitle` `strong` / `mono`, `TraceDescription` `mono`; `BubbleContent` `sent`; `CodeBlock` `surface="card"`.

## Theme

A warm-neutral take on shadcn's neutral palette in `src/styles/theme.css` (every grey has a touch of hue 80), dark by
default via `class="dark"` on `<html>`. Dark elevation goes sidebar (darkest) → background → card → popover, with
`muted`/`accent` one step above the surface they sit on; borders are translucent.

Added tokens: `success`, `warning` (+ Badge variants of the same name), `info` (open PR), `merged` (merged PR), `agent`
(the agent in the browser), `chat-1`…`chat-6` + `chat-foreground` (chat badges: `src/renderer/src/chat/CLAUDE.md`),
`project-1`…`project-8` + each `-foreground` (project avatars: a tint under letters of the same hue,
`ProjectAvatar`), `text-3xs`/`text-2xs` (their letters), `mark-*` (screenshot marks, the same in both themes).
For small text: `success-text`, `warning-text` and `agent-text` (those colours as 12 px text or an icon: readable on
white), `muted-foreground-strong` (muted text on a `muted` fill) and `text-2sm` (13 px: a tree's rows, a path).

The window's `backgroundColor` (`src/main/index.ts`) and the inline `<style>` in `src/renderer/index.html` carry the
same `--background` hex per theme: update all three together when the background token changes.

Fonts: `--font-sans` (system stack: SF Pro on macOS, Segoe UI Variable on Windows, the desktop font on Linux) and
`--font-mono` are set in `@theme inline`; use `font-sans` / `font-mono`, never a font-family literal.
