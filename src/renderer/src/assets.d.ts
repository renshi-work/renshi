/**
 * The part of Vite's `import.meta.glob` the renderer uses (lib/file-formats: the format icons in
 * assets/file-types, as URLs). Vite's own client types are not loaded (`types: []`), as in env.d.ts.
 */
interface ImportMeta {
  glob<T>(pattern: string, options: { eager: true; query?: string; import?: string }): Record<string, T>
}
