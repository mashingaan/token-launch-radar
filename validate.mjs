// A local mirror of the sealed scorer's seven rows, so an invalid output is caught before it is submitted.
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const out = 'out';
const snapshot = JSON.parse(readFileSync('../radar/token-radar-01-kit/input/snapshot.json', 'utf8'));
const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8'));
const rows = Array.isArray(board) ? board : board.rows;
const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };

// 1. dashboard_files
const dash = join(out, 'dashboard');
const dashFiles = readdirSync(dash);
ok(dashFiles.includes('index.html'), 'dashboard has no index.html');
ok(dashFiles.some((f) => f.endsWith('.css')), 'dashboard has no .css');
ok(dashFiles.some((f) => f.endsWith('.js')), 'dashboard has no .js');
let dashBytes = 0;
for (const f of dashFiles) {
  ok(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(f), `bad dashboard file name ${f}`);
  ok(!f.startsWith('.'), `dashboard file starts with a dot: ${f}`);
  dashBytes += statSync(join(dash, f)).size;
}
ok(dashBytes <= 4 * 1024 * 1024, `dashboard is ${dashBytes} bytes, over 4 MiB`);
for (const f of dashFiles) {
  const text = readFileSync(join(dash, f), 'utf8');
  // The rule: no http(s) in an HTML attribute value, a CSS file, or a JS import specifier. Comments may carry one.
  if (f.endsWith('.css')) ok(!/https?:\/\//.test(text), `${f} (css) names a network address`);
  if (f.endsWith('.js')) ok(!/(import|export\s+from|require\s*\(|import\s*\()\s*['"`][^'"`]*https?:\/\//.test(text), `${f} imports a network address`);
  if (f.endsWith('.html')) ok(!/(src|href|action|srcset|poster)\s*=\s*['"][^'"]*https?:\/\//i.test(text), `${f} has an attribute with a network address`);
}

// 2. board_file
ok(Array.isArray(rows), 'rows is not an array');
ok(rows.length >= 100 && rows.length <= 4000, `rows ${rows.length} outside 100..4000`);
const slugs = new Set(snapshot.protocols.map((p) => p.slug));
const seen = new Set();
for (const r of rows) {
  ok(slugs.has(r.slug), `invented slug ${r.slug}`);
  ok(typeof r.slug === 'string' && r.slug.length >= 1 && r.slug.length <= 128 && !/\s/.test(r.slug), `bad slug ${r.slug}`);
  ok(typeof r.name === 'string' && r.name.length > 0, `bad name on ${r.slug}`);
  ok(Number.isInteger(r.rank) && r.rank > 0, `bad rank on ${r.slug}`);
  ok(Number.isInteger(r.implied_value_usd) && r.implied_value_usd > 0 && r.implied_value_usd <= 1e14, `bad implied on ${r.slug}`);
  ok(!seen.has(r.slug), `duplicate slug ${r.slug}`);
  seen.add(r.slug);
}
ok(statSync(join(out, 'board.json')).size <= 8 * 1024 * 1024, 'board.json over 8 MiB');

// 3. sorted_by_value
const ranks = rows.map((r) => r.rank).sort((a, b) => a - b);
ok(ranks.every((v, i) => v === i + 1), 'ranks are not 1..N once each');
let monotone = true;
for (let i = 1; i < rows.length; i++) if (rows[i].implied_value_usd > rows[i - 1].implied_value_usd) monotone = false;
ok(monotone, 'implied value rises as rank ascends');
ok(!(rows.length >= 2 && rows[0].implied_value_usd === rows[rows.length - 1].implied_value_usd), 'every implied value is the same');

// 4. coverage
const missing = snapshot.watchlist.filter((s) => !seen.has(s));
ok(missing.length === 0, `watchlist not covered: ${missing.slice(0, 5).join(', ')}`);

// 5. farm_steps
for (const r of rows) {
  const steps = r.farm_steps;
  ok(Array.isArray(steps) && steps.length >= 3 && steps.length <= 12, `${r.slug} has ${steps?.length} steps`);
  for (const s of steps ?? []) {
    const trimmed = typeof s === 'string' ? s.trim() : '';
    ok(trimmed.length >= 20 && trimmed.length <= 600, `${r.slug} step length ${trimmed.length}`);
  }
}

// 6. screenshots
const shots = readdirSync(join(out, 'screenshots')).filter((f) => !f.startsWith('.'));
ok(shots.length >= 3 && shots.length <= 4, `${shots.length} screenshots, needs 3 or 4`);
for (const f of shots) {
  const bytes = readFileSync(join(out, 'screenshots', f));
  const isPng = bytes[0] === 0x89 && bytes.toString('ascii', 1, 4) === 'PNG';
  ok(isPng, `${f} is not a PNG`);
  if (isPng) {
    const w = bytes.readUInt32BE(16);
    const h = bytes.readUInt32BE(20);
    ok(Math.max(w, h) <= 1440, `${f} long side ${Math.max(w, h)} > 1440`);
    ok(Math.min(w, h) >= 800, `${f} short side ${Math.min(w, h)} < 800`);
  }
  ok(bytes.length <= 512 * 1024, `${f} is ${bytes.length} bytes, over 512 KiB`);
}

// 7. dossier_matches
const dossier = readFileSync(join(out, 'dossier.json'));
ok(dossier.length <= 1.5 * 1024 * 1024, `dossier is ${dossier.length} bytes, over 1.5 MiB`);
const text = JSON.parse(dossier.toString('utf8')).text ?? '';
ok(Buffer.byteLength(text, 'utf8') <= 65_536, 'dossier text over 65,536 bytes');
ok(text.includes('## Source'), 'dossier has no ## Source');

console.log(`rows ${rows.length} | watchlist ${snapshot.watchlist.length} | dashboard ${dashBytes} B | dossier ${dossier.length} B | text ${Buffer.byteLength(text, 'utf8')} B`);
console.log('top 3:', rows.slice(0, 3).map((r) => `${r.rank}. ${r.name} $${r.implied_value_usd}`).join(' | '));
console.log(fails.length === 0 ? 'GATE: PASS (all seven rows)' : `GATE: FAIL\n - ${fails.slice(0, 12).join('\n - ')}`);
process.exit(fails.length === 0 ? 0 : 1);
