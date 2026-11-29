// How many entries on the board are valid, and when were the invalid ones received? A wave of invalid
// entries after the scorer changed would mean the new scorer refuses more than the old one.
import { readFileSync } from 'node:fs';

const board = JSON.parse(readFileSync('../lb.json', 'utf8'));
const rows = board.entries ?? [];

const byHour = new Map();
let valid = 0;
let invalid = 0;
for (const r of rows) {
  const v = r.display?.valid;
  if (v === '1') valid++;
  else if (v === '0') invalid++;
  if (v !== '0' && v !== '1') continue;
  const hour = (r.received_at ?? '').slice(0, 13);
  if (!byHour.has(hour)) byHour.set(hour, { v1: 0, v0: 0 });
  byHour.get(hour)[v === '1' ? 'v1' : 'v0']++;
}

console.log(`valid=${valid} invalid=${invalid} of ${rows.length}`);
console.log('\nhour (UTC)      valid  invalid');
for (const hour of [...byHour.keys()].sort()) {
  const { v1, v0 } = byHour.get(hour);
  if (v0 === 0) continue;
  console.log(`${hour}   ${String(v1).padStart(5)}  ${String(v0).padStart(7)}`);
}

// The most recent 200 entries and their validity, to see the current rate.
const recent = rows
  .filter((r) => r.received_at)
  .sort((a, b) => (a.received_at < b.received_at ? 1 : -1))
  .slice(0, 200);
const rv = recent.filter((r) => r.display?.valid === '1').length;
console.log(`\nlast 200 entries by receipt: ${rv} valid, ${200 - rv} invalid`);
