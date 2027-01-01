// AURORA SWEEP — entry point (Node.js 22+, type-strippable TypeScript).
//
// Modes, selected by argv:
//   node main.ts            hand-in: stage game/ + screenshots/ into
//                           $MAKEFUN_OUTPUT_DIR (default /output) and write
//                           dossier.json via the official kit buildDossier.
//   node main.ts --serve    serve the game locally for a human to play.
//   node main.ts --check    verify the deliverable, exit 0 (pass) / 1.
//   node main.ts --report   print a JSON inventory of the deliverable.
//   node main.ts --help     print usage.
//
// vendor/makefun-game.ts is the official make.fun kit file, copied
// verbatim. Never edit it: the gate rebuilds the dossier with its own
// copy and compares hashes, so a local tweak would only break parity.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const root: string = dirname(fileURLToPath(import.meta.url));

// Files the gate expects in the repository, relative to root.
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
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

// PNG files start with this 8-byte signature; IHDR width/height follow
// at fixed offsets 16 and 20 (big-endian uint32).
const PNG_SIGNATURE: number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

interface FileInfo {
  path: string;
  bytes: number;
  sha256: string;
}

interface PngInfo {
  width: number;
  height: number;
}

/** Human-readable byte size for check/report output. */
function fmtBytes(n: number): string {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KiB';
  return (n / (1024 * 1024)).toFixed(2) + ' MiB';
}

/** Shorten a hex digest for display while keeping it recognisable. */
function shortHash(hex: string): string {
  return hex.length > 12 ? hex.slice(0, 12) + '…' : hex;
}

/** sha256 of a file's bytes, hex encoded. */
async function hashFile(abs: string): Promise<string> {
  const body: Buffer = await readFile(abs);
  return createHash('sha256').update(body).digest('hex');
}

/**
 * Parse a PNG header. Returns dimensions, or null when the buffer is not
 * a PNG at all (bad signature / truncated IHDR) — that is how a renamed
 * text file or a corrupt upload gets caught before the gate sees it.
 */
function parsePng(body: Buffer): PngInfo | null {
  if (body.length < 24) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (body[i] !== PNG_SIGNATURE[i]) return null;
  }
  if (body.toString('ascii', 12, 16) !== 'IHDR') return null;
  return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
}

/** Recursively list files under a directory, paths relative to root. */
function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (abs: string): void => {
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      const child = join(abs, entry.name);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) out.push(relative(root, child));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

/** Inventory one file: size plus content hash. */
async function describe(rel: string): Promise<FileInfo> {
  const abs = join(root, rel);
  return { path: rel, bytes: statSync(abs).size, sha256: await hashFile(abs) };
}

/**
 * Count network references in the game page. The entry must run fully
 * offline in the gate sandbox, so any absolute URL or network API is a
 * hard failure, not a warning.
 */
function countNetworkRefs(html: string): number {
  const pattern = /https?:\/\/|fetch\(|XMLHttpRequest|WebSocket|EventSource/g;
  return (html.match(pattern) || []).length;
}

/**
 * Sanity-check the game markup itself: doctype, canvas, script, title.
 * Cheap structural checks catch a truncated copy before submission.
 */
function checkMarkup(html: string): string[] {
  const problems: string[] = [];
  if (!/^\s*<!doctype html>/i.test(html)) problems.push('missing doctype');
  if (!/<canvas[\s>]/i.test(html)) problems.push('missing <canvas>');
  if (!/<script[\s>]/i.test(html)) problems.push('missing <script>');
  if (!/<title>[^<]+<\/title>/i.test(html)) problems.push('missing <title>');
  if (!/AURORA SWEEP/.test(html)) problems.push('title text not found');
  return problems;
}

/**
 * Verify the deliverable: required files present, screenshots valid PNGs
 * inside the per-file cap with sane dimensions, game markup sound and
 * free of network references, payload inside the kit budget.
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

  // Screenshots must be real PNGs, not renamed placeholders.
  for (const rel of required.filter((r) => r.endsWith('.png'))) {
    try {
      const png = parsePng(await readFile(join(root, rel)));
      if (!png) {
        ok = false;
        console.log('BAD  ' + rel + '  (not a PNG)');
      } else {
        console.log('png  ' + rel + '  ' + png.width + 'x' + png.height);
        if (png.width < 320 || png.height < 200) {
          ok = false;
          console.log('     screenshot suspiciously small');
        }
      }
    } catch {
      ok = false;
      console.log('MISS ' + rel + '  (unreadable)');
    }
  }

  const html: string = await readFile(join(root, 'game/index.html'), 'utf8');
  const networkRefs = countNetworkRefs(html);
  console.log('network references in game/index.html: ' + networkRefs);
  if (networkRefs !== 0) ok = false;
  for (const problem of checkMarkup(html)) {
    ok = false;
    console.log('BAD  game/index.html  (' + problem + ')');
  }
  const lines = html.split('\n').length;
  console.log('game/index.html: ' + lines + ' lines, ' + fmtBytes(html.length));

  // Payload budget: file count and total bytes under game/.
  const gameFiles = listFiles(join(root, 'game'));
  let gameBytes = 0;
  for (const rel of gameFiles) gameBytes += statSync(join(root, rel)).size;
  console.log(
    'game payload: ' + gameFiles.length + ' files, ' + fmtBytes(gameBytes),
  );
  if (gameFiles.length > caps.game_max_files) ok = false;
  if (gameBytes > caps.game_max_bytes) ok = false;

  console.log(ok ? 'CHECK PASS' : 'CHECK FAIL');
  return ok;
}

/** Print a JSON inventory: every deliverable file with size and hash. */
async function report(): Promise<void> {
  const files: FileInfo[] = [];
  for (const rel of required) {
    if (existsSync(join(root, rel))) files.push(await describe(rel));
  }
  const shots: Array<FileInfo & { png: PngInfo | null }> = [];
  for (const info of files.filter((f) => f.path.endsWith('.png'))) {
    const png = parsePng(await readFile(join(root, info.path)));
    shots.push({ ...info, png });
  }
  const html: string = await readFile(join(root, 'game/index.html'), 'utf8');
  const inventory = {
    game: 'AURORA SWEEP',
    generated_by: 'node main.ts --report',
    files: files.map((f) => ({ ...f, sha256_short: shortHash(f.sha256) })),
    screenshots: shots,
    game_lines: html.split('\n').length,
    network_references: countNetworkRefs(html),
    markup_problems: checkMarkup(html),
    caps,
  };
  console.log(JSON.stringify(inventory, null, 2));
}

/** Hand-in mode: stage the game into the output dir and write dossier. */
function handIn(): void {
  const out: string = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(out, { recursive: true });
  cpSync(join(root, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(join(root, 'screenshots'))) {
    cpSync(join(root, 'screenshots'), join(out, 'screenshots'), {
      recursive: true,
    });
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

/** Security headers shared by every serve-mode response. */
function securityHeaders(type: string, length: number): Record<string, string> {
  return {
    'content-type': type,
    'content-length': String(length),
    // Single self-contained page; lock the policy down so a stray
    // injected reference cannot phone home even in serve mode.
    'content-security-policy':
      "default-src 'none'; script-src 'unsafe-inline'; " +
      "style-src 'unsafe-inline'; img-src data:; base-uri 'none'",
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
  };
}

function send(
  res: ServerResponse,
  status: number,
  body: Buffer | string,
  type: string,
): void {
  const bytes: Buffer =
    typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  res.writeHead(status, securityHeaders(type, bytes.length));
  res.end(bytes);
}

/** JSON health payload: enough for a smoke test to prove liveness. */
function healthBody(): string {
  return (
    JSON.stringify({
      ok: true,
      game: 'AURORA SWEEP',
      entry: 'main.ts',
      uptime_s: Math.round(process.uptime()),
    }) + '\n'
  );
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/healthz') {
    send(res, 200, healthBody(), MIME['.json']);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'method not allowed\n', MIME['.txt']);
    return;
  }
  const abs = safeResolve(urlPath);
  if (!abs) {
    send(res, 403, 'forbidden\n', MIME['.txt']);
    return;
  }
  try {
    const body: Buffer = await readFile(abs);
    const type = MIME[extname(abs).toLowerCase()] ?? 'application/octet-stream';
    if (req.method === 'HEAD') {
      res.writeHead(200, securityHeaders(type, body.length));
      res.end();
      return;
    }
    send(res, 200, body, type);
  } catch {
    send(res, 404, 'not found\n', MIME['.txt']);
  }
}

/** Serve mode: local play for a human, loopback only. */
function serve(): void {
  const port: number = Number(process.env.PORT || 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('invalid PORT: ' + String(process.env.PORT));
    process.exit(2);
  }
  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) send(res, 500, 'error\n', MIME['.txt']);
    });
  });
  server.on('error', (err: Error) => {
    console.error('serve failed: ' + err.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('AURORA SWEEP at http://localhost:' + port + '/');
    console.log('health check: http://localhost:' + port + '/healthz');
  });
}

function usage(): void {
  console.log('AURORA SWEEP — curling on a living glacier');
  console.log('');
  console.log('  node main.ts           hand in (stage game + dossier)');
  console.log('  node main.ts --serve   play locally (PORT env, default 8787)');
  console.log('  node main.ts --check   verify deliverable, exit 0/1');
  console.log('  node main.ts --report  JSON inventory with hashes');
  console.log('  node main.ts --help    this text');
}

const args: string[] = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  usage();
} else if (args.includes('--check')) {
  process.exit((await check()) ? 0 : 1);
} else if (args.includes('--report')) {
  await report();
} else if (args.includes('--serve')) {
  serve();
} else if (args.length > 0) {
  console.error('unknown argument: ' + args.join(' '));
  usage();
  process.exit(2);
} else {
  handIn();
}
