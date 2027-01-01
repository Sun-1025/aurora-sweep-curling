// AURORA SWEEP — entry point (Node.js 22+, type-strippable TypeScript).
//
// Three jobs, selected by argv:
//   node main.ts            hand-in mode: copy game/ + screenshots/ into
//                           $MAKEFUN_OUTPUT_DIR (default /output) and write
//                           dossier.json via the official kit's buildDossier.
//   node main.ts --serve    serve the game locally for a human to play.
//   node main.ts --check    verify the deliverable and exit 0/1.
//
// vendor/makefun-game.ts is the official make.fun kit file, copied verbatim
// (git blob 6dc5bc9984fed1b85adb420f331de0f8747aa7fe). Never edit it: the
// gate rebuilds the dossier with its own copy and compares hashes.
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const root: string = dirname(fileURLToPath(import.meta.url));

// Files the gate expects to find in the repository, relative to root.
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

// Caps mirror the competition kit: dossier text, screenshot count/size,
// and the overall game payload budget.
const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

/** Human-readable byte size for check output. */
function fmtBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KiB';
  return (n / (1024 * 1024)).toFixed(2) + ' MiB';
}

/**
 * Verify the deliverable: every required file present, screenshots inside
 * the per-file cap, and the game itself free of network references (the
 * entry must run offline in the gate's sandbox).
 */
async function check(): Promise<boolean> {
  let ok = true;
  for (const rel of required) {
    try {
      await access(join(root, rel));
      const size = statSync(join(root, rel)).size;
      console.log('ok   ' + rel + '  (' + fmtBytes(size) + ')');
      if (rel.startsWith('screenshots/') && size > caps.screenshots.max_bytes) {
        ok = false;
        console.log('     OVER screenshot cap ' + fmtBytes(caps.screenshots.max_bytes));
      }
    } catch {
      ok = false;
      console.log('MISS ' + rel);
    }
  }
  const html: string = await readFile(join(root, 'game/index.html'), 'utf8');
  const networkRefs: number =
    (html.match(/https?:\/\/|fetch\(|XMLHttpRequest|WebSocket|EventSource/g) || []).length;
  console.log('network references in game/index.html: ' + networkRefs);
  if (networkRefs !== 0) ok = false;
  const lines = html.split('\n').length;
  console.log('game/index.html: ' + lines + ' lines, ' + fmtBytes(html.length));
  console.log(ok ? 'CHECK PASS' : 'CHECK FAIL');
  return ok;
}

/** Hand-in mode: stage the game into the output dir and write the dossier. */
function handIn(): void {
  const out: string = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(out, { recursive: true });
  cpSync(join(root, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(join(root, 'screenshots'))) {
    cpSync(join(root, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  }
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('AURORA SWEEP dossier written to ' + join(out, 'dossier.json'));
}

/**
 * Resolve a request path inside root, refusing anything that escapes it
 * (../ traversal, absolute paths, NUL bytes). Returns null when refused.
 */
function safeResolve(urlPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const rel = decoded === '/' ? 'game/index.html' : decoded.replace(/^\/+/, '');
  const abs = normalize(join(root, rel));
  if (abs !== root && !abs.startsWith(root + sep)) return null;
  return abs;
}

function send(
  res: ServerResponse,
  status: number,
  body: Buffer | string,
  type: string,
): void {
  res.writeHead(status, {
    'content-type': type,
    'content-length': Buffer.byteLength(body as string),
    // The game is a single self-contained page; lock the policy down so a
    // stray injected reference cannot phone home even in serve mode.
    'content-security-policy':
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/healthz') {
    send(res, 200, 'ok\n', 'text/plain; charset=utf-8');
    return;
  }
  const abs = safeResolve(urlPath);
  if (!abs) {
    send(res, 403, 'forbidden\n', 'text/plain; charset=utf-8');
    return;
  }
  try {
    const body: Buffer = await readFile(abs);
    send(res, 200, body, MIME[extname(abs)] ?? 'application/octet-stream');
  } catch {
    send(res, 404, 'not found\n', 'text/plain; charset=utf-8');
  }
}

/** Serve mode: local play for a human, loopback only. */
function serve(): void {
  const port: number = Number(process.env.PORT || 8787);
  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 500, 'error\n', 'text/plain; charset=utf-8');
    });
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('AURORA SWEEP at http://localhost:' + port + '/');
    console.log('health check: http://localhost:' + port + '/healthz');
  });
}

if (process.argv.includes('--check')) {
  process.exit((await check()) ? 0 : 1);
} else if (process.argv.includes('--serve')) {
  serve();
} else {
  handIn();
}
