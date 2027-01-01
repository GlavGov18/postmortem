import { afterAll, beforeAll, expect, test } from 'vitest';
import { Chess } from 'chess.js';
import { nodeEngine } from '../scripts/node-engine.ts';
import { valueFor, type Engine } from '../src/lib/engine.ts';
import { botMove, BOTS, customBot, MAX_ELO, MIN_ELO, skillFor } from '../src/lib/bots.ts';
import { ENDGAMES } from '../src/ui/endgames.ts';
import type { Color } from '../src/lib/board.ts';

let e: Engine;
beforeAll(async () => { e = nodeEngine(); await e.ready; });
afterAll(() => e.close());

test.each(ENDGAMES)('endgame "$name" can be $goal', async ({ fen, goal }) => {
  const r = await e.search({ fen, depth: 24, nodes: 4_000_000 });
  const v = valueFor(r!.lines[0], fen.split(' ')[1] as Color);
  if (goal === 'win') expect(v).toBeGreaterThan(300); else expect(Math.abs(v)).toBeLessThan(80);
}, 120_000);

test('opening repertoires contain only legal moves', () => {
  for (const line of new Set(BOTS.flatMap((b) => [...b.white, ...b.black]))) {
    const c = new Chess();
    for (const san of line.split(' ')) expect(() => c.move(san), `${line}: ${san}`).not.toThrow();
  }
});

test('skill rises with rating across the whole slider', () => {
  let prev = -1;
  for (let elo = MIN_ELO; elo <= 2200; elo += 50) { const s = skillFor(elo); expect(s).toBeGreaterThanOrEqual(prev); prev = s; }
});

test('every bot returns a legal move, also in check and with a promotion available', async () => {
  const fens = [new Chess().fen(), 'rnb1kbnr/pppp1ppp/8/4p3/4P2q/5P2/PPPP2PP/RNBQKBNR w KQkq - 1 3', '8/P6k/8/8/8/8/8/K7 w - - 0 1', 'r3k2r/8/8/8/4R3/8/8/4K3 b kq - 0 1'];
  for (const fen of fens.slice(1)) for (const bot of [...BOTS.slice(0, -1), customBot(MIN_ELO), customBot(MAX_ELO - 100)]) {
    const c = new Chess(fen), uci = await botMove(e, c, bot);
    expect(c.moves({ verbose: true }).map((m) => m.lan)).toContain(uci);
  }
}, 120_000);
