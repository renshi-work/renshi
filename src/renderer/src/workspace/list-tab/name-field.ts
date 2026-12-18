/** What a name field selects as it opens: a file's name up to its last dot, all of a folder's or a dot file's. */
export function nameSelection(name: string, folder: boolean): [number, number] {
  const dot = name.lastIndexOf('.')
  return !folder && dot > 0 ? [0, dot] : [0, name.length]
}

/**
 * Whether the user went to something else while a typed name was being applied (a click on another row ends the field
 * and submits it): the keyboard then stays there, not on the renamed row. The field itself or nothing: it did not.
 */
export function wentElsewhere(active: Pick<Element, 'hasAttribute'> | null, body: unknown): boolean {
  return !!active && active !== body && !active.hasAttribute('data-name-field')
}
