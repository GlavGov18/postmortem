// A game as a list of plies, each carrying the position after it, so the UI never
// has to replay from the start.
import { Chess, DEFAULT_POSITION } from 'chess.js';
import { material, parseFen, VALUE, type Color, type PieceType } from './board.ts';
import type { Result } from './store.ts';

export { DEFAULT_POSITION };
export interface Ply { uci: string; san: string; fen: string; captured?: PieceType }

export function play(fen: string, uci: string): Ply | null {
  try {
    const m = new Chess(fen).move(uci);
    return { uci: m.lan, san: m.san, fen: m.after, captured: m.captured as PieceType | undefined };
  } catch { return null; }
}

export function replay(startFen: string, moves: string[]): Ply[] {
  const chess = new Chess(startFen), out: Ply[] = [];
  for (const uci of moves) {
    try { const m = chess.move(uci); out.push({ uci: m.lan, san: m.san, fen: m.after, captured: m.captured as PieceType | undefined }); } catch { break; }
  }
  return out;
}

export function outcome(startFen: string, plies: Ply[]): { result: Result; ending: string } | null {
  const fen = plies.at(-1)?.fen ?? startFen;
  const c = new Chess(fen);
  if (c.isCheckmate()) return { result: c.turn() === 'w' ? '0-1' : '1-0', ending: 'checkmate' };
  if (c.isStalemate()) return { result: '1/2-1/2', ending: 'stalemate' };
  if (c.isInsufficientMaterial()) return { result: '1/2-1/2', ending: 'not enough material to mate' };
  if (Number(fen.split(' ')[4]) >= 100) return { result: '1/2-1/2', ending: 'the fifty-move rule' };
  const key = (f: string) => f.split(' ').slice(0, 4).join(' ');
  const now = key(fen);
  if ([startFen, ...plies.map((p) => p.fen)].filter((f) => key(f) === now).length >= 3) return { result: '1/2-1/2', ending: 'threefold repetition' };
  return null;
}

/** Can this side still deliver mate at all? Used when the other side runs out of time. */
export function canWin(fen: string, c: Color): boolean {
  const mine = parseFen(fen).sq.filter((p) => p?.color === c && p.type !== 'k');
  return mine.some((p) => p!.type === 'p' || p!.type === 'r' || p!.type === 'q') || mine.length >= 2;
}

/** Captured enemy pieces and the point lead for one side. */
export function trophies(fen: string, c: Color, startFen = DEFAULT_POSITION): { taken: PieceType[]; lead: number } {
  const { sq } = parseFen(fen), before = parseFen(startFen).sq;
  const count = (board: typeof sq, t: PieceType) => board.filter((p) => p && p.color !== c && p.type === t).length;
  const promoted = (['q', 'r', 'b', 'n'] as PieceType[]).reduce((n, t) => n + Math.max(0, count(sq, t) - count(before, t)), 0);
  const taken = (['q', 'r', 'b', 'n', 'p'] as PieceType[]).flatMap((t) => {
    const left = count(sq, t);
    return Array<PieceType>(Math.max(0, count(before, t) - left - (t === 'p' ? promoted : 0))).fill(t);
  });
  return { taken, lead: material(sq, c) - material(sq, c === 'w' ? 'b' : 'w') };
}
export { VALUE };

export interface Imported { white: string; black: string; result: Result; moves: string[]; startFen?: string; date: number; ending: string; externalId?: string; whiteElo?: string; blackElo?: string }

/** Reads one or many games from PGN text. Games that cannot be read are counted, not thrown. */
export function readPgn(text: string): { games: Imported[]; failed: number } {
  const chunks = text.replace(/\r/g, '').split(/\n(?=\[Event )/).map((s) => s.trim()).filter(Boolean);
  const games: Imported[] = [];
  let failed = 0;
  for (const chunk of chunks) {
    const c = new Chess();
    try { c.loadPgn(chunk); } catch { failed++; continue; }
    const h = c.getHeaders(), moves = c.history({ verbose: true }).map((m) => m.lan);
    if (!moves.length) { failed++; continue; }
    const clean = (s: string | null | undefined) => (s && !/^\?+$/.test(s) ? s : undefined);
    const day = clean(h.UTCDate ?? h.Date)?.replace(/\./g, '-'), stamp = day ? Date.parse(`${day}T${h.UTCTime ?? '12:00:00'}Z`) : NaN;
    const end = outcome(h.FEN ?? DEFAULT_POSITION, replay(h.FEN ?? DEFAULT_POSITION, moves));
    const result = (['1-0', '0-1', '1/2-1/2'].includes(h.Result ?? '') ? h.Result : end?.result ?? '*') as Result;
    games.push({
      white: clean(h.White) ?? 'White', black: clean(h.Black) ?? 'Black', result, moves, startFen: h.FEN ?? undefined,
      date: Number.isNaN(stamp) ? Date.now() : stamp, ending: end?.ending ?? clean(h.Termination)?.toLowerCase() ?? '',
      externalId: clean(h.Link) ?? (/^https?:/.test(h.Site ?? '') ? h.Site! : undefined), whiteElo: clean(h.WhiteElo), blackElo: clean(h.BlackElo),
    });
  }
  return { games, failed };
}

export function toPgn(g: { white: string; black: string; result: Result; date: number; startFen?: string; moves: string[] }): string {
  const c = new Chess(g.startFen ?? DEFAULT_POSITION);
  for (const m of g.moves) c.move(m);
  c.setHeader('White', g.white); c.setHeader('Black', g.black); c.setHeader('Result', g.result);
  c.setHeader('Date', new Date(g.date).toISOString().slice(0, 10).replace(/-/g, '.'));
  return c.pgn();
}
