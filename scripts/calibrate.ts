// Measures how strong each skill level of the human-like bot is, on the scale of
// Stockfish's own UCI_Elo levels (1320 and up). Every game is real play.
//   node scripts/calibrate.ts [seconds=60] [workers=10] [--write]
import { Chess } from 'chess.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { nodeEngine } from './node-engine.ts';
import { humanMove, uciEloDepth } from '../src/lib/bots.ts';
import { CALIBRATION } from '../src/lib/calibration.ts';
import type { Engine } from '../src/lib/engine.ts';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const seconds = Number(args[0] ?? 60), workers = Number(args[1] ?? 10);
const write = process.argv.includes('--write');
const GRID = [0, 0.2, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1];
const ANCHORS = [1320, 1600, 1900, 2200];
type Player = { id: string; skill?: number; elo?: number };
const players: Player[] = [...GRID.map((s) => ({ id: `s${s}`, skill: s })), ...ANCHORS.map((e) => ({ id: `sf${e}`, elo: e }))];

/** Last known strength, used only to choose opponents that make informative games. */
const eloAt = (s: number) => { const i = Math.max(1, CALIBRATION.findIndex((c) => c[0] >= s)); const [a, x] = CALIBRATION[i - 1], [b, y] = CALIBRATION[i]; return x + ((s - a) / (b - a)) * (y - x); };

// Neighbouring skills play each other; skills also meet any anchor they can plausibly score against.
const pairs: [number, number][] = [];
GRID.forEach((_, i) => { for (const d of [1, 2]) if (i + d < GRID.length) pairs.push([i, i + d]); });
GRID.forEach((s, i) => ANCHORS.forEach((_, a) => { const guess = eloAt(s); if (Math.abs(guess - ANCHORS[a]) < 420) pairs.push([i, GRID.length + a], [i, GRID.length + a]); }));

const score: number[][] = players.map(() => players.map(() => 0));
const count: number[][] = players.map(() => players.map(() => 0));
const openings = Object.keys(JSON.parse(readFileSync(new URL('../src/data/openings.json', import.meta.url), 'utf8')) as object)
  .filter((k) => { const pawnsAndPieces = k.split(' ')[0].replace(/[\d/]/g, ''); return pawnsAndPieces.length === 32; });

async function move(e: Engine, chess: Chess, p: Player) {
  if (p.skill !== undefined) return humanMove(e, chess, p.skill);
  return (await e.search({ fen: chess.fen(), uciElo: p.elo, depth: uciEloDepth(p.elo!) }))?.best ?? null;
}

async function game(e: Engine, white: Player, black: Player): Promise<number> {
  const chess = new Chess(`${openings[Math.floor(Math.random() * openings.length)]} - 0 1`);
  for (let ply = 0; ply < 240; ply++) {
    if (chess.isCheckmate()) return chess.turn() === 'w' ? 0 : 1;
    if (chess.isDraw()) return 0.5;
    const uci = await move(e, chess, chess.turn() === 'w' ? white : black);
    if (!uci) return 0.5;
    chess.move(uci);
  }
  const r = await e.search({ fen: chess.fen(), depth: 10 });
  const v = r?.lines[0]?.mate ? Math.sign(r.lines[0].mate) * 999 : (r?.lines[0]?.cp ?? 0);
  return v > 300 ? 1 : v < -300 ? 0 : 0.5;
}

// Each worker thread owns one engine process and plays one game at a time.
if (!isMainThread) {
  const { end, index } = workerData as { end: number; index: number };
  const e = nodeEngine();
  await e.ready;
  // Walk the pairings with a stride so every worker covers all of them, colours alternating.
  for (let n = index; Date.now() < end; n += workers) {
    const [a, b] = pairs[n % pairs.length];
    const aWhite = Math.floor(n / pairs.length) % 2 === 0;
    const r = await game(e, players[aWhite ? a : b], players[aWhite ? b : a]);
    parentPort!.postMessage([a, b, aWhite ? r : 1 - r]);
  }
  e.close();
  process.exit();
}

let games = 0;
const end = Date.now() + seconds * 1000;
await Promise.all(Array.from({ length: workers }, (_, index) => new Promise<void>((done, fail) => {
  const w = new Worker(new URL(import.meta.url), { argv: process.argv.slice(2), workerData: { end, index } });
  w.on('message', ([a, b, r]: [number, number, number]) => {
    score[a][b] += r; score[b][a] += 1 - r;
    count[a][b]++; count[b][a]++; games++;
  });
  w.on('error', fail);
  w.on('exit', () => done());
})));

// Joint maximum-likelihood fit with the anchors held at their rated strength.
const elo = players.map((p) => p.elo ?? 300 + p.skill! * 1900);
for (let it = 0; it < 4000; it++) {
  players.forEach((p, i) => {
    if (p.elo) return;
    let g = 0, h = 1e-9;
    players.forEach((_, j) => {
      if (!count[i][j]) return;
      const q = 1 / (1 + 10 ** ((elo[j] - elo[i]) / 400));
      // Half a virtual draw keeps clean sweeps finite.
      g += score[i][j] + 0.25 - (count[i][j] + 0.5) * q;
      h += (count[i][j] + 0.5) * q * (1 - q);
    });
    elo[i] += Math.max(-40, Math.min(40, (g / h) * (400 / Math.LN10) * 0.5));
  });
}
console.log(`${games} games in ${seconds}s`);
const table: [number, number][] = GRID.map((s, i) => [s, Math.round(elo[i])]);
table.forEach(([s, e], i) => {
  const n = count[i].reduce((a, b) => a + b, 0);
  const info = players.reduce((t, _, j) => { const q = 1 / (1 + 10 ** ((elo[j] - elo[i]) / 400)); return t + count[i][j] * q * (1 - q); }, 0);
  const vs = players.map((p, j) => (count[i][j] && p.elo ? `${p.id} ${score[i][j]}/${count[i][j]}` : '')).filter(Boolean).join('  ');
  console.log(`skill ${s.toFixed(1)}  ${String(e).padStart(5)} ±${Math.round(400 / Math.LN10 / Math.sqrt(info))}  n=${n}  ${vs}`);
});
if (write) {
  for (let i = 1; i < table.length; i++) table[i][1] = Math.max(table[i][1], table[i - 1][1] + 5); // neighbours differ by far more than the error, so this rarely acts
  writeFileSync(new URL('../src/lib/calibration.ts', import.meta.url),
    `// Skill -> Elo, measured by scripts/calibrate.ts (${games} games). Do not edit by hand.\nexport const CALIBRATION: [skill: number, elo: number][] = ${JSON.stringify(table)};\n`);
  console.log('written');
}
