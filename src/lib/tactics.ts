// Finds out *why* an engine line is good: which tactic it uses and what it wins.
import { Chess } from 'chess.js';
import {
  applyUci, attackers, attacks, balance, captureValue, exchange, fileOf, inCheck, kingSquare, legalAttackers, NAME, other, parseFen,
  rays, relRank, sqName, VALUE, type Color, type Piece, type PieceType, type Squares,
} from './board.ts';
import type { Score } from './engine.ts';

export type Motif =
  | 'mate' | 'backrank' | 'hanging' | 'fork' | 'pin' | 'skewer' | 'discovered' | 'defender' | 'trapped' | 'promotion' | 'material';

export interface Tactic {
  motif: Motif;
  /** Verb phrase that reads on from a move, e.g. "forks the king and the rook on a8". */
  text: string;
  /** Net material won, in pawns. 0 for mates. */
  gain: number;
  mate: number | null;
  /** First move of the line. */
  key: string;
  /** Squares of the pieces that suffer. */
  targets: number[];
}

/** SAN for a UCI line, stopping at the first move that does not fit. */
export function toSan(fen: string, pv: string[], max = 8): string[] {
  const chess = new Chess(fen), out: string[] = [];
  for (const uci of pv.slice(0, max)) {
    try { out.push(chess.move(uci).san); } catch { break; }
  }
  return out;
}

/** "14.Nf3 Nc6 15.Bb5" from a position and UCI moves. */
export function numberedLine(fen: string, pv: string[], max = 8): string {
  const [, turn, , , , full] = fen.split(' ');
  let n = Number(full), white = turn === 'w';
  return toSan(fen, pv, max).map((san, i) => {
    const s = white ? `${n}.${san}` : i === 0 ? `${n}...${san}` : san;
    if (!white) n++;
    white = !white;
    return s;
  }).join(' ');
}

const at = (sq: Squares, s: number) => `${NAME[sq[s]!.type]} on ${sqName(s)}`;
const the = (sq: Squares, s: number) => (sq[s]!.type === 'k' ? 'the king' : `the ${at(sq, s)}`);
export const joinAnd = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

interface Settled { gain: number; taken: Piece[]; lost: Piece[]; promoted: boolean; captures: { ply: number; square: number }[] }

/** Plays a line out and counts material at the last calm moment within reach. */
export function settle(fen: string, pv: string[], maxPlies = 9): Settled {
  const start = parseFen(fen);
  const me = start.turn;
  const base = balance(start.sq, me);
  let sq = start.sq, mover = me;
  const taken: Piece[] = [], lost: Piece[] = [], captures: Settled['captures'] = [];
  let promoted = false;
  let calm: Settled = { gain: 0, taken: [], lost: [], promoted: false, captures: [] };
  const line = pv.slice(0, maxPlies);
  for (let i = 0; i < line.length; i++) {
    const step = applyUci(sq, line[i]);
    sq = step.sq;
    if (step.captured) {
      (mover === me ? taken : lost).push(step.captured);
      if (mover === me) captures.push({ ply: i, square: step.to });
    }
    if (line[i].length > 4 && mover === me) promoted = true;
    mover = other(mover);
    const next = line[i + 1];
    const nextIsLoud = next && (applyUci(sq, next).captured || next.length > 4);
    if (nextIsLoud || inCheck(sq, mover)) continue;
    let gain = balance(sq, me) - base;
    // The line may simply stop: count the recapture that would follow.
    if (!next && step.captured) gain -= (mover === me ? -1 : 1) * exchange(sq, step.to, mover);
    calm = { gain, taken: [...taken], lost: [...lost], promoted, captures: [...captures] };
  }
  return calm;
}

/** "a knight", "the exchange", "the queen for a rook"... */
export function spoils(s: Settled): string {
  const won = s.taken.map((p) => p.type), paid = s.lost.map((p) => p.type);
  for (const t of [...paid]) {
    const same = won.indexOf(t) >= 0 ? won.indexOf(t) : won.findIndex((w) => VALUE[w] === VALUE[t]);
    if (same >= 0) { won.splice(same, 1); paid.splice(paid.indexOf(t), 1); }
  }
  const order: PieceType[] = ['q', 'r', 'b', 'n', 'p'];
  const list = (a: PieceType[]) => joinAnd(order.flatMap((t) => {
    const n = a.filter((x) => x === t).length;
    return n === 0 ? [] : [n === 1 ? (t === 'q' ? 'the queen' : `a ${NAME[t]}`) : `${n === 2 ? 'two' : n === 3 ? 'three' : n} ${NAME[t]}s`];
  }));
  if (won.length === 1 && won[0] === 'r' && paid.length === 1 && VALUE[paid[0]] === 3) return 'the exchange (a rook for a minor piece)';
  if (won.length && !paid.length) return list(won);
  if (won.length && paid.length) return `${list(won)} for ${list(paid)}`;
  return 'material';
}

/** Pieces the piece on `from` could profitably take next (or the king it checks). */
function victims(sq: Squares, from: number): number[] {
  const me = sq[from]!.color;
  return attacks(sq, from).filter((t) => sq[t]?.color === other(me) && (sq[t]!.type === 'k' || captureValue(sq, from, t) > 0));
}

function isTrapped(sq: Squares, s: number): boolean {
  const p = sq[s]!;
  if (exchange(sq, s, other(p.color)) <= 0) return false;
  return attacks(sq, s).every((to) => {
    if (sq[to]?.color === p.color) return true;
    const copy = sq.slice();
    const gain = copy[to] ? VALUE[copy[to]!.type] : 0;
    copy[to] = p; copy[s] = null;
    return exchange(copy, to, other(p.color)) - gain > 0;
  });
}

interface Found { motif: Motif; text: string; targets: number[] }

/** The tactical point of a single move, judged from the board alone. */
export function pointOf(sq: Squares, uci: string, pv: string[] = []): Found | null {
  const { sq: after, captured, from, to } = applyUci(sq, uci);
  const piece = after[to];
  if (!piece) return null;
  const me = piece.color, foe = other(me);

  if (captured && captureValue(sq, from, to) > 0 && sq[to]) {
    const guarded = attackers(sq, to, foe).length > 0;
    const text = !guarded ? `takes the undefended ${at(sq, to)}`
      : VALUE[sq[from]!.type] < VALUE[captured.type] ? `takes the ${at(sq, to)} with a ${NAME[sq[from]!.type]}`
      : legalAttackers(sq, to, foe).length === 0 ? `takes the ${at(sq, to)}, ${attackers(sq, to, foe).every((s) => sq[s]!.type === 'k') ? 'and the king cannot take back' : 'whose defender is pinned'}`
      : `wins the ${at(sq, to)} (more attackers than defenders)`;
    return { motif: 'hanging', text, targets: [to] };
  }

  const safe = exchange(after, to, foe) - (captured ? VALUE[captured.type] : 0) <= 0;
  const hit = victims(after, to);
  const king = hit.some((t) => after[t]!.type === 'k');
  if (hit.length >= 2 && safe && !hit.every((t) => attacks(sq, from).includes(t))) {
    const sorted = [...hit].sort((a, b) => VALUE[after[b]!.type] - VALUE[after[a]!.type]).slice(0, 3);
    return { motif: 'fork', text: `${king ? 'forks' : 'attacks'} ${joinAnd(sorted.map((t) => the(after, t)))} at the same time`, targets: sorted };
  }

  // A friendly slider that now sees through the square just vacated.
  for (let s = 0; s < 64; s++) {
    const p = after[s];
    if (!p || p.color !== me || s === to || (p.type !== 'b' && p.type !== 'r' && p.type !== 'q')) continue;
    if (!attacks(sq, s).includes(from)) continue;
    const seen = attacks(sq, s);
    const opened = victims(after, s).find((t) => !seen.includes(t));
    if (opened === undefined) continue;
    const check = after[opened]!.type === 'k';
    return {
      motif: 'discovered', targets: [opened, ...hit],
      text: check ? `gives discovered check from the ${at(after, s)}${hit.length ? ` while attacking ${the(after, hit[0])}` : ''}`
        : `uncovers an attack by the ${at(after, s)} on ${the(after, opened)}`,
    };
  }

  if (safe) {
    const old = rays(sq, me).map((r) => `${r.front}-${r.behind}`);
    for (const r of rays(after, me, to)) {
      if (old.includes(`${r.front}-${r.behind}`)) continue;
      const front = after[r.front]!, behind = after[r.behind]!;
      if (VALUE[front.type] > VALUE[behind.type] && VALUE[front.type] > VALUE[piece.type] && behind.type !== 'p') {
        return { motif: 'skewer', text: `skewers ${the(after, r.front)} against ${the(after, r.behind)} behind it`, targets: [r.front, r.behind] };
      }
      if (front.type !== 'p' && (behind.type === 'k' || (behind.type === 'q' && piece.type !== 'q'))) {
        return { motif: 'pin', text: `pins ${the(after, r.front)} to ${behind.type === 'k' ? 'the king' : 'the queen'}`, targets: [r.front] };
      }
    }
  }

  // Taking a guard away, then collecting what it guarded.
  if (captured && pv[2]) {
    const target = applyUci(sq, pv[2]).to;
    if (target !== to && sq[target]?.color === foe && attacks(sq, to).includes(target)) {
      return { motif: 'defender', text: `removes the piece that protects ${the(sq, target)}`, targets: [target] };
    }
  }

  for (let s = 0; s < 64; s++) {
    const p = after[s];
    if (p?.color === foe && p.type !== 'k' && p.type !== 'p' && isTrapped(after, s) && !isTrapped(sq, s)) {
      return { motif: 'trapped', text: `traps ${the(after, s)}`, targets: [s] };
    }
  }
  return null;
}

function mateText(fen: string, pv: string[], n: number): Found {
  const chess = new Chess(fen);
  let last = '';
  for (const uci of pv) { try { chess.move(uci); last = uci; } catch { break; } }
  const how = n === 1 ? 'is checkmate' : `forces checkmate in ${n}`;
  if (!last || !chess.isCheckmate()) return { motif: 'mate', text: how, targets: [] };
  const sq = parseFen(chess.fen()).sq;
  const loser = chess.turn() as Color, k = kingSquare(sq, loser), from = applyUci(sq, last).to;
  const type = sq[from]?.type;
  const along = (from >> 3) === (k >> 3) && relRank(k, loser) === 0;
  const walled = [-1, 0, 1].every((d) => {
    const f = fileOf(k) + d, t = k + d + (loser === 'w' ? 8 : -8);
    return f < 0 || f > 7 || sq[t]?.color === loser;
  });
  if ((type === 'r' || type === 'q') && along && walled) {
    return { motif: 'backrank', text: `${how} on the back rank, because the king's own pawns block its escape`, targets: [k] };
  }
  if (type === 'n' && attacks(sq, k).every((t) => sq[t]?.color === loser)) {
    return { motif: 'mate', text: `${how}: a smothered mate with the knight`, targets: [k] };
  }
  return { motif: 'mate', text: how, targets: [k] };
}

/** Explains an engine line for the side to move, or null when it wins nothing concrete. */
export function findTactic(fen: string, pv: string[], score: Score): Tactic | null {
  if (!pv.length) return null;
  const { sq, turn } = parseFen(fen);
  const key = pv[0];
  if (score.mate !== null) {
    if ((score.mate > 0) !== (turn === 'w') || score.mate === 0) return null;
    const m = mateText(fen, pv, Math.abs(score.mate));
    return { ...m, gain: 0, mate: Math.abs(score.mate), key };
  }
  const result = settle(fen, pv);
  if (result.gain < 1) return null;
  const base = { gain: result.gain, mate: null, key };
  const point = pointOf(sq, key, pv);
  const prize = spoils(result);
  const hitsTarget = (f: Found) => f.targets.some((t) => result.captures.some((c) => c.square === t));
  if (point?.motif === 'hanging') {
    const first = sq[point.targets[0]]!;
    const extra = result.gain > VALUE[first.type] + 0.5 && result.taken.length > 1 ? ` and comes out ${Math.round(result.gain)} points ahead in material` : '';
    return { ...base, ...point, text: point.text + extra };
  }
  if (point && (hitsTarget(point) || point.motif === 'trapped' || (point.motif === 'fork' && result.gain >= 2))) {
    return { ...base, ...point, text: `${point.text} and wins ${prize}` };
  }
  if (result.promoted) return { ...base, motif: 'promotion', text: 'gets a pawn through to promotion', targets: [] };
  // The first move only prepares; name the tactic that follows.
  if (pv[2]) {
    const mid = applyUci(applyUci(sq, key).sq, pv[1]).sq;
    const then = pointOf(mid, pv[2], pv.slice(2));
    if (then && then.motif !== 'hanging' && hitsTarget(then)) {
      const follow = toSan(fen, pv, 3)[2];
      return { ...base, motif: then.motif, targets: then.targets, text: `prepares ${follow}, which ${then.text}, and wins ${prize}` };
    }
  }
  return { ...base, motif: 'material', text: `wins ${prize} by force`, targets: result.captures.map((c) => c.square) };
}
