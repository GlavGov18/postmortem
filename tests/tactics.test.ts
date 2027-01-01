import { expect, test, describe } from 'vitest';
import { Chess } from 'chess.js';
import { captureValue, exchange, isPassed, loosePieces, parseFen, passTurn, sqIndex as s } from '../src/lib/board.ts';
import { findTactic, numberedLine, pointOf, settle } from '../src/lib/tactics.ts';
import { describeMove, sacrifice } from '../src/lib/describe.ts';
import { openingAt, bookMoves } from '../src/lib/openings.ts';
import { formatScore, parseInfo, winFor } from '../src/lib/engine.ts';
import { moveAccuracy } from '../src/lib/review.ts';

const cp = (n: number) => ({ cp: n, mate: null });
const mate = (n: number) => ({ cp: null, mate: n });

describe('exchanges', () => {
  test('undefended piece is free', () => {
    const { sq } = parseFen('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1');
    expect(exchange(sq, s('d5'), 'w')).toBe(3);
  });
  test('defended knight is not worth a rook', () => {
    const { sq } = parseFen('4k3/8/4p3/3n4/8/8/8/3RK3 w - - 0 1');
    expect(exchange(sq, s('d5'), 'w')).toBe(0);
    expect(captureValue(sq, s('d1'), s('d5'))).toBe(-2);
  });
  test('x-ray batteries count', () => {
    const { sq } = parseFen('3r2k1/8/8/3p4/8/8/3R4/3R2K1 w - - 0 1');
    expect(exchange(sq, s('d5'), 'w')).toBe(1);
  });
  test('a pinned defender does not defend', () => {
    const { sq } = parseFen('4k3/4r3/2p5/8/4R3/8/8/2R3K1 w - - 0 1');
    expect(loosePieces(sq, 'b').map((l) => l.square)).toContain(s('c6'));
  });
  test('passing the move is refused while in check', () => {
    expect(passTurn('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1')).toBeNull();
  });
  test('passed pawns', () => {
    const { sq } = parseFen('4k3/p7/8/3P4/8/8/8/4K3 w - - 0 1');
    expect(isPassed(sq, s('d5'), 'w')).toBe(true);
    expect(isPassed(parseFen('4k3/2p5/8/3P4/8/8/8/4K3 w - - 0 1').sq, s('d5'), 'w')).toBe(false);
  });
});

describe('tactics', () => {
  test('royal fork', () => {
    const t = findTactic('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', ['d5c7', 'e8d7', 'c7a8'], cp(600));
    expect(t?.motif).toBe('fork');
    expect(t?.text).toBe('forks the king and the rook on a8 at the same time and wins a rook');
  });
  test('pin to the king', () => {
    expect(pointOf(parseFen('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1').sq, 'f1b5')?.motif).toBe('pin');
  });
  test('skewer', () => {
    expect(pointOf(parseFen('4r3/8/8/4k3/8/8/8/K6R w - - 0 1').sq, 'h1e1')?.motif).toBe('skewer');
  });
  test('discovered check', () => {
    expect(pointOf(parseFen('4k3/8/8/8/8/8/4N3/4RK2 w - - 0 1').sq, 'e2c3')?.motif).toBe('discovered');
  });
  test('back-rank mate is named', () => {
    const t = findTactic('6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1', ['d1d8'], mate(1));
    expect(t?.motif).toBe('backrank');
    expect(t?.text).toContain('is checkmate on the back rank');
  });
  test('smothered mate', () => {
    expect(findTactic('6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', ['g5f7'], mate(1))?.text).toContain('smothered');
  });
  test('taking a free piece', () => {
    expect(findTactic('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1', ['d1d5', 'e8e7'], cp(500))?.text).toBe('takes the undefended knight on d5');
  });
  test('a king that may not recapture is described correctly', () => {
    expect(findTactic('5rk1/8/8/8/4n3/8/5P2/4K3 b - - 0 1', ['e4f2', 'e1e2'], cp(-700))?.text).toBe('takes the pawn on f2, and the king cannot take back');
  });
  test('an even trade wins nothing', () => {
    expect(findTactic('4k3/8/4p3/3n4/8/2N5/8/4K3 w - - 0 1', ['c3d5', 'e6d5'], cp(0))).toBeNull();
  });
  test("the opponent's mate is not our tactic", () => {
    expect(findTactic('6k1/5ppp/8/8/8/8/8/3R2K1 b - - 0 1', ['h7h6'], mate(3))).toBeNull();
  });
  test('a line cut off mid-exchange counts the recapture', () => {
    expect(settle('4k3/8/4p3/3n4/8/8/8/3RK3 w - - 0 1', ['d1d5']).gain).toBe(-2);
  });
});

describe('descriptions', () => {
  const does = (fen: string, uci: string, prev?: string) => describeMove(fen, uci, prev).does.join('; ');
  test('opening moves', () => {
    const start = new Chess().fen();
    expect(does(start, 'e2e4')).toContain('centre');
    expect(does(start, 'g1f3')).toContain('develops the knight');
  });
  test('castling', () => expect(does('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 6 5', 'e1g1')).toContain('castles kingside'));
  test('recapture', () => expect(does('rnb1kbnr/ppp1pppp/8/3q4/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3', 'b1c3')).toContain('attacks the queen on d5'));
  test('king walk loses castling', () => expect(describeMove('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'e1e2').flaws[0].kind).toBe('castling'));
  test('sacrifice is spotted', () => {
    expect(sacrifice('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'c4f7').loss).toBe(2);
    expect(sacrifice(new Chess().fen(), 'e2e4').loss).toBe(0);
  });
});

describe('scores and openings', () => {
  test('engine output is flipped to White', () => {
    const l = parseInfo('info depth 10 seldepth 12 multipv 2 score cp 35 nodes 1 nps 1 time 1 pv e7e5 g1f3', false);
    expect(l).toMatchObject({ cp: -35, mate: null, rank: 2, depth: 10, pv: ['e7e5', 'g1f3'] });
    expect(parseInfo('info depth 9 score cp 3 lowerbound nodes 1 pv e2e4', true)).toBeNull();
  });
  test('winning chances', () => {
    expect(winFor(cp(0), 'w')).toBe(50);
    expect(winFor(mate(-3), 'b')).toBe(100);
    expect(formatScore(cp(-130))).toBe('−1.3');
    expect(formatScore(mate(4))).toBe('M4');
  });
  test('accuracy runs from 100 to 0', () => {
    expect(Math.round(moveAccuracy(0))).toBe(100);
    expect(moveAccuracy(100)).toBe(0);
    expect(moveAccuracy(10)).toBeLessThan(moveAccuracy(5));
  });
  test('openings are found by position', () => {
    const c = new Chess();
    for (const m of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']) c.move(m);
    expect(openingAt(c.fen())?.name).toBe('Ruy Lopez');
    expect(bookMoves(new Chess().fen()).length).toBeGreaterThan(15);
  });
  test('numbered lines start correctly for Black', () => {
    expect(numberedLine('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', ['e7e5', 'g1f3', 'b8c6'])).toBe('1...e5 2.Nf3 Nc6');
  });
});
