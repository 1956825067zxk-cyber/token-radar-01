/**
 * Token launch radar CLI entrypoint (make.fun bounty token-radar-01).
 * Reads a sealed DefiLlama snapshot, builds and validates the launch radar board,
 * copies dashboard and screenshot assets, writes dossier.json, and logs a summary.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

const TEXT_MAX_BYTES = 65536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const argv = process.argv.slice(2);
  const flag = `--${name}`;
  const prefix = `${flag}=`;
  for (let i = 0; i < argv.length; i++) {
    const entry = argv[i];
    if (entry === flag && i + 1 < argv.length) {
      return argv[i + 1];
    }
    if (entry.startsWith(prefix)) {
      return entry.slice(prefix.length);
    }
  }
  return fallback;
}

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) {
    return [];
  }
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) {
      continue;
    }
    const src = join(from, name);
    if (!statSync(src).isFile()) {
      continue;
    }
    copyFileSync(src, join(to, name));
    copied.push(name);
  }
  return copied;
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(
    `token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`
  );
  process.exit(2);
}

const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
const boardPath = join(out, 'board.json');
const dataPath = join(out, 'data.js');
writeFileSync(boardPath, JSON.stringify({ rows: board }) + '\n');
writeFileSync(dataPath, dataScript(radar));

const dashboardDir = join(out, 'dashboard');
const screenshotsDir = join(out, 'screenshots');
copyFiles(join(here, 'dashboard'), dashboardDir);
const shots = copyFiles(join(here, 'screenshots'), screenshotsDir);

if (shots.length < 3) {
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length} image(s): hand in 3, the board, a detail view and a filtered view\n`
  );
  process.exit(1);
}

for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(
      `token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`
    );
    process.exit(1);
  }
}

const dossierPath = join(out, 'dossier.json');
writeFileSync(
  dossierPath,
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_CAPS,
    dashboard: { max_files: 400, max_bytes: 4194304 }
  })
);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n`
);
process.stdout.write(
  `token radar: wrote ${boardPath}, ${dataPath}, ${dashboardDir} (3 files), ${screenshotsDir} (${shots.length} images) and ${dossierPath}\n`
);
