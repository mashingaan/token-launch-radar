// Report where each of my token-radar submissions stands, and whether the board carries my row.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const key = JSON.parse(readFileSync(resolve(homedir(), '.makefun', 'credentials'), 'utf8')).keys['https://make.fun'].key;
const get = async (path) => (await fetch(`https://make.fun${path}`, { headers: { 'x-api-key': key } })).json();

const ids = {
  r2: '01a22928-6922-73ed-aac4-e410e58b87a9',
  r3: '01a22931-5892-76e5-8147-25b3c714d227',
  r4: '01a2293b-c5e1-77b5-a705-a417584ddba4',
};

for (const [name, id] of Object.entries(ids)) {
  const s = await get(`/api/submissions/${id}/status`);
  const checks = (s.checks ?? []).map((c) => c.status);
  console.log(`${name} stage=${s.stage} judge=${s.judge_state} round=${s.round} pass=${checks.filter((x) => x === 'pass').length} fail=${checks.filter((x) => x === 'fail').length}`);
}

const res = await fetch('https://make.fun/api/competitions/token-radar-01/leaderboard', { headers: { 'x-api-key': key } });
const text = await res.text();
console.log(`\nboard bytes=${text.length} carries mashingaan=${text.includes('mashingaan')}`);
if (text.includes('mashingaan')) {
  const board = JSON.parse(text);
  const mine = (board.entries ?? []).filter((r) => r.handle === 'mashingaan');
  for (const r of mine) console.log('  rank', r.rank, 'of', board.entries.length, JSON.stringify(r.display));
}
