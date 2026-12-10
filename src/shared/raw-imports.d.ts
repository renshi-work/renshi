// A file's text, bundled in at build time (Vite's ?raw): built-in skills' Markdown (features/skills/shared/builtin-skills.ts), @renshi/design's theme.css for
// the apps' Tailwind (features/apps main/build/compile.ts). Main and renderer both include src/shared.
declare module '*?raw' {
  const text: string
  export default text
}

// Vite's import.meta.glob, for files bundled in by pattern (the shadcn skill's references, features/skills/shared/builtin-skills.ts). The main
// process's tsconfig has no vite/client types.
interface ImportMeta {
  glob<T = unknown>(pattern: string | string[], options: { query?: string; import?: string; eager: true }): Record<string, T>
}
