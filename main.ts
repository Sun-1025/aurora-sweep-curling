// AURORA SWEEP — entry point (Node.js 22+, type-strippable TypeScript).
// Serves the static game in ./game and can self-check the deliverable.
// Usage:
//   node main.ts            -> serve http://localhost:8787
//   node main.ts --check    -> verify required files, exit 0/1
// vendor/makefun-game.ts is the official make.fun kit file, copied verbatim
// (git blob 6dc5bc9984fed1b85adb420f331de0f8747aa7fe).
// Default run hands the game in: copies game/ and screenshots/ to the output
// directory and writes dossier.json via buildDossier, as the gate rebuilds it.
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { readFile, access } from 'node:fs/promises';
import { buildDossier } from './vendor/makefun-game.ts';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root: string = dirname(fileURLToPath(import.meta.url));
const required: string[] = [
  'game/index.html',
  'LICENSE',
  'vendor/makefun-game.ts',
  'README.md',
  'screenshots/01-aim.png',
  'screenshots/02-sweep.png',
  'screenshots/03-house.png',
  'screenshots/04-final.png',
];

async function check(): Promise<boolean> {
  let ok = true;
  for (const rel of required) {
    try {
      await access(join(root, rel));
      console.log('ok   ' + rel);
    } catch {
      ok = false;
      console.log('MISS ' + rel);
    }
  }
  const html: string = await readFile(join(root, 'game/index.html'), 'utf8');
  const networkRefs: number = (html.match(/https?:\/\/|fetch\(|XMLHttpRequest/g) || []).length;
  console.log('network references in game/index.html: ' + networkRefs);
  if (networkRefs !== 0) ok = false;
  console.log(ok ? 'CHECK PASS' : 'CHECK FAIL');
  return ok;
}

if (process.argv.includes('--check')) {
  process.exit((await check()) ? 0 : 1);
}

if (!process.argv.includes('--serve')) {
  const out: string = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(out, { recursive: true });
  cpSync(join(root, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(join(root, 'screenshots'))) {
    cpSync(join(root, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  }
  const caps = {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  };
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('AURORA SWEEP dossier written to ' + join(out, 'dossier.json'));
  process.exit(0);
}

const port: number = Number(process.env.PORT || 8787);
createServer(async (req, res) => {
  const path: string = (req.url || '/').split('?')[0];
  const rel: string = path === '/' ? 'game/index.html' : path.replace(/^\//, '');
  try {
    const body: Buffer = await readFile(join(root, rel));
    const type: string = rel.endsWith('.html')
      ? 'text/html; charset=utf-8'
      : rel.endsWith('.png')
        ? 'image/png'
        : 'text/plain; charset=utf-8';
    res.writeHead(200, { 'content-type': type });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  }
}).listen(port, () => {
  console.log('AURORA SWEEP at http://localhost:' + port + '/');
});
