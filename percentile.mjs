// Where my rate sits in the field, and what rate the money places need.
import { readFileSync } from 'node:fs';

const board = JSON.parse(readFileSync('../lb.json', 'utf8'));
const rows = board.entries ?? [];
const rated = rows
  .filter((r) => r.display?.judge && /^\d+$/.test(String(r.display.judge)))
  .map((r) => ({ handle: r.handle, rate: Number(r.display.judge), rank: r.rank }))
  .sort((a, b) => b.rate - a.rate);

console.log('rated entries:', rated.length);
const at = (n) => rated[n - 1];
for (const n of [1, 10, 50, 100, 500, 1000, 5000, 10000, 20000]) {
  const r = at(n);
  if (r) console.log(`  place ${String(n).padStart(5)}: ${String(r.rate).padStart(7)}  ${r.handle}`);
}
const mine = rated.find((r) => r.handle === 'mashingaan');
if (mine) {
  console.log(`\nmine: rate ${mine.rate}, place ${rated.indexOf(mine) + 1} of ${rated.length}`);
} else {
  console.log('\nmine: not in this snapshot of the board (it predates the latest grade)');
}
// What fraction of rated entries sit at or above my rate.
if (mine) {
  const above = rated.filter((r) => r.rate > mine.rate).length;
  console.log(`entries above me: ${above} (${((above / rated.length) * 100).toFixed(1)}%)`);
}
