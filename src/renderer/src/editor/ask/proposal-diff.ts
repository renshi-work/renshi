import { ChangeSet, simplifyChanges, type Change } from '@tiptap/pm/changeset'
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import type { StepMap } from '@tiptap/pm/transform'

/**
 * The words a proposal changed, from the document before to the one proposed (the transaction's maps): whole words,
 * marks and attributes left out of the comparison (prosemirror-changeset's default), so a word made bold is unchanged.
 */
export function proposalChanges(before: PmNode, after: PmNode, maps: readonly StepMap[]): Change[] {
  return simplifyChanges(ChangeSet.create(before).addSteps(after, maps, null).changes, after)
}

/** The stretches between the changes, in both documents: the same text before and after. */
export function unchanged(changes: readonly Change[], sizeA: number, sizeB: number): { fromA: number; toA: number; fromB: number; toB: number }[] {
  const gaps: { fromA: number; toA: number; fromB: number; toB: number }[] = []
  let a = 0
  let b = 0
  for (const c of changes) {
    if (c.fromB > b) gaps.push({ fromA: a, toA: c.fromA, fromB: b, toB: c.fromB })
    a = c.toA
    b = c.toB
  }
  if (sizeB > b) gaps.push({ fromA: a, toA: sizeA, fromB: b, toB: sizeB })
  return gaps
}

/**
 * The old text's marks put back on the text the answer left unchanged, between `from` and `to` (the answer, in `tr`'s
 * document): an agent that wrote "10:00" without its bold, or a link's words without the link, keeps them. A mark the
 * answer gives that text itself (another link) wins. The positions do not move (only marks are added).
 */
export function carryMarks(tr: Transaction, before: PmNode, changes: readonly Change[], from: number, to: number) {
  for (const gap of unchanged(changes, before.content.size, tr.doc.content.size)) {
    const fromB = Math.max(gap.fromB, from)
    const toB = Math.min(gap.toB, to)
    if (fromB >= toB) continue
    const shift = gap.fromB - gap.fromA
    before.nodesBetween(fromB - shift, toB - shift, (node, pos) => {
      if (!node.isText) return
      const start = Math.max(pos, fromB - shift) + shift
      const end = Math.min(pos + node.nodeSize, toB - shift) + shift
      for (const mark of node.marks) {
        if (start < end && !tr.doc.rangeHasMark(start, end, mark.type)) tr.addMark(start, end, mark)
      }
    })
  }
}

/** What the diff draws: the text inserted (ranges of the proposed document) and the old text deleted, where it was. */
export interface ProposalMarks {
  inserted: { from: number; to: number }[]
  deleted: { at: number; text: string }[]
}

export function proposalMarks(before: PmNode, changes: readonly Change[]): ProposalMarks {
  const inserted: ProposalMarks['inserted'] = []
  const deleted: ProposalMarks['deleted'] = []
  for (const c of changes) {
    if (c.toB > c.fromB) inserted.push({ from: c.fromB, to: c.toB })
    const text = before.textBetween(c.fromA, c.toA, ' ', ' ')
    if (text.trim()) deleted.push({ at: c.fromB, text })
  }
  return { inserted, deleted }
}
