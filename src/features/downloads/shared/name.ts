import type { Download } from '.'

/** Extensions test runners and module loaders pick files by: a download with one is stored as `<name>.download`. */
export const CODE_EXTENSIONS = new Set(['js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'py', 'rb', 'sh', 'ps1', 'bat', 'cmd'])

/** The name a download is shown under: the real one, whatever it is stored as. */
export const downloadName = (d: Pick<Download, 'file' | 'name'>) => d.name ?? d.file
