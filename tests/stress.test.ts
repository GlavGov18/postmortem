import { expect, test } from 'vitest';
import { Chess } from 'chess.js';
import { passTurn } from '../src/lib/board.ts';
import { describeMove, sacrifice } from '../src/lib/describe.ts';
import { trophies } from '../src/lib/game.ts';
import { findTactic } from '../src/lib/tactics.ts';
import { buildReview, type Analysis, type PositionInfo } from '../src/lib/review.ts';

/** Small deterministic generator, so a failure can be reproduced. */
const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

/** A random legal move of a random piece (listing every move of every piece is what makes chess.js slow). */
function pick(c: Chess, rng: () => number) {
  const own = c.board().flat().filter((p) => p && p.color === c.turn()).map((p) => p!.square);
  while (own.length) {
    const m = c.moves({ square: own.splice(Math.floor(rng() * own.length), 1)[0], verbose: true });
    if (m.length) return m[Math.floor(rng() * m.length)];
  }
  return null;
}

/** A random continuation with a random score: nonsense on purpose, the text code must cope with anything legal. */
function fakeLines(fen: string, rng: () => number, n = 3) {
  return Array.from({ length: n }, (_, i) => {
    const c = new Chess(fen), pv: string[] = [];
    for (let k = 0; k < 6; k++) { const m = pick(c, rng); if (!m) break; pv.push(c.move(m).lan); }
    const mate = rng() < 0.15 ? Math.ceil(rng() * 5) * (rng() < 0.5 ? 1 : -1) : null;
    return { rank: i + 1, depth: 10, pv, mate, cp: mate === null ? Math.round((rng() - 0.5) * 1600) : null };
  }).filter((l) => l.pv.length);
}

test.each([1, 2, 3, 4, 5, 6])('random games are always explained without errors (seed %i)', (seed) => {
  const rng = random(seed);
  const c = new Chess(), moves: string[] = [], positions: PositionInfo[] = [];
  const info = (): PositionInfo => {
    const fen = c.fen(), pass = passTurn(fen);
    if (c.isCheckmate()) return { lines: [], threat: null, over: c.turn() === 'w' ? 'b' : 'w' };
    if (c.isStalemate() || c.isInsufficientMaterial()) return { lines: [], threat: null, over: 'draw' };
    return { lines: fakeLines(fen, rng), threat: pass ? fakeLines(pass, rng, 1)[0] ?? null : null };
  };
  positions.push(info());
  while (!c.isGameOver() && moves.length < 160) {
    const m = pick(c, rng)!;
    const d = describeMove(c.fen(), m.lan);
    expect(d.does.length).toBeGreaterThan(0);
    sacrifice(c.fen(), m.lan);
    findTactic(c.fen(), [m.lan], { cp: 300, mate: null });
    c.move(m);
    trophies(c.fen(), 'w');
    moves.push(m.lan);
    positions.push(info());
  }
  const r = buildReview(moves, { depth: 10, positions } satisfies Analysis);
  expect(r.moves).toHaveLength(moves.length);
  for (const m of r.moves) {
    const text = [m.does, m.why, m.better, m.threatens, m.line].filter(Boolean).join(' ');
    expect(text).not.toMatch(/undefined|null|NaN|\[object|\s\./);
    expect(m.accuracy).toBeGreaterThanOrEqual(0);
    expect(m.accuracy).toBeLessThanOrEqual(100);
  }
  expect(r.story).not.toMatch(/undefined|NaN/);
  for (const s of [r.white, r.black]) { expect(s.accuracy).toBeGreaterThanOrEqual(0); expect(s.accuracy).toBeLessThanOrEqual(100); }
}, 120_000);
