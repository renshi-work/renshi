/** Vite's worker import as a URL (`recorder.ts` loads the AudioWorklet with it); the renderer's tsconfig has no `vite/client`. */
declare module '*?worker&url' {
  const url: string
  export default url
}
