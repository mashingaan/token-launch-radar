// Checks the rendered dashboard: the DOM a headless browser produces, and the figures it shows.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = process.argv[2] ?? 'http://127.0.0.1:8098/dashboard/index.html';

const dom = execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--virtual-time-budget=7000', '--dump-dom', url], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
writeFileSync('dom-check.html', dom);

const has = (needle) => dom.includes(needle);
const count = (needle) => dom.split(needle).length - 1;
const grab = (re) => (re.exec(dom) ?? [])[1] ?? '(none)';

console.log('dom bytes        :', dom.length);
console.log('h1               :', grab(/<h1[^>]*>([\s\S]*?)<\/h1>/).replace(/<[^>]+>/g, '').trim());
console.log('table rows       :', count('<tr tabindex'));
console.log('stat blocks      :', count('class="stat"'));
console.log('tabs             :', count('role="tab"'));
console.log('formula shown    :', has('multiple(category)'));
console.log('evidence table   :', has('The multiple is measured, not assumed'), '| rows:', count('class="num muted"'));
console.log('glance strip     :', has('The ten strongest'), '| items:', count('class="glance-rank"'));
console.log('chain filter     :', has('id="chain"'));
console.log('model panel      :', has('How implied value is computed'));
console.log('top protocol     :', grab(/<b>([^<]+)<\/b><span>[^<]*<\/span>/));
console.log('dialog open      :', /<dialog[^>]*\bopen\b/.test(dom));
console.log('detail title     :', grab(/<h2 id="detail-title"[^>]*>([^<]*)</));
console.log('farm plan steps  :', count('class="cost"'));
console.log('recompute agrees :', has('the same number board.json carries'));
