import type { Node as PmNode } from '@tiptap/pm/model'

/** The document as plain text, with the position of every character; blocks end with "\n". */
export interface DocText {
  text: string
  pos: number[]
}

export function docText(doc: PmNode): DocText {
  let text = ''
  const pos: number[] = []
  doc.descendants((node, nodePos) => {
    if (!node.isTextblock) return true
    node.forEach((child, offset) => {
      if (!child.isText) {
        // Inline atoms (hard breaks…) count as one character.
        text += ' '
        pos.push(nodePos + 1 + offset)
        return
      }
      const value = child.text ?? ''
      for (let i = 0; i < value.length; i++) pos.push(nodePos + 1 + offset + i)
      text += value
    })
    // A separator after each block, standing at its end.
    text += '\n'
    pos.push(nodePos + node.nodeSize - 1)
    return false
  })
  return { text, pos }
}
