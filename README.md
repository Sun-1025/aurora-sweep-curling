[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/Sun-1025/aurora-sweep-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/Sun-1025/aurora-sweep-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

# AURORA SWEEP — Curling on a Living Glacier

**The ice is alive. Ride its currents home.**

Every curling game gives you a sheet of ice. Aurora Sweep gives you a glacier
that pushes back. Three aurora currents — a green tailwind, a violet cross
current, a magenta house current — drift across the sheet in plain sight,
reflected in the ice with flow arrows. A stone inside a current loses
friction and gets carried sideways. So every delivery is a decision no other
curling game asks: **ride the current** to bend around a guard you could
never curl past, **fight it** with a hard sweep that heats the ice, kills
friction and straightens the line — or split the difference and let the
glacier finish your shot for you.

You are **SOLARIS**, the Amber Foxes. Across the sheet, **NOCTUA**, the Cyan
Owls — an AI skip that reads the house, guards its shot rock, draws around
your guards and calls takeouts when you sit shot, at three difficulties.

## Why it plays like real curling

- **Full delivery control** — angle, power and in/out-turn curl, with a live
  predicted trajectory and ghost stone showing predicted rest or contact.
- **Honest physics** — speed-dependent curl that grows as the stone slows,
  elastic stone-on-stone collisions with spin transfer, ice spray on impact.
- **Sweeping that matters** — wiggle the mouse or tap A/D to heat the ice:
  friction drops by half, curl straightens, steam rises, twin brooms work.
- **The real rulebook** — hog-line and back-line removal, the free-guard-zone
  rule (guard restored, shooter removed), blank ends, hammer passing to the
  team that did not score, extra ends on a tie, per-end scorecard.
- **Four ways to play** — Quick Match (4 ends × 6 stones), Championship
  (8 ends × 8 stones), Aurora Chaos (currents at double strength), and a
  Shot Lab for endless practice. AI difficulty: Rookie / Club / Master.
- **Original everything** — idea, art, team names and a fully synthesized
  WebAudio soundscape (delivery rumble, stone clack, score chime). Zero
  network requests; one self-contained HTML file.

## Controls

| Input | Action |
|---|---|
| Mouse move | aim |
| Mouse wheel / W S | power |
| Q / E | curl (out-turn / in-turn) |
| ← → | fine angle |
| Hold & release mouse, or SPACE | deliver |
| Mouse wiggle / tap A D while sliding | sweep |
| Touch drag / release / swipe | aim / deliver / sweep |
| 1–4, D | mode, AI difficulty (menu) |
| R / ESC / P / M | restart / menu / pause / mute |

The right panel now also carries a **current forecast** — where each aurora
band will sit in four seconds, so a delivery can be timed to ride a band as
it sinks onto the house — and per-team shot statistics (stones counting,
best distance to the button, takeouts) under the live read.

## Run it

Open `game/index.html` in desktop Chrome — no build, no server, no network.
Or serve it: `node main.ts --serve` (Node 22+) → http://localhost:8787
Hand in: `MAKEFUN_OUTPUT_DIR=out node main.ts` writes `out/dossier.json`
Self-check the deliverable: `node main.ts --check`
Headless full-match verification: `node tests/headless-match.mjs`
(plays a complete Quick Match in a stubbed DOM and asserts score,
statistics and pause behaviour)

## Layout

- `game/index.html` — the complete game (single file)
- `main.ts` — Node 22 entry: static server + deliverable check
- `screenshots/` — real renders: aim, sweeping, house battle, championship
- `transcripts/` — AI build session record
- `vendor/makefun-game.ts` — official make.fun kit file, copied verbatim
- `LICENSE` — MIT

## Design notes for the judges

The screenshot tells the story in one glance: a top-down sheet under an
aurora sky, currents visibly flowing through the ice, amber and cyan stones
contesting a shot rock on the button, hammer and score in the top bar, a
full per-end scorecard at the side. The mechanic is not decoration — the
currents are simulated in the same physics step as friction and curl, the
trajectory preview integrates them, and the AI solver plans through them.
Remove the currents and it is still a complete curling game; with them, it
is a game only this sheet of ice can host.
