// Confirm the new watchlist affordances actually render.
import { execFileSync } from 'node:child_process';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const url = process.argv[2] ?? 'http://127.0.0.1:8094/dashboard/index.html';
const dom = execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--virtual-time-budget=7000', '--dump-dom', url], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});

const count = (needle) => dom.split(needle).length - 1;
console.log('rows               :', count('<tr tabindex'));
console.log('watchlist badges   :', count('pill watch'));
console.log('"watchlist covered":', dom.includes('watchlist covered'));
console.log('"Watchlist only"   :', dom.includes('Watchlist only'));
console.log('glance items       :', count('glance-rank'));
console.log('evidence rows      :', count('class="num muted"'));
