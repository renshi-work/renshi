/** What a name field selects as it opens: a file's name up to its last dot, all of a folder's or a dot file's. */
export function nameSelection(name: string, folder: boolean): [number, number] {
  const dot = name.lastIndexOf('.')
  return !folder && dot > 0 ? [0, dot] : [0, name.length]
}
