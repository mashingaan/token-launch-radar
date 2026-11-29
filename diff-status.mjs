// Diff two submissions' statuses to find what changed between one that was rated and one that failed the gate.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const key = JSON.parse(readFileSync(resolve(homedir(), '.makefun', 'credentials'), 'utf8')).keys['https://make.fun'].key;
const get = async (p) => (await fetch(`https://make.fun${p}`, { headers: { 'x-api-key': key } })).json();

const r2 = await get('/api/submissions/01a22928-6922-73ed-aac4-e410e58b87a9/status');
const r3 = await get('/api/submissions/01a22931-5892-76e5-8147-25b3c714d227/status');

const flat = (o, prefix = '') => {
  const out = {};
  for (const [k, v] of Object.entries(o ?? {})) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, flat(v, p));
    else out[p] = Array.isArray(v) ? `[${v.length}]` : v;
  }
  return out;
};
const a = flat(r2);
const b = flat(r3);
const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
for (const k of [...keys].sort()) {
  if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) {
    console.log(`${k}\n   r2=${JSON.stringify(a[k])}\n   r3=${JSON.stringify(b[k])}`);
  }
}

// Anything the status says about the sealed gate.
for (const [name, s] of [['r2', r2], ['r3', r3]]) {
  const text = JSON.stringify(s);
  const hits = [...text.matchAll(/"(gate[^"]*|valid[^"]*|scorer[^"]*)"\s*:\s*("?[^",}]*"?)/gi)].map((m) => `${m[1]}=${m[2]}`);
  console.log(`\n${name} gate-ish fields:`, hits.join(', ') || '(none)');
}
