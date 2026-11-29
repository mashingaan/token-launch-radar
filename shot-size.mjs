// Read PNG dimensions from the IHDR chunk, to check a screenshot against the gate's pixel caps.
import { readFileSync } from 'node:fs';

for (const file of process.argv.slice(2)) {
  const buf = readFileSync(file);
  const isPng = buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG';
  if (!isPng) { console.log(file, 'not a PNG'); continue; }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const ok = long <= 1440 && short >= 800 && buf.length <= 512 * 1024;
  console.log(`${file.split(/[\\/]/).pop().padEnd(16)} ${width}x${height}  long=${long} short=${short} bytes=${buf.length}  ${ok ? 'PASS' : 'FAIL'}`);
}
