import { expect, test } from 'vitest';
import { canWin, DEFAULT_POSITION, outcome, play, readPgn, replay, toPgn, trophies } from '../src/lib/game.ts';
import { rate, schedule, type Drill } from '../src/lib/store.ts';

const line = (sans: string) => replay(DEFAULT_POSITION, readPgn(sans).games[0].moves);

test('mate, stalemate, repetition and bare kings end the game', () => {
  expect(outcome(DEFAULT_POSITION, line('1. f3 e5 2. g4 Qh4#'))).toEqual({ result: '0-1', ending: 'checkmate' });
  expect(outcome('7k/5Q2/8/8/8/8/8/K7 b - - 0 1', [])?.ending).toBe('stalemate');
  expect(outcome(DEFAULT_POSITION, line('1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8'))?.ending).toBe('threefold repetition');
  expect(outcome('7k/8/8/8/8/8/8/K7 w - - 0 1', [])?.result).toBe('1/2-1/2');
  expect(outcome(DEFAULT_POSITION, line('1. e4 e5'))).toBeNull();
});
test('illegal moves are refused', () => expect(play(DEFAULT_POSITION, 'e2e5')).toBeNull());
test('time-out needs mating material', () => {
  expect(canWin('7k/8/8/8/8/8/8/KN6 w - - 0 1', 'w')).toBe(false);
  expect(canWin('7k/8/8/8/8/8/7P/K7 w - - 0 1', 'w')).toBe(true);
});
test('captured pieces and lead', () => {
  const t = trophies(line('1. e4 d5 2. exd5').at(-1)!.fen, 'w');
  expect(t).toEqual({ taken: ['p'], lead: 1 });
});
test('reads real-world PGN: headers, comments, clocks, several games', () => {
  const pgn = `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "Ann"]\n[Black "Bob"]\n[Result "1-0"]\n[UTCDate "2026.11.03"]\n[UTCTime "10:00:00"]\n[Link "https://www.chess.com/game/live/1"]\n\n1. e4 {[%clk 0:09:58]} 1... e5 {[%clk 0:09:55]} 2. Qh5 Ke7 3. Qxe5# 1-0\n\n[Event "x"]\n[White "C"]\n[Black "D"]\n[Result "1/2-1/2"]\n\n1. d4 d5 1/2-1/2`;
  const { games, failed } = readPgn(pgn);
  expect(failed).toBe(0);
  expect(games.map((g) => [g.white, g.result, g.moves.length])).toEqual([['Ann', '1-0', 5], ['C', '1/2-1/2', 2]]);
  expect(games[0].externalId).toContain('chess.com');
  expect(new Date(games[0].date).toISOString()).toBe('2026-11-03T10:00:00.000Z');
  expect(readPgn('hello there').games).toHaveLength(0);
});
test('PGN round trip', () => {
  const g = readPgn('1. e4 e5 2. Nf3 Nc6').games[0];
  expect(readPgn(toPgn(g)).games[0].moves).toEqual(g.moves);
});
test('rating moves the right way', () => {
  const r = { value: 800, games: 0, history: [] };
  expect(rate(r, 800, 1).value).toBe(840);
  expect(rate(r, 800, 0).value).toBe(760);
  expect(rate(r, 1600, 0).value).toBeGreaterThan(798);
});
test('practice spacing grows when right and resets when wrong', () => {
  const d = { step: 0, seen: 0, solved: 0, due: 0 } as Drill;
  const a = schedule(d, true, 0), b = schedule(a, true, 0);
  expect([a.due, b.due]).toEqual([86_400_000, 3 * 86_400_000]);
  expect(schedule(b, false, 0)).toMatchObject({ step: 0, due: 600_000 });
});
