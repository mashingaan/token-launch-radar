// Token Radar's entry point (Node 22, standard library only).
//
// It reads the sealed snapshot, scores every pre-token protocol with the model in lib/model.ts, writes the
// ranked board to board.json, writes the dashboard's dataset beside the page, copies this repository's
// dashboard/ and screenshots/ into the output directory, and last writes dossier.json — the summary the
// judge reads — with the vendored make.fun library.
//
// The dossier is written last on purpose: the scorer rebuilds it from the output directory and compares
// bytes, so it has to be built after every other file is in place.
//
// Outside the grader's container MAKEFUN_OUTPUT_DIR stands in for /output:
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's caps: the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288, long_side_max: 1440, short_side_min: 800 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The pixel size of a PNG, from its IHDR chunk, or null when the bytes are not a PNG. */
function pngSize(bytes: Buffer): { width: number; height: number } | null {
  const isPng = bytes.length > 24 && bytes[0] === 0x89 && bytes.toString('ascii', 1, 4) === 'PNG';
  return isPng ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : null;
}

/** The value of `--name <value>` or `--name=<value>` in the arguments, else the fallback. */
function argument(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const inline = process.argv.find((a) => a.startsWith(`--${name}=`));
  return inline === undefined ? fallback : inline.slice(name.length + 3);
}

const inputArg = argument('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  process.stderr.write(`token radar: no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const outputDir = argument('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);

// The model's own refusal, before anything is written: a board the gate would reject is never produced.
const problem = boardIssue(board, snapshot);
if (problem !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${problem}\n`);
  process.exit(1);
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

/** Copy the regular files of one directory into `to`, skipping dot-files; returns the names copied. */
function copyDirectory(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyDirectory(join(here, 'dashboard'), join(outputDir, 'dashboard'));
const shots = copyDirectory(join(here, 'screenshots'), join(outputDir, 'screenshots'));

// The three screenshots the rules ask for, and the ceiling of four they allow.
if (shots.length < 3 || shots.length > SCREENSHOT_CAPS.max) {
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length}: hand in 3 or 4 — the board, a detail view, a filtered view, and at most one more\n`,
  );
  process.exit(1);
}
for (const name of shots) {
  if (!SAFE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The gate refuses a screenshot whose long side is over 1440 or whose short side is under 800, so a
// screenshot taken at the wrong window size silently makes the whole entry invalid. Check it here, where
// it costs nothing, rather than after a grade.
for (const name of shots) {
  const bytes = readFileSync(join(here, 'screenshots', name));
  const size = pngSize(bytes);
  if (size === null) {
    process.stderr.write(`token radar: screenshots/${name} is not a PNG: hand in a whole PNG or JPEG\n`);
    process.exit(1);
  }
  const longSide = Math.max(size.width, size.height);
  const shortSide = Math.min(size.width, size.height);
  if (longSide > SCREENSHOT_CAPS.long_side_max || shortSide < SCREENSHOT_CAPS.short_side_min) {
    process.stderr.write(
      `token radar: screenshots/${name} is ${size.width}x${size.height}: the gate wants a long side of at most ` +
        `${SCREENSHOT_CAPS.long_side_max} and a short side of at least ${SCREENSHOT_CAPS.short_side_min}, so capture at 1440x1400\n`,
    );
    process.exit(1);
  }
}

writeFileSync(
  join(outputDir, 'dossier.json'),
  buildDossier(outputDir, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }),
);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote board.json, data.js, dashboard/ (3 files), screenshots/ (${shots.length} images) and dossier.json into ${outputDir}\n`,
);
