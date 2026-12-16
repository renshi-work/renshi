/**
 * How many folders of a path give way, from the left, so that the name shows whole: what is dropped goes behind a "…",
 * `more` wide. Widths in px, a folder's with the line after it. The name alone is cut once no folder is left.
 */
export function droppedFolders(folders: readonly number[], name: number, room: number, more: number): number {
  let width = folders.reduce((sum, folder) => sum + folder, name)
  // Not measured yet.
  if (room <= 0 || width <= room) return 0
  for (const [i, folder] of folders.entries()) {
    width -= folder
    if (width + more <= room) return i + 1
  }
  return folders.length
}
