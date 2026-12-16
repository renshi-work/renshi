import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import betterTailwindcss from 'eslint-plugin-better-tailwindcss'
import { defineConfig, globalIgnores } from 'eslint/config'
import stylistic from '@stylistic/eslint-plugin'
import { plugin as shadcn } from '@shadcn/lint'

// Tailwind palette names. Using these directly (bg-blue-500, text-red-600, ...)
// bypasses the design tokens (packages/design/src/styles/theme.css), so they are banned.
const PALETTE =
  'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone'
// What a screen may set on a primitive besides its place (@shadcn/lint): how it moves, what it hides, how it cuts text.
// Everything else that repeats is a variant in packages/design; a one-off says why in an eslint-disable comment.
const ANYWHERE = ['layout', 'motion', 'truncate', 'tabular-nums', 'opacity-*']
// The space inside and between belongs to the page for the parts that only hold content.
const CONTAINERS =
  '^(AlertDescription|AlertDialogContent|CommandDialog|CommandGroup|CommandInput|CommandList|CommandShortcut|Dialog(Content|Description|Footer|Header|Title)|DropdownMenu(CheckboxItem|Content|Item|RadioItem|SubContent)|Empty|Empty(Content|Description|Header|Title)|Field|FieldContent|FieldGroup|FieldLabel|FieldSet|FieldTitle|HoverCardContent|InputGroupAddon|Item|Item(Actions|Content|Description|Group|Title)|Label|MarkerContent|MessageContent|Popover(Description|Header|Title)|RadioGroup|SelectContent|Sidebar(Content|Footer|Group|GroupContent|Header|Menu|MenuItem)|TableCaption|TabsList|TooltipContent|Trace|Trace[A-Z][A-Za-z]+|CardAction|CardContent|CardDescription|CardHeader|CardTitle|Alert)$'
// Behaviour with no look of its own: the page styles them like a div.
const UNSTYLED =
  '^(Collapsible|CollapsibleContent|CollapsibleTrigger|MessageScroller[A-Za-z]*|ResizablePanel|ScrollArea|Tabs|TabsContent)$'
// Inline styles only for what the app measures while it runs: places and sizes. Never a colour.
const MEASURED = ['left', 'top', 'right', 'bottom', 'width', 'height', 'maxWidth', 'flexGrow', 'flexBasis', 'transform', 'clipPath', 'padding', 'paddingLeft', 'fontSize', 'lineHeight', 'counterReset']
// Feature modules (src/features/<name>/{main,renderer,shared}, see docs/adr/0001): the rest of the code imports a
// feature only through the index.ts of one of its three folders, and each process only its own side.
const ENTRY = 'Import a feature through its entry: features/<name>/main, /renderer or /shared (their index.ts).'
const DEEP_FEATURE = { regex: '(^|/)features/[^/]+/(main|renderer|shared)/.+', message: ENTRY }
// From inside a feature, another feature is ../../<name>/...
const DEEP_SIBLING = { regex: '^\\.\\./\\.\\./(?!\\.\\.)[^/]+/(main|renderer|shared)/.+', message: ENTRY }
const RENDERER_SIDE = {
  regex: '((^|/)features/[^/]+|^\\.\\.(/\\.\\./(?!\\.\\.)[^/]+)?)/renderer$',
  message: "Main, the preload and shared code never import a feature's renderer side."
}
const MAIN_SIDE = {
  regex: '((^|/)features/[^/]+|^\\.\\.(/\\.\\./(?!\\.\\.)[^/]+)?)/main$',
  message: "The renderer and shared code never import a feature's main side: call it through its IPC contract."
}
// Settings change only through src/main/settings/ (`applySettingsAction`), so the screens and the agent's tools share
// one set of rules: the rest of main imports its index, never its files.
const SETTINGS_INTERNALS = {
  regex: '(^|/)settings/(?!index$)[^/]+$',
  message: 'Import from src/main/settings (its index): settings are written only with applySettingsAction.'
}
// src/main/platform/ (OS differences, git) is plain Node: no Electron, no settings, nothing of the app but shared/.
const PLATFORM_ELECTRON = { regex: '^electron(/|$)', message: 'src/main/platform/ is plain Node: it never imports Electron.' }
const PLATFORM_OUTSIDE = {
  regex: '^\\.\\./(?!\\.\\./shared(/|$))',
  message: 'src/main/platform/ imports only its own files and ../../shared/*: pass what it needs in (see setToolOverrides).'
}
// Composition files list the features; a feature that imported one would import every other feature through it. Three
// levels up from a feature's file is src/ (`../shared/x` would be the feature's own shared folder).
const COMPOSITION = {
  regex: '^(\\.\\./){3,}(shared/(contracts|attachables|attachables/index|app-settings|api)|main/attachables(/index)?)$',
  message:
    'A feature never imports a composition file (CONTRACTS, the Attachable union and kinds, Settings, Api): import its own contract and types from its shared/ entry, core types from shared/core/*, kind types from shared/attachables/kind and main/attachables/kind.'
}
// The renderer's registries are composed from every feature's entry (workspace tabs, Settings pages, Attachable kinds):
// a feature exports its entry and imports only the entry types (@/workspace/tab-entry, @/settings/page-entry,
// @/attachables/kind).
const RENDERER_COMPOSITION = {
  regex: '^@/(workspace/tabs|settings/pages|attachables(/index)?)$',
  message:
    'A feature never imports a renderer registry: export its entry from its renderer side; the types are in @/workspace/tab-entry, @/settings/page-entry and @/attachables/kind.'
}
// src/shared/types.ts was a barrel over every type (restructure plan, decision 21), deleted in 5.2: a type is imported
// from its owner. These keep it from coming back: from a feature (three levels up is src/) or a package, and from core.
const TYPES_BARREL_MESSAGE = "There is no src/shared/types.ts: import the type from its owner, shared/core/*, a composition file or a feature's shared/ entry."
const TYPES_BARREL = { regex: '^(\\.\\./){3,}shared/types$|(^|/)src/shared/types$', message: TYPES_BARREL_MESSAGE }
const CORE_TYPES_BARREL = { regex: '^(\\.\\./)+shared/types$|^\\./types$|(^|/)src/shared/types$', message: TYPES_BARREL_MESSAGE }
// Packages (packages/*, docs/adr/0004) are source-only and outside the app: the app imports them through their
// package.json `exports`, never their files, and a package never reaches into the app (decision 19: the port is in the
// package, the adapter in the app).
const PACKAGE_INTERNALS = { regex: '^@renshi/[^/]+/src(/|$)', message: 'Import a package through its exports (@renshi/app-sdk, @renshi/app-sdk/server), not its src/.' }
const PACKAGE_APP = { regex: '^(@/|src/|(\\.\\./)*src/)', message: 'A package never imports the app: declare what it needs, the app implements it.' }
/** Relative imports leaving the package, for a file `depth` folders below packages/<name>/. */
const leavingPackage = (depth) => ({
  regex: `^(\\.\\./){${depth + 1},}`,
  message: 'A package imports only its own files and other packages (by name).'
})
// @renshi/design is below the SDK: the SDK may build on it, never the other way round.
const DESIGN_SDK = { regex: '^@renshi/app-sdk(/|$)', message: '@renshi/design never imports @renshi/app-sdk: the SDK builds on the design system, not the reverse.' }
// An app's page in its own frame (features/apps/frame, docs/adr/0007) has no window.api: it reaches Renshi only over its
// port (features/apps/shared/frame.ts), never through a client.
const FRAME_CLIENTS = {
  regex: '^@/lib/clients$|(^|/)renderer/client$',
  message: "The frame has no window.api: it asks Renshi over its port (shared/frame.ts's ops)."
}
const restrictImports = (...patterns) => ({ 'no-restricted-imports': ['error', { patterns: [...patterns, PACKAGE_INTERNALS] }] })

const COLOR_UTILS =
  'bg|text|border|border-[trblxyse]|ring|ring-offset|outline|fill|stroke|decoration|divide|shadow|inset-ring|accent|caret|placeholder|from|via|to'

/** The Tailwind rules for `files`, whose classes must exist in the Tailwind entry `entryPoint`. */
const tailwindRules = (files, entryPoint) => ({
  files,
  extends: [betterTailwindcss.configs.recommended],
  settings: {
    'better-tailwindcss': {
      entryPoint,
      // shadcn components use cn(), cva() and clsx().
      callees: ['cn', 'cva', 'clsx', 'twMerge'],
      attributes: ['className', 'class', /.*ClassName$/.source]
    }
  },
  rules: {
    // Formatting-only rule; multi-line class strings in JSX hurt readability.
    'better-tailwindcss/enforce-consistent-line-wrapping': 'off',
    'better-tailwindcss/enforce-consistent-class-order': 'warn',

    // Every class must exist in Tailwind or be registered in theme.css.
    'better-tailwindcss/no-unknown-classes': 'error',

    // Design-token enforcement.
    'better-tailwindcss/no-restricted-classes': [
      'error',
      {
        restrict: [
          {
            pattern: `^(?:[\\w-]+:)*(?:${COLOR_UTILS})-(?:${PALETTE})-\\d{2,3}(?:/\\d+)?$`,
            message:
              'Raw palette color "$0". Use a semantic token (bg-background, text-muted-foreground, border-border, text-destructive, text-success, ...). Add new tokens in theme.css.'
          },
          {
            pattern: `^(?:[\\w-]+:)*(?:${COLOR_UTILS})-\\[(?:#|rgb|hsl|oklch|color|var\\().*\\]$`,
            message:
              'Arbitrary color "$0". Colors must come from the tokens in theme.css.'
          },
          {
            pattern: '^(?:[\\w-]+:)*(?:bg|text|border|ring)-(?:white|black)(?:/\\d+)?$',
            message:
              'Hard-coded "$0". Use a semantic token so it follows the theme.'
          },
          {
            pattern: '^dark:(?:' + COLOR_UTILS + ')-',
            message:
              'Manual dark-mode color override "$0". Semantic tokens already switch with the theme.'
          },
          {
            pattern: '^(?:[\\w-]+:)*space-[xy]-',
            message: 'Use flex/grid with gap-* instead of "$0".'
          },
          {
            pattern: '^(?:[\\w-]+:)*(?:rounded|text|font|p|px|py|m|mx|my|gap|w|h|size)-\\[',
            message:
              'Arbitrary value "$0". Use the spacing/typography/radius scale, or add a token in theme.css.'
          },
          {
            pattern: '^(?:[\\w-]+:)*!',
            message: 'No !important ("$0"). Fix the specificity instead.'
          }
        ]
      }
    ]
  }
})

export default defineConfig([
  // Sibling worktrees checked out under .claude/worktrees are linted from their own folder.
  globalIgnores(['out/**', 'dist/**', 'node_modules/**', '.playwright-mcp/**', '.claude/worktrees/**']),

  // ---- TypeScript / React (all source) ----
  {
    files: ['src/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}', 'electron.vite.config.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-explicit-any': 'error'
    }
  },
  {
    // Main-process IPC/SDK glue predates the lint setup; tighten to 'error' once typed.
    files: ['src/main/**/*.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'warn' }
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}', 'src/features/*/renderer/**/*.{ts,tsx}', 'src/features/*/frame/**/*.{ts,tsx}', 'packages/design/src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']]
  },

  // ---- Module seams (one rule set per file group: a later no-restricted-imports replaces an earlier one) ----
  { files: ['src/main/**/*.ts'], ignores: ['src/main/settings/**', 'src/main/platform/**'], rules: restrictImports(SETTINGS_INTERNALS, DEEP_FEATURE, RENDERER_SIDE, CORE_TYPES_BARREL) },
  { files: ['src/main/settings/**/*.ts'], rules: restrictImports(DEEP_FEATURE, RENDERER_SIDE, CORE_TYPES_BARREL) },
  { files: ['src/main/platform/**/*.ts'], rules: restrictImports(PLATFORM_ELECTRON, PLATFORM_OUTSIDE, CORE_TYPES_BARREL) },
  { files: ['src/preload/**/*.ts', 'src/shared/**/*.ts'], rules: restrictImports(DEEP_FEATURE, RENDERER_SIDE, MAIN_SIDE, CORE_TYPES_BARREL) },
  { files: ['src/renderer/**/*.{ts,tsx}'], rules: restrictImports(DEEP_FEATURE, MAIN_SIDE, CORE_TYPES_BARREL) },
  { files: ['src/features/*/main/**/*.ts'], rules: restrictImports(SETTINGS_INTERNALS, DEEP_FEATURE, DEEP_SIBLING, RENDERER_SIDE, COMPOSITION, TYPES_BARREL) },
  { files: ['src/features/*/renderer/**/*.{ts,tsx}'], rules: restrictImports(DEEP_FEATURE, DEEP_SIBLING, MAIN_SIDE, COMPOSITION, RENDERER_COMPOSITION, TYPES_BARREL) },
  { files: ['src/features/*/shared/**/*.ts'], rules: restrictImports(DEEP_FEATURE, DEEP_SIBLING, RENDERER_SIDE, MAIN_SIDE, COMPOSITION, TYPES_BARREL) },
  {
    files: ['src/features/*/frame/**/*.{ts,tsx}'],
    rules: restrictImports(DEEP_FEATURE, DEEP_SIBLING, RENDERER_SIDE, MAIN_SIDE, COMPOSITION, RENDERER_COMPOSITION, TYPES_BARREL, FRAME_CLIENTS)
  },
  ...[0, 1, 2, 3, 4].flatMap((depth) => [
    { files: [`packages/*/${'*/'.repeat(depth)}*.{ts,tsx}`], rules: restrictImports(TYPES_BARREL, PACKAGE_APP, leavingPackage(depth)) },
    { files: [`packages/design/${'*/'.repeat(depth)}*.{ts,tsx}`], rules: restrictImports(TYPES_BARREL, PACKAGE_APP, leavingPackage(depth), DESIGN_SDK) }
  ]),

  // ---- Platforms: main tells the OS apart in one place (src/main/platform). Reading the value (telemetry's $os, a
  // prebuild folder) stays allowed; comparing it does not. Tests may skip on the OS they run on.
  {
    files: ['src/main/**/*.ts', 'src/features/*/main/**/*.ts'],
    ignores: ['src/main/platform/**', '**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "BinaryExpression > MemberExpression[object.name='process'][property.name='platform']",
          message: 'Use isMac / isWindows / isLinux from src/main/platform.'
        },
        {
          // Anything can be thrown: `err.message` of a string is undefined (F60).
          selector: "CallExpression[callee.property.name='catch'] > ArrowFunctionExpression > Identifier.params[typeAnnotation.typeAnnotation.typeName.name='Error']",
          message: 'A .catch gets unknown: take (err: unknown) and errorMessage(err) from shared/core/errors.'
        }
      ]
    }
  },

  // ---- window.api (decision 15): the renderer calls main only through the client modules, each the one reader of its
  // contracts: core ones in src/renderer/src/lib/clients.ts, a feature's (and the other features' it calls) in its
  // renderer/client.ts.
  {
    files: ['src/renderer/**/*.{ts,tsx}', 'src/features/*/renderer/**/*.{ts,tsx}'],
    ignores: ['src/features/*/renderer/client.ts', 'src/renderer/src/lib/clients.ts', '**/*.test.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'window',
          property: 'api',
          message: "Call main through a client: core contracts from '@/lib/clients', a feature's from its renderer/client.ts."
        }
      ]
    }
  },

  {
    files: ['src/features/*/frame/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-properties': ['error', { object: 'window', property: 'api', message: FRAME_CLIENTS.message }]
    }
  },

  // ---- A promise dropped with `void` hides its failure (renderer F40): report a user action (`report` in
  // @/lib/report: a toast), `.catch(ignore)` a background read. Syntactic, so no type-aware linting.
  {
    files: ['src/renderer/**/*.{ts,tsx}', 'src/features/*/renderer/**/*.{ts,tsx}', 'src/features/*/frame/**/*.{ts,tsx}'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...[
          "UnaryExpression[operator='void'] > CallExpression[callee.object.name=/[cC]lient$/]",
          "UnaryExpression[operator='void'] > CallExpression[callee.name='applySettings']",
          "UnaryExpression[operator='void'] > CallExpression[callee.property.name='then'][arguments.length=1]",
          "UnaryExpression[operator='void'] > CallExpression[callee.property.name='finally']"
        ].map((selector) => ({ selector, message: 'A rejection here goes unseen: report() a user action, .catch(ignore) a background read (@/lib/report).' }))
      ]
    }
  },

  // ---- Tailwind / design tokens: the renderer against its globals.css, @renshi/design against its own theme ----
  tailwindRules(['src/renderer/**/*.{ts,tsx}', 'src/features/*/renderer/**/*.{ts,tsx}', 'src/features/*/frame/**/*.{ts,tsx}'], 'src/renderer/src/styles/globals.css'),
  tailwindRules(['packages/design/src/**/*.{ts,tsx}'], 'packages/design/src/styles/theme.css'),

  // ---- Design system (@shadcn/lint): how the primitives are used. Its errors name the sizes, variants and tokens to
  // use instead.
  {
    files: ['src/renderer/**/*.{ts,tsx}', 'src/features/*/renderer/**/*.{ts,tsx}', 'src/features/*/frame/**/*.{ts,tsx}', 'packages/design/src/**/*.{ts,tsx}'],
    plugins: { shadcn },
    settings: { shadcn: { ui: '@renshi/design/components', themeImports: ['^@renshi/design/'], note: 'See "Looks are variants" in packages/design/CLAUDE.md.' } },
    rules: {
      'shadcn/no-restyle': [
        'error',
        {
          allow: ANYWHERE,
          contracts: [
            { pattern: CONTAINERS, allow: [...ANYWHERE, 'spacing'] },
            { pattern: UNSTYLED, allow: ['layout', 'spacing', 'color', 'typography', 'shape', 'effects', 'motion'] },
            // Their padding is a variant; the space between their children is the page's.
            { pattern: '^(PopoverContent|Card)$', allow: [...ANYWHERE, 'gap'] },
            // It takes the focus for its arrow keys, and shows it on its rows.
            { pattern: '^Command$', allow: [...ANYWHERE, 'spacing', 'outline-none'] },
            { pattern: '^Skeleton$', allow: [...ANYWHERE, 'shape'] },
            { pattern: '^Spinner$', allow: [...ANYWHERE, 'color'] }
          ]
        }
      ],
      'shadcn/no-raw-colors': 'error',
      // Custom grid columns, heights, the properties a transition names and the length of a fade have no tokens.
      'shadcn/no-arbitrary-values': ['error', { allow: ['layout', 'motion', 'mask-*'] }],
      'shadcn/no-inline-styles': ['error', { allow: MEASURED }],
      // Names shadcn's own files carry with no CSS behind them.
      'shadcn/no-unknown-classes': ['error', { allow: ['cn-input-otp', 'toaster', 'origin-top-center'] }],
      'shadcn/require-static-classes': 'error'
    }
  },
  // The primitives own their look.
  {
    files: ['packages/design/src/components/**'],
    rules: {
      'shadcn/no-restyle': 'off',
      'shadcn/no-arbitrary-values': 'off',
      'shadcn/require-static-classes': 'off'
    }
  },
  // shadcn's chart writes its series' colours, which come with the data, into a <style>.
  { files: ['packages/design/src/components/chart.tsx'], rules: { 'shadcn/no-inline-styles': 'off' } },

  // ---- Style: the two things the code disagreed on (quotes, semicolons), no reflow. Line width and trailing commas
  // stay by hand. The included apps (resources/apps) are linted for this alone; shadcn's files are the CLI's.
  {
    files: ['src/**/*.{ts,tsx}', 'packages/**/*.{ts,tsx}', 'resources/apps/**/*.{ts,tsx}', '*.config.{ts,js}', 'scripts/**/*.{js,mjs,cjs}'],
    ignores: ['packages/design/src/components/**'],
    languageOptions: { parser: tseslint.parser },
    // react-hooks is known there so the apps' own disable comments name a rule that exists.
    plugins: { '@stylistic': stylistic, 'react-hooks': reactHooks },
    rules: {
      '@stylistic/quotes': ['error', 'single', { avoidEscape: true, allowTemplateLiterals: 'always' }],
      '@stylistic/semi': ['error', 'never']
    }
  },
  // The apps' comments disable rules this config does not run on them (their checks are `pnpm typecheck:apps`).
  { files: ['resources/apps/**/*.{ts,tsx}'], linterOptions: { reportUnusedDisableDirectives: 'off' } },

  // shadcn primitives are CLI-managed (pnpm dlx shadcn@latest add <name> -o). They legitimately
  // use dark: variants and arbitrary values, so only correctness rules apply there.
  {
    files: ['packages/design/src/components/**', 'src/renderer/src/lib/highlighter.tsx', 'src/renderer/src/hooks/use-highlighted-code.ts'],
    rules: {
      'better-tailwindcss/enforce-consistent-class-order': 'off',
      'better-tailwindcss/enforce-canonical-classes': 'off',
      'better-tailwindcss/no-unknown-classes': 'off',
      'better-tailwindcss/no-restricted-classes': 'off'
    }
  }
])
