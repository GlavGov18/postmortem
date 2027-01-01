// Board geometry: who attacks what, what an exchange is worth, what is pinned.
// Squares are 0-63 with a1 = 0, h1 = 7, a8 = 56.

export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export interface Piece { type: PieceType; color: Color }
export type Squares = (Piece | null)[];
export interface Position { sq: Squares; turn: Color; castling: string; ep: number; fullmove: number }

export const VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME: Record<PieceType, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const fileOf = (s: number) => s & 7;
export const rankOf = (s: number) => s >> 3;
export const sqName = (s: number) => 'abcdefgh'[s & 7] + ((s >> 3) + 1);
export const sqIndex = (n: string) => n.charCodeAt(0) - 97 + (n.charCodeAt(1) - 49) * 8;
/** Rank counted from that side's own back rank, 0-7. */
export const relRank = (s: number, c: Color) => (c === 'w' ? s >> 3 : 7 - (s >> 3));

export function parseFen(fen: string): Position {
  const [board, turn, castling, ep, , full] = fen.split(' ');
  const sq: Squares = Array(64).fill(null);
  board.split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') f += Number(ch);
      else sq[(7 - r) * 8 + f++] = { type: ch.toLowerCase() as PieceType, color: ch < 'a' ? 'w' : 'b' };
    }
  });
  return { sq, turn: turn as Color, castling: castling ?? '-', ep: ep && ep !== '-' ? sqIndex(ep) : -1, fullmove: Number(full ?? 1) };
}

const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const ALL = [...DIAG, ...ORTH];
const inside = (f: number, r: number) => f >= 0 && f < 8 && r >= 0 && r < 8;
const slides = (t: PieceType) => t === 'b' || t === 'r' || t === 'q';
const dirsOf = (t: PieceType) => (t === 'b' ? DIAG : t === 'r' ? ORTH : ALL);

/** Squares a piece attacks (pawns: capture squares only), including friendly-occupied ones. */
export function attacks(sq: Squares, from: number): number[] {
  const p = sq[from];
  if (!p) return [];
  const f = fileOf(from), r = rankOf(from), out: number[] = [];
  if (p.type === 'p') {
    const dr = p.color === 'w' ? 1 : -1;
    for (const df of [-1, 1]) if (inside(f + df, r + dr)) out.push((r + dr) * 8 + f + df);
  } else if (p.type === 'n' || p.type === 'k') {
    for (const [df, dr] of p.type === 'n' ? KNIGHT : ALL) if (inside(f + df, r + dr)) out.push((r + dr) * 8 + f + df);
  } else {
    for (const [df, dr] of dirsOf(p.type)) {
      for (let x = f + df, y = r + dr; inside(x, y); x += df, y += dr) {
        out.push(y * 8 + x);
        if (sq[y * 8 + x]) break;
      }
    }
  }
  return out;
}

export function attackers(sq: Squares, target: number, by: Color): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) if (sq[s]?.color === by && attacks(sq, s).includes(target)) out.push(s);
  return out;
}

export function kingSquare(sq: Squares, c: Color): number {
  return sq.findIndex((p) => p?.type === 'k' && p.color === c);
}

export const inCheck = (sq: Squares, c: Color) => {
  const k = kingSquare(sq, c);
  return k >= 0 && attackers(sq, k, other(c)).length > 0;
};

/** Attackers that may really capture on the square: not pinned away from it, king not walking into check. */
export function legalAttackers(sq: Squares, target: number, by: Color): number[] {
  return attackers(sq, target, by).filter((from) => {
    const copy = sq.slice();
    copy[target] = copy[from];
    copy[from] = null;
    return !inCheck(copy, by);
  });
}

/** Net material the side to capture wins on a square if both sides trade sensibly. Never negative. */
export function exchange(sq: Squares, target: number, by: Color): number {
  const victim = sq[target];
  if (!victim) return 0;
  const from = legalAttackers(sq, target, by).sort((a, b) => VALUE[sq[a]!.type] - VALUE[sq[b]!.type])[0];
  if (from === undefined) return 0;
  return Math.max(0, captureValue(sq, from, target));
}

/** Net result of starting an exchange with one particular piece. Can be negative. */
export function captureValue(sq: Squares, from: number, to: number): number {
  const copy = sq.slice();
  const gain = copy[to] ? VALUE[copy[to]!.type] : 0;
  const mover = copy[from]!;
  copy[to] = mover;
  copy[from] = null;
  return gain - exchange(copy, to, other(mover.color));
}

export interface Loose { square: number; piece: Piece; loss: number; defended: boolean }

/** Pieces of a colour the opponent could win right now by simple capture, biggest first. */
export function loosePieces(sq: Squares, color: Color): Loose[] {
  const out: Loose[] = [];
  sq.forEach((piece, square) => {
    if (piece?.color !== color || piece.type === 'k') return;
    const loss = exchange(sq, square, other(color));
    if (loss > 0) out.push({ square, piece, loss, defended: attackers(sq, square, color).length > 0 });
  });
  return out.sort((a, b) => b.loss - a.loss);
}

export interface Ray { from: number; front: number; behind: number }

/** Lines where a slider of `by` hits one enemy piece with another enemy piece behind it. */
export function rays(sq: Squares, by: Color, only?: number): Ray[] {
  const out: Ray[] = [];
  for (let s = 0; s < 64; s++) {
    const p = sq[s];
    if (p?.color !== by || !slides(p.type) || (only !== undefined && s !== only)) continue;
    for (const [df, dr] of dirsOf(p.type)) {
      let front = -1;
      for (let x = fileOf(s) + df, y = rankOf(s) + dr; inside(x, y); x += df, y += dr) {
        const t = sq[y * 8 + x];
        if (!t) continue;
        if (t.color === by) break;
        if (front < 0) front = y * 8 + x;
        else { out.push({ from: s, front, behind: y * 8 + x }); break; }
      }
    }
  }
  return out;
}

export function material(sq: Squares, c: Color): number {
  return sq.reduce((n, p) => n + (p && p.color === c && p.type !== 'k' ? VALUE[p.type] : 0), 0);
}
export const balance = (sq: Squares, c: Color) => material(sq, c) - material(sq, other(c));

/** Applies a UCI move to a bare board (castling, en passant and promotion included). */
export function applyUci(sq: Squares, uci: string): { sq: Squares; captured: Piece | null; from: number; to: number } {
  const from = sqIndex(uci.slice(0, 2)), to = sqIndex(uci.slice(2, 4));
  const next = sq.slice();
  const piece = next[from];
  let captured = next[to];
  next[from] = null;
  next[to] = piece;
  if (piece?.type === 'p') {
    if (fileOf(from) !== fileOf(to) && !captured) {
      const ep = rankOf(from) * 8 + fileOf(to);
      captured = next[ep];
      next[ep] = null;
    }
    if (uci.length > 4) next[to] = { type: uci[4] as PieceType, color: piece.color };
  } else if (piece?.type === 'k' && Math.abs(fileOf(from) - fileOf(to)) === 2) {
    const row = rankOf(from) * 8, short = fileOf(to) === 6;
    next[row + (short ? 5 : 3)] = next[row + (short ? 7 : 0)];
    next[row + (short ? 7 : 0)] = null;
  }
  return { sq: next, captured, from, to };
}

/** The same position with the other side to move, or null when that would be illegal. */
export function passTurn(fen: string): string | null {
  const p = parseFen(fen);
  if (inCheck(p.sq, p.turn)) return null;
  const parts = fen.split(' ');
  parts[1] = other(p.turn);
  parts[3] = '-';
  return parts.join(' ');
}

// ---------------------------------------------------------------- pawn structure

export function pawnFiles(sq: Squares, c: Color): number[] {
  const n = Array(8).fill(0);
  sq.forEach((p, s) => { if (p?.type === 'p' && p.color === c) n[fileOf(s)]++; });
  return n;
}

export function isPassed(sq: Squares, s: number, c: Color): boolean {
  for (let t = 0; t < 64; t++) {
    const p = sq[t];
    if (p?.type === 'p' && p.color !== c && Math.abs(fileOf(t) - fileOf(s)) <= 1 && relRank(t, c) > relRank(s, c)) return false;
  }
  return true;
}

export type Phase = 'opening' | 'middlegame' | 'endgame';
export function phaseOf(fen: string): Phase {
  const { sq, fullmove } = parseFen(fen);
  let pieces = 0, home = 0;
  sq.forEach((p, s) => {
    if (!p || p.type === 'p' || p.type === 'k') return;
    pieces += VALUE[p.type];
    if ((p.type === 'n' || p.type === 'b') && relRank(s, p.color) === 0) home++;
  });
  if (pieces <= 26) return 'endgame';
  return fullmove <= 12 && home >= 2 && pieces >= 48 ? 'opening' : 'middlegame';
}
