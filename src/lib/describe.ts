// Plain-language description of what a single move does, tactics aside.
import {
  applyUci, attackers, attacks, captureValue, exchange, fileOf, inCheck, isPassed, kingSquare, legalAttackers, loosePieces, NAME, other, parseFen,
  pawnFiles, phaseOf, rankOf, relRank, sqName, VALUE, type Color, type Squares,
} from './board.ts';
import { joinAnd } from './tactics.ts';

const CENTRE = new Set([27, 28, 35, 36]);

export interface Described {
  /** Verb phrases, most important first: "develops the knight", "attacks the queen on d8". */
  does: string[];
  /** Drawbacks that do not show up as lost material. */
  flaws: Flaw[];
}
export interface Flaw { kind: 'castling' | 'tempo' | 'rim' | 'retreat' | 'kingshield' | 'pawns' | 'earlyqueen' | 'trade'; text: string }

const where = (sq: Squares, s: number) => `${NAME[sq[s]!.type]} on ${sqName(s)}`;

function openFile(sq: Squares, file: number, c: Color): 'open' | 'half' | null {
  const mine = pawnFiles(sq, c)[file], theirs = pawnFiles(sq, other(c))[file];
  return mine ? null : theirs ? 'half' : 'open';
}

function islands(sq: Squares, c: Color) {
  const f = pawnFiles(sq, c);
  return {
    doubled: f.reduce((n, x) => n + Math.max(0, x - 1), 0),
    isolated: f.reduce((n, x, i) => n + (x && !f[i - 1] && !f[i + 1] ? x : 0), 0),
  };
}

/** `previous` is the opponent's last move; `moved` lists squares this side's pieces already moved to. */
export function describeMove(fen: string, uci: string, previous?: string, earlier: string[] = []): Described {
  const pos = parseFen(fen);
  const { sq } = pos;
  const { sq: after, captured, from, to } = applyUci(sq, uci);
  const piece = sq[from]!, me = piece.color, foe = other(me), name = NAME[piece.type];
  const phase = phaseOf(fen);
  const does: string[] = [], flaws: Flaw[] = [];
  const file = 'abcdefgh'[fileOf(to)];
  const castles = piece.type === 'k' && Math.abs(fileOf(from) - fileOf(to)) === 2;

  if (castles) does.push(`castles ${fileOf(to) === 6 ? 'kingside' : 'queenside'}, which brings the king to safety and the rook into play`);
  if (uci.length > 4) does.push(`promotes to a ${NAME[after[to]!.type]}`);

  if (captured) {
    const enPassant = !sq[to];
    const net = enPassant ? 1 : captureValue(sq, from, to);
    const recapture = previous && previous.slice(2, 4) === uci.slice(2, 4);
    const free = !enPassant && legalAttackers(sq, to, foe).length === 0;
    if (recapture) does.push(`recaptures on ${sqName(to)}`);
    else if (free) does.push(`takes the undefended ${where(sq, to)}`);
    else if (net > 0) does.push(`wins the ${NAME[captured.type]} on ${sqName(to)}`);
    else if (VALUE[captured.type] === VALUE[piece.type]) does.push(captured.type === piece.type ? `trades ${name}s on ${sqName(to)}` : `trades the ${name} for the ${NAME[captured.type]} on ${sqName(to)}`);
    else does.push(`gives up the ${name} for the ${NAME[captured.type]} on ${sqName(to)}`);
  }

  if (inCheck(after, foe)) does.push('gives check');
  if (inCheck(sq, me) && !captured) does.push(piece.type === 'k' ? 'steps out of check' : 'blocks the check');

  const looseBefore = loosePieces(sq, me), looseAfter = loosePieces(after, me);
  const wasLoose = looseBefore.find((l) => l.square === from);
  if (wasLoose && !captured && !looseAfter.some((l) => l.square === to)) does.push(`moves the ${name} out of danger`);
  const saved = looseBefore.find((l) => l.square !== from && !looseAfter.some((a) => a.square === l.square) && after[l.square]?.color === me);
  if (saved && !inCheck(sq, me)) does.push(`protects the ${where(after, saved.square)}`);

  const hits = attacks(after, to).filter((t) => after[t]?.color === foe && after[t]!.type !== 'k' && captureValue(after, to, t) > 0 && !attacks(sq, from).includes(t));
  if (hits.length) {
    const top = hits.sort((a, b) => VALUE[after[b]!.type] - VALUE[after[a]!.type]).slice(0, 2);
    does.push(`attacks ${joinAnd(top.map((t) => `the ${where(after, t)}`))}`);
  }

  if (piece.type === 'p' && !captured) {
    if (CENTRE.has(to) && phase === 'opening') does.push('takes space in the centre');
    else if (attacks(after, to).some((t) => CENTRE.has(t)) && phase === 'opening' && !CENTRE.has(to) && fileOf(to) > 1 && fileOf(to) < 6) does.push('supports the centre');
    if (isPassed(after, to, me) && phase === 'endgame') does.push(relRank(to, me) >= 5 ? `pushes the passed pawn closer to promotion` : 'advances a passed pawn');
    const k = kingSquare(after, me);
    if (relRank(k, me) === 0 && Math.abs(fileOf(k) - fileOf(to)) <= 1 && fileOf(k) !== 4 && relRank(to, me) === 2 && (fileOf(to) === 7 || fileOf(to) === 0)) does.push('gives the king an escape square');
  }
  if (piece.type === 'p' && captured && isPassed(after, to, me) && !isPassed(sq, from, me)) does.push('creates a passed pawn');

  const home = relRank(from, me) === 0 && (piece.type === 'n' || piece.type === 'b');
  if (home && phase === 'opening') {
    const fianchetto = piece.type === 'b' && relRank(to, me) === 1 && (fileOf(to) === 1 || fileOf(to) === 6);
    does.push(fianchetto ? 'develops the bishop onto the long diagonal' : `develops the ${name}`);
  }
  if (piece.type === 'r') {
    const open = openFile(after, fileOf(to), me);
    if (open && fileOf(from) !== fileOf(to) && after.some((p) => p?.type === 'p')) does.push(`puts the rook on the ${open === 'open' ? 'open' : 'half-open'} ${file}-file`);
    if (relRank(to, me) === 6) does.push('reaches the seventh rank');
  }
  if (piece.type === 'n' && relRank(to, me) >= 3 && relRank(to, me) <= 5 && !captured) {
    const guarded = attackers(after, to, me).some((s) => after[s]!.type === 'p');
    let chased = false;
    for (let s = 0; s < 64; s++) {
      const p = after[s];
      if (p?.type === 'p' && p.color === foe && Math.abs(fileOf(s) - fileOf(to)) === 1 && relRank(s, me) > relRank(to, me)) chased = true;
    }
    if (guarded && !chased) does.push(`plants the knight on ${sqName(to)}, where no pawn can chase it away`);
  }
  if (piece.type === 'k' && !castles && phase === 'endgame') {
    const dist = (s: number) => Math.max(Math.abs(fileOf(s) - 3.5), Math.abs(rankOf(s) - 3.5));
    if (dist(to) < dist(from)) does.push('brings the king towards the centre, where it belongs in an endgame');
  }

  // ---- drawbacks
  const rights = me === 'w' ? /[KQ]/ : /[kq]/;
  const kingHome = relRank(kingSquare(sq, me), me) === 0 && fileOf(kingSquare(sq, me)) === 4;
  if (!castles && rights.test(pos.castling) && kingHome && piece.type === 'k' && phase !== 'endgame') flaws.push({ kind: 'castling', text: 'gives up the right to castle, so the king stays in the centre' });
  if (phase === 'opening' && !captured && !wasLoose && !inCheck(sq, me)) {
    const undeveloped = sq.filter((p, s) => p?.color === me && (p.type === 'n' || p.type === 'b') && relRank(s, me) === 0).length;
    if (piece.type === 'q' && undeveloped >= 3) flaws.push({ kind: 'earlyqueen', text: 'brings the queen out early, where it can be chased while the other pieces sleep' });
    else if (piece.type !== 'p' && piece.type !== 'k' && earlier.some((m) => m.slice(2, 4) === uci.slice(0, 2)) && undeveloped >= 2 && !hits.length) flaws.push({ kind: 'tempo', text: `moves the same ${name} again while ${undeveloped} minor pieces are still at home` });
  }
  if (piece.type === 'n' && (fileOf(to) === 0 || fileOf(to) === 7) && !captured && !hits.length) flaws.push({ kind: 'rim', text: 'puts the knight on the edge, where it controls few squares' });
  if ((piece.type === 'n' || piece.type === 'b') && relRank(to, me) === 0 && relRank(from, me) > 0 && !wasLoose) flaws.push({ kind: 'retreat', text: `sends the ${name} back to the first rank` });
  const k = kingSquare(sq, me);
  if (piece.type === 'p' && phase !== 'endgame' && relRank(k, me) === 0 && fileOf(k) !== 3 && fileOf(k) !== 4 && Math.abs(fileOf(from) - fileOf(k)) <= 1 && relRank(from, me) <= 2 && (relRank(to, me) >= 3 || fileOf(from) === 5 || fileOf(from) === 6)) flaws.push({ kind: 'kingshield', text: 'loosens the pawns in front of the king' });
  const a = islands(sq, me), b = islands(after, me);
  if (piece.type === 'p' && captured && b.doubled > a.doubled) flaws.push({ kind: 'pawns', text: `leaves doubled pawns on the ${file}-file` });
  else if (piece.type === 'p' && b.isolated > a.isolated && phase !== 'endgame') flaws.push({ kind: 'pawns', text: 'leaves an isolated pawn that no other pawn can protect' });

  if (!does.length) {
    const reach = (board: Squares, s: number) => attacks(board, s).filter((t) => board[t]?.color !== me).length;
    const gainSquares = piece.type !== 'p' && piece.type !== 'k' ? reach(after, to) - reach(sq, from) : 0;
    if (gainSquares >= 3) does.push(`makes the ${name} more active (it reaches ${reach(after, to)} squares instead of ${reach(sq, from)})`);
    else if (piece.type === 'p') does.push(relRank(to, me) >= 4 ? 'gains space' : `makes a quiet pawn move on the ${file}-file`);
    else does.push(`repositions the ${name}`);
  }
  return { does, flaws };
}

/** Net material a move offers on purpose: what the opponent could win by accepting it. */
export function sacrifice(fen: string, uci: string): { loss: number; square: number } {
  const { sq } = parseFen(fen);
  const { sq: after, captured, to } = applyUci(sq, uci);
  const me = sq[applyUci(sq, uci).from]!.color, foe = other(me);
  const won = captured ? VALUE[captured.type] : 0;
  const own = exchange(after, to, foe) - won;
  // A promoted pawn that gets taken only cost a pawn.
  let best = { loss: after[to]!.type === 'p' || uci.length > 4 ? 0 : own, square: to };
  const before = loosePieces(sq, me);
  for (const l of loosePieces(after, me)) {
    if (l.square === to || l.piece.type === 'p') continue;
    const old = before.find((b) => b.square === l.square)?.loss ?? 0;
    if (l.loss - won > best.loss && l.loss > old) best = { loss: l.loss - won, square: l.square };
  }
  return best;
}
