// Headless verification: load game/index.html's script in a stubbed DOM,
// play a full Quick Match with scripted deliveries, and assert the match
// completes with sane score/statistics. Run: node tests/headless-match.mjs
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'game/index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*)<\/script>/)[1];

// --- minimal DOM/canvas stubs: every draw call is a no-op ---
const gradient = { addColorStop() {} };
const ctxStub = new Proxy(
  {
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
  },
  {
    get: (t, k) => (k in t ? t[k] : () => {}),
    set: () => true,
  },
);
const canvasStub = {
  getContext: () => ctxStub,
  addEventListener() {},
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1440, height: 900 }),
  style: {},
};
let rafCallback = null;
const timers = [];
const sandbox = {
  console,
  performance,
  // Fake timers: end banners schedule the next end; run them synchronously
  // from the frame loop instead of waiting real seconds.
  setTimeout: (fn) => {
    timers.push(fn);
    return timers.length;
  },
  URLSearchParams,
  location: { search: '' },
  innerWidth: 1440,
  innerHeight: 900,
  document: { getElementById: () => canvasStub },
  window: {
    addEventListener() {},
    AudioContext: undefined,
  },
  requestAnimationFrame: (cb) => {
    rafCallback = cb;
  },
};
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(script, sandbox);

const A = sandbox.window.__aurora;
if (!A) throw new Error('__aurora not exposed');

A.startMatch(A.MODES[0]); // QUICK MATCH: 4 ends, 6 stones
let frames = 0;
let ts = performance.now();
while (A.state !== 'over' && frames < 60 * 60 * 20) {
  ts += 1000 / 60;
  if (rafCallback) {
    const cb = rafCallback;
    rafCallback = null;
    cb(ts);
  }
  while (timers.length) timers.shift()();
  // Player stone: scripted draw toward the button with slight variation.
  if (A.state === 'aim' && A.turnTeam === 0) {
    A.deliver(0, -0.03 + (frames % 5) * 0.012, 58 + (frames % 7), 0.6);
  }
  frames++;
}
if (A.state !== 'over') throw new Error('match did not finish, state=' + A.state);
const [s0, s1] = A.score;
console.log(`match finished in ${frames} frames, score ${s0}-${s1}`);
console.log(A.statLine(0));
console.log(A.statLine(1));
if (A.stats[0].thrown === 0 || A.stats[1].thrown === 0)
  throw new Error('statistics not recorded');
// pause toggling must not corrupt state
A.startMatch(A.MODES[0]);
A.togglePause();
if (!A.paused) throw new Error('pause did not engage');
A.togglePause();
if (A.paused) throw new Error('pause did not release');
console.log('HEADLESS MATCH PASS');
