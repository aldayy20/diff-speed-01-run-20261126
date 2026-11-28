# fast-diff — Diff two texts faster

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/aldayy20/diff-speed-01-run-20261126/rank.svg)](https://make.fun/u/aldayy20)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/aldayy20/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0, built for the
[Diff two texts faster bounty](https://make.fun/bounty/diff-speed-01-run-20261126)
on [make.fun](https://make.fun) (referral: `axs8j3b9`).

`run(input)` returns exactly the patch makefun-diff 1.0.0 returns for
`{ old, new }` — same line splitting, same Myers edit script with the same
tie-break (a deletion wins when both moves reach the same point), same patch
format — but about 3× faster on the practice set.

## How it is faster

- Every distinct line becomes one integer id in a table shared by both texts,
  so a line comparison is a single integer compare instead of a string
  compare.
- Myers runs on those ids with only the furthest point per diagonal kept in
  one flat `Int32Array` (one entry per diagonal per depth, no object per
  step), then the stored layers are walked back to rebuild the exact same
  edit script the reference picks.
- Nothing is cached between cases: each `run()` builds its own tables, so two
  executions answer byte for byte alike.

## Files

- `solve.js` — the drop-in: `run(input)` returns the patch as one JSON string.
- `main.ts` — the harness driver: reads `/input/cases.json`, answers each case
  with `run`, writes `/output/answers.json`.
- `bench.mjs` — dev timing harness (median per case, optional match check).
- `TEST_REPORT.md` — correctness and benchmark results.

## Verify

```sh
# practice set: answers must match the kit's expected.json byte for byte
node bench.mjs ./solve.js <kit>/practice/input/cases.json <kit>/practice/reference/expected.json 5

# full driver run (writes answers.json)
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=/tmp/diff-out node main.ts
```

## License

MIT — see `LICENSE`.
