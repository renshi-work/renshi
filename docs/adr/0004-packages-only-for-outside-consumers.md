# Packages only for outside consumers; the app stays at the root

The repo is a pnpm workspace with two source-only packages, `@vqa/design` (the shadcn primitives and the theme) and
`@vqa/app-sdk` (the contract installed apps build against), while the desktop app stays at the repo root and is
organised in feature modules (ADR 0001). Installed apps keep importing `@vqa/ui`, `@vqa/app` and `@vqa/server`: those
module ids are a public surface, declared and frozen by the SDK (`SDK_VERSION`, `api/v1.json`), with apps naming the
range they need in `vqa.sdk`.

## Considered Options

- **The app moved to `apps/desktop`**: touches electron-builder, electron-vite, CI, scripts and every doc path for no
  gain while there is one app.
- **A package per process or per feature**: the same layering with more config (ADR 0001).
- **Platform as a package**: it has one consumer; it is a node-only folder (`src/main/platform/`) until a second
  appears.
- **Built packages / TS project references**: a build step and declaration emit for nothing; TS7 native and
  electron-vite read the sources.
