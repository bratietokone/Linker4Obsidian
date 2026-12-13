import type { Transaction } from '@codemirror/state';

/** Deliberately narrow fast path. Such lines are unindented, nonblank,
 * have no container/fence/comment/code markers or link syntax, and cannot
 * start/close frontmatter. They have identical protection-state transitions
 * even inside an existing protected region. All other edits require a
 * complete document scan; this is not an incremental Markdown parser.
 */
function neutralLine(text: string): boolean {
  return /^[\p{L}][\p{L}\p{N} \t.,!?;:'"-]*$/u.test(text);
}

export function onlyNeutralLineEdits(transaction: Transaction): boolean {
  if (!transaction.docChanged) return false;
  const before = transaction.startState.doc;
  const after = transaction.newDoc;
  let safe = true;
  transaction.changes.iterChanges((fromA, toA, fromB, toB) => {
    if (!safe) return;
    const oldLine = before.lineAt(fromA);
    const newLine = after.lineAt(fromB);
    // Neither side may include a line break. Test the entire old/new line,
    // not only the inserted text, including all changes on that line.
    if (toA > oldLine.to || toB > newLine.to ||
        !neutralLine(oldLine.text) || !neutralLine(newLine.text)) safe = false;
  });
  return safe;
}
