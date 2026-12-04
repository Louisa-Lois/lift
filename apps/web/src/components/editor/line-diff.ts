/**
 * Which lines of a file differ from what GitHub has, for the gutter's change marks (UI-03): added
 * lines, changed lines, and the spots where lines were removed. A longest-common-subsequence over
 * lines, after trimming the common start and end, which is all the gutter needs and quick for the
 * files the editor opens (text up to 512 KB). Very long changed middles are skipped, not slowed.
 */

export interface LineChanges {
  /** 1-based line numbers in the current text. */
  added: number[];
  modified: number[];
  /** The line after which lines were removed (0 means before the first line). */
  removedAfter: number[];
  /** Lines added and lines removed, for "+3 −1". */
  plus: number;
  minus: number;
}

const MAX_CELLS = 4_000_000;

export function lineChanges(base: string, current: string): LineChanges | null {
  const a = base.split("\n");
  const b = current.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const n = endA - start;
  const m = endB - start;
  const result: LineChanges = { added: [], modified: [], removedAfter: [], plus: 0, minus: 0 };
  if (n === 0 && m === 0) return result;
  if (n * m > MAX_CELLS) return null;

  // LCS lengths, from the end, over the changed middle.
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] =
        a[start + i] === b[start + j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }

  // Walk it, grouping runs of removals and additions into hunks.
  let i = 0;
  let j = 0;
  let removed = 0;
  let added: number[] = [];
  const flush = () => {
    const paired = Math.min(removed, added.length);
    result.modified.push(...added.slice(0, paired));
    result.added.push(...added.slice(paired));
    if (removed > added.length) result.removedAfter.push(start + j);
    removed = 0;
    added = [];
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) {
      flush();
      i++;
      j++;
    } else if (
      j < m &&
      (i === n || (table[i * width + j + 1] ?? 0) >= (table[(i + 1) * width + j] ?? 0))
    ) {
      added.push(start + j + 1);
      result.plus++;
      j++;
    } else {
      removed++;
      result.minus++;
      i++;
    }
  }
  flush();
  return result;
}
