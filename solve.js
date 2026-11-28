// fast-diff: a faster drop-in for makefun-diff 1.0.0.
//
// It returns exactly the reference's patch for every input, but spends its
// time differently. The reference builds one small object per Myers step and
// compares whole line strings inside its snakes. This module instead:
//
//  - turns every distinct line into one small integer id in a table shared by
//    both texts, so a line comparison is a single integer compare;
//  - runs Myers on those ids, keeping only the furthest old-text position
//    reached on each diagonal in one flat Int32Array (one entry per diagonal
//    per depth, no object per step), then walks the stored layers back to
//    rebuild the very same edit script the reference picks;
//  - rebuilds the patch with the reference's own hunk and context rules.
//
// The search itself follows the reference's rule exactly: the common prefix
// is kept, then the common suffix of what is left; between them Myers's
// greedy search keeps, on each diagonal, the path reaching furthest into the
// old text, a deletion winning when both moves reach the same point, a move
// past either text's end never a candidate, no edge diagonal pruned, and
// every run of equal lines followed as far as it goes. The first path to
// reach both ends is the script.
//
// Nothing is cached between cases: each run() call builds its own tables, so
// two executions answer byte for byte alike.

/** The patch's first word, as the reference writes it. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** Run kinds, internal only (the patch writes them as =, - and +). */
const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * One text cut into lines, each line an integer id and its written form.
 * Lines are cut after every '\n' only; a last line with no '\n' is a line
 * too, and it gets a different id from the same text with one, so "foo" and
 * "foo\n" never compare equal. The empty text has no lines.
 */
function splitLines(text, table) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const count = parts[last] === '' ? last : last + 1;
  const ids = new Int32Array(count);
  const lines = new Array(count);
  for (let i = 0; i < count; i++) {
    const part = parts[i];
    if (i < last) {
      let id = table.get(part);
      if (id === undefined) {
        id = table.size;
        table.set(part, id);
      }
      ids[i] = id;
      lines[i] = part + '\n';
    } else {
      // No trailing newline: key it with one so it can never share an id
      // with the same text that does end in a newline.
      const key = part + '\n';
      let id = table.get(key);
      if (id === undefined) {
        id = table.size;
        table.set(key, id);
      }
      ids[i] = id;
      lines[i] = part;
    }
  }
  return { ids, lines, count };
}

/**
 * The edit script of id array `a` (length n) into id array `b` (length m),
 * as runs [{ kind, count }] in order: the reference's Myers search, with its
 * tie-break, rebuilt from stored furthest-x layers instead of from a chain
 * of path objects.
 *
 * Layers are kept flat: layer d starts at d * (d + 1) / 2 and holds d + 1
 * entries, entry j for diagonal k = 2j - d, the furthest old-text position
 * reached on that diagonal after d edits and its snake, or -1 when no path
 * reaches it. The buffer grows by doubling as the search deepens.
 */
function myersRuns(a, b, n, m) {
  let cap = 1 << 20;
  let v = new Int32Array(cap);
  const need = (entries) => {
    if (entries <= cap) return;
    let next = cap;
    while (next < entries) next *= 2;
    const grown = new Int32Array(next);
    grown.set(v.subarray(0, cap));
    v = grown;
    cap = next;
  };

  // Depth 0: the opening snake from (0, 0).
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) {
    x++;
    y++;
  }
  v[0] = x;
  let depth = -1;
  if (x >= n && y >= m) depth = 0;

  for (let d = 1; depth < 0 && d <= n + m; d++) {
    const start = (d * (d + 1)) >> 1;
    const prevStart = ((d - 1) * d) >> 1;
    need(start + d + 1);
    // The step from one diagonal to the next: the insertion parent of this
    // diagonal is the deletion parent of the next, so one load per step
    // serves both.
    const step = (j, k, delParent, insParent) => {
      let byDelete = -1;
      if (delParent >= 0 && delParent < n) byDelete = delParent + 1;
      let byInsert = -1;
      if (insParent >= 0 && insParent - (k + 1) < m) byInsert = insParent;
      if (byDelete < 0 && byInsert < 0) {
        v[start + j] = -1;
        return false;
      }
      // Furthest into the old text wins; the deletion wins a tie.
      let nx = byInsert < 0 || byDelete >= byInsert ? byDelete : byInsert;
      let ny = nx - k;
      // The snake: every equal line as far as it goes.
      while (nx < n && ny < m && a[nx] === b[ny]) {
        nx++;
        ny++;
      }
      v[start + j] = nx;
      return nx >= n && ny >= m;
    };
    // Diagonal -d (j = 0): an insertion only.
    if (step(0, -d, -1, v[prevStart])) {
      depth = d;
      break;
    }
    let delParent = v[prevStart];
    let done = false;
    for (let j = 1; j < d; j++) {
      const insParent = v[prevStart + j];
      if (step(j, 2 * j - d, delParent, insParent)) {
        depth = d;
        done = true;
        break;
      }
      delParent = insParent;
    }
    if (done) break;
    // Diagonal d (j = d): a deletion only.
    if (step(d, d, v[prevStart + d - 1], -1)) depth = d;
  }

  // Walk the stored layers back from (n, m). At each depth the move taken
  // is re-derived from the two candidates by the same rule the search used,
  // so the script rebuilt is the one the search chose.
  const reversed = [];
  const pushReversed = (kind, count) => {
    const lastRun = reversed[reversed.length - 1];
    if (lastRun !== undefined && lastRun.kind === kind) lastRun.count += count;
    else reversed.push({ kind, count });
  };
  let cx = n;
  let cy = m;
  for (let d = depth; d >= 1; d--) {
    const k = cx - cy;
    const j = (k + d) >> 1;
    const prevStart = ((d - 1) * d) >> 1;
    let byDelete = -1;
    if (j > 0) {
      const pv = v[prevStart + j - 1];
      if (pv >= 0 && pv < n) byDelete = pv + 1;
    }
    let byInsert = -1;
    if (j < d) {
      const pv = v[prevStart + j];
      if (pv >= 0 && pv - (k + 1) < m) byInsert = pv;
    }
    const tookDelete = byInsert < 0 || byDelete >= byInsert;
    let beforeSnake;
    let prevX;
    if (tookDelete) {
      beforeSnake = byDelete;
      prevX = v[prevStart + j - 1];
    } else {
      beforeSnake = byInsert;
      prevX = v[prevStart + j];
    }
    if (cx > beforeSnake) pushReversed(KEEP, cx - beforeSnake);
    pushReversed(tookDelete ? DELETE : INSERT, 1);
    cx = prevX;
    cy = cx - (tookDelete ? k - 1 : k + 1);
  }
  if (cx > 0) pushReversed(KEEP, cx);
  reversed.reverse();
  return reversed;
}

/** A line as the patch writes it: its op, the line, and a "%" line of its own when the line had no newline. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/**
 * The reference's patch of the two texts, from their line ids and written
 * lines: prefix kept, suffix kept, the Myers script between them, change
 * runs grouped into hunks with up to 3 kept lines of context, runs at most
 * 6 kept lines apart sharing a hunk.
 */
function buildPatch(aIds, bIds, aLines, bLines, n, m) {
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(
    ...myersRuns(
      aIds.subarray(prefix, n - suffix),
      bIds.subarray(prefix, m - suffix),
      n - prefix - suffix,
      m - prefix - suffix,
    ),
  );
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two
  // kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', aLines[at]));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input, computed faster. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const table = new Map();
  const oldText = splitLines(input.old, table);
  const newText = splitLines(input.new, table);
  return buildPatch(oldText.ids, newText.ids, oldText.lines, newText.lines, oldText.count, newText.count);
}
