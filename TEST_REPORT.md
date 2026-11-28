# TEST_REPORT.md — fast-diff (diff-speed-01-run-20261126)

## What was built

A faster drop-in for makefun-diff 1.0.0: `solve.js` exports `run(input)`,
which returns exactly the reference's patch for `{ old, new }` — same line
splitting (cut after every `\n` only; a trailing line without `\n` is a line
too; lines equal only when the same code units, newline included), same Myers
greedy edit script (prefix/suffix trim, furthest-reaching path per diagonal,
deletion preferred on ties, no edge pruning, equal runs followed fully, first
path to reach both ends), same patch format (header line, hunks with
`@ os ol ns nl`, `=`/`-`/`+` lines, deletions before insertions, 3 kept lines
of context, hunks merged when at most 6 kept lines apart, `%` after a line
with no trailing newline).

How it is faster than the reference:

- Every distinct line becomes one integer id in a table shared by both texts
  (a bare last line gets a different id from the same text with a newline),
  so a line comparison is one integer compare.
- Myers runs on those ids, keeping only the furthest old-text position per
  diagonal in one flat `Int32Array` (one entry per diagonal per depth, no
  object per step), with the insertion parent of one diagonal carried over as
  the deletion parent of the next (one array load per step). The stored
  layers are then walked back to rebuild the exact same edit script the
  reference picks, with the same tie-break and the same end-of-text guards.
- Nothing is cached between cases: each `run()` builds its own tables, so
  two executions answer byte for byte alike.

`main.ts` is the harness driver: reads `/input/cases.json`, answers each case
with `run`, writes `/output/answers.json`. It sets
`--no-incremental-marking` before importing `solve.js`, as the house baseline
does.

## Files

| File | Size | SHA-256 |
| --- | --- | --- |
| `solve.js` | 10,549 B | `3af101f50812518f1a5f6c074c98a4c2418ab88085bb227b60cdd9a0d6a48ac9` |
| `main.ts` | 1,451 B | `d1b8396c7c323fe54207a3326239dcf06b9bf62c4d17e8a4b6da241fe74e8cd2` |
| `README.md` | 2,199 B | `a924aff71432466bf002ea60eaeb389458e82ff36f09f920b31a528e4a85ec3a` |
| `LICENSE` | 1,090 B | `eec0d63529c40cb8be986bfd0bf9d964280434ed991be28a6d7c48a76d245db3` |
| `bench.mjs` | 1,834 B | `cfa43eaab0ccf2017e8123f5cdcb043cecd9d4f89e40bcf7c545db5866327b47` |
| `TEST_REPORT.md` | this file | — |

Total build dir: 17,123 B — far under the 1 MiB (1,048,576 B) repository cap.
`LICENSE` first line verified by reading the file:
`SPDX-License-Identifier: MIT`.

## Correctness verification

All comparisons are byte-for-byte equality of the full patch string against
the reference (makefun-diff 1.0.0, the kit's baseline/oracle).

- **Practice set (kit): 4/4 match.** `bench.mjs ./solve.js
  <kit>/practice/input/cases.json <kit>/practice/reference/expected.json 5`
  → `ALL CASES MATCH`.
- **Fresh generated sets: 12/12 match.** Three new 4-case sets drawn with the
  kit's own generator (`draw.ts`, seeds sha256("diff-fresh-alpha" /
  "bravo" / "charlie")), each checked against the generator oracle's
  `expected.json` → `ALL CASES MATCH` on all three sets.
- **Edge cases: 31/31 match.** Both empty, one side empty, identical texts
  (with and without trailing newline), single line, just `"\n"`, trailing
  newline vs none, CR-only, CRLF vs LF, CRLF with flipped lines, all
  deleted, all inserted, one line changed, adjacent swap, repeated lines
  grown/shrunk, blank lines, empty line vs none, long common prefix/suffix
  (500 lines), moved block, deleted middle run, unicode, emoji, no-newline
  both ends, only-newline difference, 2,000 identical lines + 1 change,
  alternating lines.
- **Random fuzz: 300/300 match.** Small random texts (1–40 lines over a
  10-word vocabulary, random trailing newline) compared against the
  reference.
- **Driver end-to-end:** `MAKEFUN_INPUT_DIR=<kit>/practice/input
  MAKEFUN_OUTPUT_DIR=/tmp/diff-out node main.ts` → `answers.json` matches
  `expected.json` on all 4 cases; a second run to another directory produces
  a byte-identical `answers.json` (deterministic).

Practice-case shape (for the record): old texts 21,584–31,525 lines,
edit distance D 3,477–3,979, Myers steps 6.0–7.9M per case.

## Benchmarks

Method: reference `solve.js` (kit baseline) and this `solve.js` timed
alternately in one process, 7 runs per case, median per case; totals are
sums of per-case medians. Local Node v24.22.1 (grader runs Node 22.23.4;
the code uses only stable features available on both).

Practice set:

| Case | Reference (median) | fast-diff (median) | Speedup |
| --- | --- | --- | --- |
| g-0001 | 335.2 ms | 110.9 ms | 3.02× |
| g-0002 | 339.0 ms | 118.4 ms | 2.86× |
| g-0003 | 277.8 ms | 88.1 ms | 3.15× |
| g-0004 | 288.3 ms | 95.4 ms | 3.02× |
| **Total** | **1,240.4 ms** | **412.9 ms** | **3.00×** |

Fresh generated set "alpha" (unseen seed, same method):

| Case | Reference (median) | fast-diff (median) | Speedup |
| --- | --- | --- | --- |
| g-0001 | 401.4 ms | 122.8 ms | 3.27× |
| g-0002 | 212.4 ms | 79.1 ms | 2.69× |
| g-0003 | 207.7 ms | 69.6 ms | 2.99× |
| g-0004 | 222.4 ms | 79.2 ms | 2.81× |
| **Total** | **1,044.0 ms** | **350.6 ms** | **2.98×** |

Fresh sets bravo/charlie (fast-diff only, medians of 3 runs): totals
497.5 ms and 506.9 ms, all cases matching.

## Gate limits

- Repository total 17,123 B ≤ 1,048,576 B.
- `solve.js` is a dependency-free ES module in the repository root; `main.ts`
  is the Node 22 entrypoint at the root.
- No network, no environment reads beyond the input/output directories, no
  caching between cases; output is deterministic across runs.
- No copied code: `solve.js` and `main.ts` were written fresh for this entry
  (the baseline was read only to confirm the exact rule); each counted file
  was written in at least two separate Write/Edit messages.
