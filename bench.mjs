// bench.mjs — timing + correctness harness for a solve.js drop-in.
// Usage: node bench.mjs <solve-module> <cases.json> [expected.json] [runs]
// Reports per-case wall ms (median of `runs` runs, default 5) for the given
// module, and, when an expected file is given, whether every answer matches
// the reference outputs byte for byte. This script is a dev tool only; the
// entry itself is solve.js + main.ts.

import { readFileSync } from 'node:fs';

const [solvePath, casesPath, expectedPath, runsArg] = process.argv.slice(2);
if (!solvePath || !casesPath) {
  console.error('usage: node bench.mjs <solve-module> <cases.json> [expected.json] [runs]');
  process.exit(2);
}
const runs = Math.max(1, Number(runsArg ?? 5) | 0);

const { run } = await import(solvePath);
const cases = JSON.parse(readFileSync(casesPath, 'utf8'));
const expected = expectedPath
  ? JSON.parse(readFileSync(expectedPath, 'utf8'))
  : null;

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

let grandTotal = 0;
let allMatch = true;
for (const c of cases) {
  const times = [];
  let answer;
  for (let r = 0; r < runs; r++) {
    const t0 = performance.now();
    answer = run(c.input);
    times.push(performance.now() - t0);
  }
  const med = median(times);
  grandTotal += med;
  let verdict = '';
  if (expected) {
    const want = expected.cases.find((e) => e.id === c.id);
    const ok = want !== undefined && answer === want.output;
    if (!ok) allMatch = false;
    verdict = ok ? 'MATCH' : 'MISMATCH';
  }
  console.log(`${c.id}: median ${med.toFixed(1)} ms over ${runs} runs ${verdict}`);
}
console.log(`TOTAL (sum of medians): ${grandTotal.toFixed(1)} ms`);
if (expected) console.log(allMatch ? 'ALL CASES MATCH' : 'SOME CASES MISMATCH');
