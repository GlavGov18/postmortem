// Full dissection of a finished game: engine pass, then move-by-move explanations
// for both sides. The engine pass is stored; everything else is derived from it.
import { Chess, DEFAULT_POSITION, type Move } from 'chess.js';
import { applyUci, captureValue, legalAttackers, NAME, other, VALUE, parseFen, passTurn, phaseOf, sqIndex, sqName, type Color, type Phase } from './board.ts';
import { winFor, formatScore, type EnginePool, type Line, type Score } from './engine.ts';
import { describeMove, sacrifice, type Flaw } from './describe.ts';
import { openingAt, type Opening } from './openings.ts';
import { findTactic, joinAnd, numberedLine, toSan, type Motif, type Tactic } from './tactics.ts';

export type MoveClass = 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book' | 'forced' | 'inaccuracy' | 'miss' | 'mistake' | 'blunder';

export const CLASSES: Record<MoveClass, { label: string; glyph: string; about: string }> = {
  brilliant: { label: 'Brilliant', glyph: '!!', about: 'A sound sacrifice that is also the best move' },
  great: { label: 'Great', glyph: '!', about: 'The only move that keeps the advantage or holds the game' },
  best: { label: 'Best', glyph: '★', about: "The engine's first choice" },
  excellent: { label: 'Excellent', glyph: '✓', about: 'Practically as good as the best move' },
  good: { label: 'Good', glyph: '·', about: 'Fine, with something slightly better available' },
  book: { label: 'Book', glyph: '≡', about: 'A known opening move' },
  forced: { label: 'Forced', glyph: '→', about: 'The only legal move' },
  inaccuracy: { label: 'Inaccuracy', glyph: '?!', about: 'Gives away part of the advantage' },
  miss: { label: 'Miss', glyph: '✕', about: 'Lets the opponent off the hook after their mistake' },
  mistake: { label: 'Mistake', glyph: '?', about: 'Clearly worsens the position' },
  blunder: { label: 'Blunder', glyph: '??', about: 'Loses decisive material or the game' },
};
export const CLASS_ORDER = Object.keys(CLASSES) as MoveClass[];
export const isError = (c: MoveClass) => c === 'inaccuracy' || c === 'miss' || c === 'mistake' || c === 'blunder';

/** What the engine said about one position. `over` marks finished games. */
export interface PositionInfo { lines: Line[]; threat: Line | null; over?: 'w' | 'b' | 'draw' }
export interface Analysis { depth: number; positions: PositionInfo[] }

export interface MoveReview {
  ply: number;
  color: Color;
  uci: string;
  san: string;
  label: string;
  before: string;
  after: string;
  cls: MoveClass;
  /** White's point of view, after the move. */
  score: Score;
  scoreText: string;
  win: number;
  /** Winning chances this move gave up, in percentage points. */
  loss: number;
  accuracy: number;
  phase: Phase;
  opening: Opening | null;
  best: { uci: string; san: string; score: Score } | null;
  /** Other moves within a whisker of the best, including it. */
  acceptable: string[];
  /** What the move does. */
  does: string;
  /** Why it is a mistake, or why it is strong. */
  why: string | null;
  /** What should have been played and what that achieves. */
  better: string | null;
  /** What the move threatens next. */
  threatens: string | null;
  /** The punishing line, or the main line for good moves. */
  line: string | null;
  refutation: string | null;
  threatMove: string | null;
  motif: Motif | Flaw['kind'] | 'ignoredthreat' | 'missedmate' | null;
  missedWin: boolean;
}

export interface SideSummary {
  accuracy: number;
  counts: Record<MoveClass, number>;
  phases: Record<Phase, number | null>;
  avgLoss: number;
  moves: number;
}
export interface Lesson { title: string; detail: string; plies: number[] }
export interface Review {
  moves: MoveReview[];
  white: SideSummary;
  black: SideSummary;
  opening: Opening | null;
  bookPlies: number;
  turning: number[];
  lessons: { w: Lesson[]; b: Lesson[] };
  story: string;
}

/** Each position stops at the depth or the node budget, whichever comes first. */
export const LEVELS = {
  quick: { depth: 12, nodes: 150_000 },
  standard: { depth: 16, nodes: 600_000 },
  deep: { depth: 20, nodes: 3_000_000 },
} as const;
export type Level = keyof typeof LEVELS;

// ---------------------------------------------------------------- engine pass

export async function analyse(pool: EnginePool, startFen: string, moves: string[], level: Level, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<Analysis | null> {
  const { depth, nodes } = LEVELS[level];
  const chess = new Chess(startFen);
  const fens = [chess.fen()];
  for (const m of moves) { chess.move(m); fens.push(chess.fen()); }
  let done = 0;
  const total = fens.length;
  const positions = await Promise.all(fens.map(async (fen, i): Promise<PositionInfo> => {
    const here = new Chess(fen);
    let info: PositionInfo;
    if (here.isCheckmate()) info = { lines: [], threat: null, over: other(here.turn() as Color) };
    else if (here.isStalemate() || here.isInsufficientMaterial()) info = { lines: [], threat: null, over: 'draw' };
    else {
      const passed = i > 0 ? passTurn(fen) : null;
      const [main, threat] = await Promise.all([
        pool.run({ fen, depth, nodes, multipv: 3 }),
        passed ? pool.run({ fen: passed, depth: 11, nodes: 60_000 }) : null,
      ]);
      const trim = (l: Line): Line => ({ ...l, pv: l.pv.slice(0, 12) });
      info = { lines: (main?.lines ?? []).map(trim), threat: threat?.lines[0] ? trim(threat.lines[0]) : null };
    }
    if (!signal?.aborted) onProgress?.(++done, total);
    return info;
  }));
  return signal?.aborted ? null : { depth, positions };
}

// ---------------------------------------------------------------- scoring

export function scoreOf(p: PositionInfo): Score {
  if (p.over) return p.over === 'draw' ? { cp: 0, mate: null } : { cp: null, mate: p.over === 'w' ? 1 : -1 };
  return p.lines[0] ? { cp: p.lines[0].cp, mate: p.lines[0].mate } : { cp: 0, mate: null };
}

/** Lichess's published accuracy curve: 100 for no loss, falling fast. */
export const moveAccuracy = (loss: number) => Math.max(0, Math.min(100, 103.1668100711649 * Math.exp(-0.04354415386753951 * loss) - 3.166924740191411 + (loss > 0 ? 1 : 0)));

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a: number[]) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };

/** Pulls the average towards the worst moves. The floor keeps one disaster from erasing the rest. */
const harmonic = (a: number[]) => a.length / a.reduce((t, x) => t + 1 / Math.max(x, 10), 0);

/** Volatility-weighted and harmonic means averaged, so one blunder hurts and quiet moves do not inflate. */
function gameAccuracy(moves: MoveReview[], wins: number[], color: Color, phase?: Phase): number {
  const size = Math.max(2, Math.min(8, Math.floor(moves.length / 10)));
  const mine = moves.filter((m) => m.color === color && (!phase || m.phase === phase));
  if (!mine.length) return 0;
  const weight = (i: number) => { const s = Math.max(0, Math.min(i - size + 2, wins.length - size)); return Math.max(0.5, Math.min(12, sd(wins.slice(s, s + size)))); };
  const ws = mine.map((m) => weight(m.ply));
  const weighted = mine.reduce((t, m, i) => t + m.accuracy * ws[i], 0) / ws.reduce((a, b) => a + b, 0);
  return (weighted + harmonic(mine.map((m) => m.accuracy))) / 2;
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- one move

/** Reviews a single move, for the live coach. */
export function reviewOne(fen: string, uci: string, info: PositionInfo, next: PositionInfo, rest: { ply?: number; previousCapture?: string; earlier?: string[]; prevLoss?: number } = {}): MoveReview {
  const move = new Chess(fen).move(uci);
  return reviewMove({ fen, move, ply: rest.ply ?? 0, info, next, previous: rest.previousCapture, earlier: rest.earlier ?? [], prevLoss: rest.prevLoss ?? 0 });
}

/** Result marker for a finished position, or undefined while play goes on. */
export function overState(fen: string): PositionInfo['over'] {
  const c = new Chess(fen);
  return c.isCheckmate() ? other(c.turn() as Color) : c.isStalemate() || c.isInsufficientMaterial() ? 'draw' : undefined;
}

interface Ctx { fen: string; move: Move; ply: number; info: PositionInfo; next: PositionInfo; previous?: string; earlier: string[]; prevLoss: number }

function reviewMove(c: Ctx): MoveReview {
  const { fen, move, info, next } = c;
  const color = move.color as Color, foe = other(color);
  const uci = move.lan, after = move.after;
  const best = info.lines[0];
  const scoreBefore = scoreOf(info), score = scoreOf(next);
  const isBest = !best || best.pv[0] === uci;
  const winBest = winFor(scoreBefore, color), winAfter = winFor(score, color);
  let loss = isBest ? 0 : Math.max(0, winBest - winAfter);
  const legal = new Chess(fen).moves().length;
  const opening = openingAt(after);
  const described = describeMove(fen, uci, c.previous, c.earlier);

  const mateFor = (s: Score, side: Color) => (s.mate !== null && s.mate !== 0 && (s.mate > 0) === (side === 'w') ? Math.abs(s.mate) : null);
  const hadMate = mateFor(scoreBefore, color), hasMate = next.over === color ? 1 : mateFor(score, color);
  const getsMated = next.over === foe ? null : mateFor(score, foe);
  const wasMated = mateFor(scoreBefore, foe);

  // ---- classify
  const second = info.lines[1];
  const gap = second ? winBest - winFor(second, color) : 0;
  const recapture = !!c.previous && !!move.captured && c.previous.slice(2, 4) === move.to;
  const target = move.captured ? sqIndex(move.to) : -1;
  const freebie = target >= 0 && !!parseFen(fen).sq[target] && captureValue(parseFen(fen).sq, sqIndex(move.from), target) > 0;
  const sac = sacrifice(fen, uci);
  let cls: MoveClass;
  if (legal === 1) cls = 'forced';
  else if (opening && loss < 12) cls = 'book';
  else if (loss < 2 && sac.loss >= 2 && winAfter >= 50 && !recapture && (second ? winFor(second, color) : 0) < 96 && next.over !== color) cls = 'brilliant';
  else if (isBest && gap >= 12 && !recapture && !freebie && legal > 3 && winAfter > 25 && next.over !== color) cls = 'great';
  else if (isBest || loss < 0.3) cls = 'best';
  else if (loss < 2) cls = 'excellent';
  else if (loss < 5) cls = 'good';
  else if (c.prevLoss >= 10 && loss >= 8 && winAfter >= 40) cls = 'miss';
  else if (loss < 10) cls = 'inaccuracy';
  else if (loss < 20) cls = 'mistake';
  else cls = 'blunder';
  if (cls === 'book' || cls === 'forced') loss = cls === 'forced' ? 0 : loss;
  // Swapping a short forced mate for a slow win costs no winning chances, but is worth saying.
  const droppedMate = hadMate !== null && hasMate === null && next.over !== color;
  if (droppedMate && (cls === 'excellent' || cls === 'best' || cls === 'good')) cls = 'good';

  // ---- explain
  const reply = next.lines[0];
  const bestSan = best ? toSan(fen, best.pv, 1)[0] : undefined;
  const replySan = reply ? toSan(after, reply.pv, 1)[0] : undefined;
  const bestTactic = best && !isBest ? findTactic(fen, best.pv, best) : null;
  const punish = reply ? findTactic(after, reply.pv, reply) : null;
  const pass = passTurn(fen);
  const oldThreat = pass && info.threat ? findTactic(pass, info.threat.pv, info.threat) : null;
  const passAfter = next.over ? null : passTurn(after);
  const newThreat = passAfter && next.threat ? findTactic(passAfter, next.threat.pv, next.threat) : null;

  let why: string | null = null, motif: MoveReview['motif'] = null, missedWin = false, line: string | null = null, refutation: string | null = null;
  const bad = loss >= 5 && cls !== 'forced';
  const played = move.san.replace(/[+#]$/, '');
  const swing = bad ? ` ${verdict(winBest, winAfter)}` : '';

  if (bad && reply) {
    refutation = reply.pv[0];
    const punishPv = reply.pv;
    const replied = `${replySan}`;
    const to = sqIndex(move.to);
    if (hadMate !== null && hasMate === null && loss >= 5 && !(getsMated !== null)) {
      motif = 'missedmate'; missedWin = true;
      why = `Misses a forced checkmate in ${hadMate}.`;
    } else if (getsMated !== null && wasMated === null && punish) {
      motif = punish.motif === 'backrank' ? 'backrank' : 'mate';
      const seen = oldThreat?.mate ? 'Overlooks the mating threat: ' : 'Walks into a forced mate: ';
      why = `${seen}${replied} ${punish.text}.`;
    } else if (punish && punish.gain - (move.captured ? VALUE[move.captured] : 0) >= 1 && !(bestTactic && bestTactic.gain > punish.gain + 1 && winAfter > 45)) {
      const sameThreat = oldThreat && (oldThreat.key.slice(2, 4) === punish.key.slice(2, 4) || oldThreat.targets.some((t) => punish.targets.includes(t)));
      if (punish.targets.includes(to) && punish.motif === 'hanging') {
        motif = 'hanging';
        why = `Puts the ${NAME[(move.promotion ?? move.piece) as 'p']} on a square where it can be taken: ${replied} ${punish.text}.`;
      } else if (sameThreat) {
        motif = 'ignoredthreat';
        why = `Does nothing about the threat that was already on the board: ${replied} ${punish.text}.`;
      } else {
        motif = punish.motif;
        const guarded = punish.targets.find((t) => lostGuard(fen, uci, t));
        why = guarded !== undefined
          ? `The ${NAME[move.piece as 'p']} was protecting ${sqName(guarded)}. Now ${replied} ${punish.text}.`
          : `Allows ${replied}, which ${punish.text}.`;
      }
    } else if (bestTactic && (bestTactic.gain >= 1 || bestTactic.mate)) {
      motif = bestTactic.motif; missedWin = true;
      why = `Misses a chance: ${bestSan} ${bestTactic.text}.`;
    } else {
      const flaw = described.flaws[0];
      const replyDoes = describeMove(after, punishPv[0], move.captured ? uci : undefined).does[0];
      if (flaw) { motif = flaw.kind; why = `${upper(played)} ${flaw.text}. The best answer, ${replied}, ${replyDoes}.`; }
      else why = `${cls === 'inaccuracy' ? 'Not a disaster, but it lets' : 'Lets'} the opponent play ${replied}, which ${replyDoes}.`;
    }
    why += swing;
    line = numberedLine(after, punishPv, 6);
  } else if (cls === 'brilliant') {
    why = `Offers ${sac.square === sqIndex(move.to) ? `the ${NAME[move.piece as 'p']}` : `the ${NAME[parseFen(after).sq[sac.square]!.type]} on ${sqName(sac.square)}`}, and it works. ${acceptSac(after, sac.square, next, color) ?? 'Taking it does not help the opponent.'}`;
  } else if (cls === 'great' && second) {
    const alt = toSan(fen, second.pv, 1)[0];
    why = `The only strong move here. The next best, ${alt}, would have cost ${Math.round(gap)}% of the winning chances.`;
  } else if (droppedMate) {
    why = `Still winning, but there was a forced checkmate in ${hadMate}.`;
    motif = 'missedmate';
  }
  if (!line && reply && !next.over) line = numberedLine(after, reply.pv, 5);

  // The score is taken after the move, so a mate count does not include the move itself yet.
  const fromHere = score.mate !== null && hasMate !== null ? { cp: null, mate: score.mate + Math.sign(score.mate) } : score;
  const tactic = findTactic(fen, [uci, ...(reply?.pv ?? [])], fromHere);
  const concrete = tactic && !bad && tactic.motif !== 'material' && tactic.motif !== 'hanging' ? [tactic.text] : [];
  let does = next.over === color ? 'Checkmate.' : `${upper(joinAnd([...concrete, ...described.does.filter((d) => !(concrete.length && /^(attacks|gives check)/.test(d)))].slice(0, 3)))}.`;
  if (next.over === 'draw') does = 'Ends the game in a draw.';

  let better: string | null = null;
  if (best && !isBest && cls !== 'book' && cls !== 'forced' && loss >= 2 || (droppedMate && best && !isBest)) {
    const d = describeMove(fen, best!.pv[0], c.previous, c.earlier);
    const text = bestTactic ? bestTactic.text : joinAnd(d.does.slice(0, 2));
    better = `${bestSan} was better: it ${text}. (${numberedLine(fen, best!.pv, 5)})`;
  }

  let threatens: string | null = null;
  const justDropped = bad && punish?.motif === 'hanging' && punish.targets.includes(sqIndex(move.to));
  if (newThreat && (newThreat.gain >= 1 || newThreat.mate) && !next.over && !justDropped) {
    const already = oldOwnThreat(c, newThreat);
    const san = toSan(passAfter!, next.threat!.pv, 1)[0];
    threatens = `${already ? 'Still threatens' : 'Threatens'} ${san}, which ${newThreat.text}.`;
  }

  const acceptable = info.lines.filter((l) => winBest - winFor(l, color) < 2).map((l) => l.pv[0]);
  const n = fen.split(' ')[5];
  return {
    ply: c.ply, color, uci, san: move.san, label: `${n}${color === 'w' ? '.' : '...'}${move.san}`, before: fen, after, cls, score,
    scoreText: next.over ? (next.over === 'draw' ? '½–½' : next.over === 'w' ? '1–0' : '0–1') : formatScore(score),
    win: winFor(score, 'w'), loss, accuracy: moveAccuracy(loss), phase: phaseOf(fen), opening,
    best: best && bestSan ? { uci: best.pv[0], san: bestSan, score: { cp: best.cp, mate: best.mate } } : null,
    acceptable, does, why, better, threatens, line, refutation, threatMove: threatens ? newThreat!.key : null, motif, missedWin,
  };
}

/** Was the piece that moved away guarding this friendly-occupied square? */
function lostGuard(fen: string, uci: string, target: number): boolean {
  const { sq } = parseFen(fen);
  const { from, sq: after } = applyUci(sq, uci);
  const p = sq[target];
  if (!p || target === from || p.color !== sq[from]!.color) return false;
  const had = legalAttackers(mark(sq, target), target, p.color), has = legalAttackers(mark(after, target), target, p.color);
  return had.includes(from) && has.length < had.length;
}
/** Recolours the piece on a square so its defenders count as attackers. */
function mark(sq: ReturnType<typeof parseFen>['sq'], s: number) {
  const copy = sq.slice();
  copy[s] = { type: 'p', color: other(sq[s]!.color) };
  return copy;
}

function oldOwnThreat(c: Ctx, threat: Tactic): boolean {
  const best = c.info.lines.find((l) => l.pv[0] === threat.key);
  return !!best && !!applyUci(parseFen(c.fen).sq, threat.key).captured && c.move.lan !== threat.key;
}

function acceptSac(after: string, square: number, next: PositionInfo, me: Color): string | null {
  const take = next.lines.find((l) => l.pv[0].slice(2, 4) === sqName(square));
  if (!take || take.pv.length < 2) return null;
  const sans = toSan(after, take.pv, 2);
  const chess = new Chess(after);
  chess.move(take.pv[0]);
  const t = findTactic(chess.fen(), take.pv.slice(1), take);
  const win = Math.round(winFor(take, me));
  return t ? `If ${sans[0]}, then ${sans[1]} ${t.text}.` : `After ${sans[0]} ${sans[1]} the winning chances are still ${win}%.`;
}

function verdict(before: number, after: number): string {
  const word = (w: number) => (w >= 90 ? 'winning' : w >= 70 ? 'clearly better' : w >= 57 ? 'slightly better' : w > 43 ? 'equal' : w > 30 ? 'slightly worse' : w > 10 ? 'clearly worse' : 'losing');
  const a = word(before), b = word(after);
  return a === b ? `Winning chances drop from ${Math.round(before)}% to ${Math.round(after)}%.` : `The position goes from ${a} to ${b} (${Math.round(before)}% to ${Math.round(after)}%).`;
}

// ---------------------------------------------------------------- whole game

export function buildReview(moves: string[], analysis: Analysis, startFen = DEFAULT_POSITION): Review {
  const chess = new Chess(startFen);
  const out: MoveReview[] = [];
  let prevLoss = 0;
  /** Set only when the previous move captured, so a reply on that square is a recapture. */
  let lastCapture: string | undefined;
  moves.forEach((uci, i) => {
    const fen = chess.fen();
    const move = chess.move(uci);
    const earlier = moves.slice(0, i).filter((_, k) => (i - k) % 2 === 0);
    const r = reviewMove({ fen, move, ply: i, info: analysis.positions[i], next: analysis.positions[i + 1], previous: lastCapture, earlier, prevLoss });
    prevLoss = r.loss;
    lastCapture = move.captured ? uci : undefined;
    out.push(r);
  });
  // Once the game has left the named lines it does not come back to "book".
  let bookPlies = 0;
  for (const m of out) { if (!m.opening) break; bookPlies++; }
  for (const m of out.slice(bookPlies)) if (m.cls === 'book') m.cls = m.best?.uci === m.uci ? 'best' : m.loss < 2 ? 'excellent' : m.loss < 5 ? 'good' : m.loss < 10 ? 'inaccuracy' : 'mistake';

  const wins = [winFor(scoreOf(analysis.positions[0]), 'w'), ...out.map((m) => m.win)];
  const side = (color: Color): SideSummary => {
    const mine = out.filter((m) => m.color === color);
    const phase = (p: Phase) => (mine.some((m) => m.phase === p) ? gameAccuracy(out, wins, color, p) : null);
    return {
      accuracy: gameAccuracy(out, wins, color),
      counts: Object.fromEntries(CLASS_ORDER.map((c) => [c, mine.filter((m) => m.cls === c).length])) as Record<MoveClass, number>,
      phases: { opening: phase('opening'), middlegame: phase('middlegame'), endgame: phase('endgame') },
      avgLoss: mine.length ? mean(mine.map((m) => m.loss)) : 0,
      moves: mine.length,
    };
  };
  const turning = out.filter((m) => m.loss >= 12 && m.cls !== 'forced').sort((a, b) => b.loss - a.loss).slice(0, 5).map((m) => m.ply).sort((a, b) => a - b);
  const opening = [...out].reverse().find((m) => m.opening && m.ply < 30)?.opening ?? null;
  return { moves: out, white: side('w'), black: side('b'), opening, bookPlies, turning, lessons: { w: lessons(out, 'w'), b: lessons(out, 'b') }, story: story(out, opening) };
}

const LESSONS: { test: (m: MoveReview) => boolean; title: (n: number) => string; detail: string }[] = [
  { test: (m) => m.motif === 'ignoredthreat', title: (n) => `Missed the opponent's threat ${times(n)}`, detail: 'After every opponent move, ask "what does that attack now?" before looking at your own plans.' },
  { test: (m) => m.motif === 'hanging' && !m.missedWin, title: (n) => `Left material where it could be taken ${times(n)}`, detail: 'Before letting go of a piece, count attackers and defenders on the square it lands on, and check what it stopped protecting.' },
  { test: (m) => m.motif === 'missedmate', title: (n) => `Missed a forced checkmate ${times(n)}`, detail: 'When the enemy king is exposed, look at every check first, then every capture.' },
  { test: (m) => m.missedWin && m.motif === 'hanging', title: (n) => `Did not take free material ${times(n)}`, detail: 'Scan for undefended enemy pieces every turn. Loose pieces are the most common gift at club level.' },
  { test: (m) => m.missedWin && m.motif !== 'hanging' && m.motif !== 'missedmate', title: (n) => `Missed a winning tactic ${times(n)}`, detail: 'Look for forcing moves in this order: checks, captures, attacks on the queen.' },
  { test: (m) => (m.motif === 'mate' || m.motif === 'backrank') && !m.missedWin, title: (n) => `Walked into a mating attack ${times(n)}`, detail: 'Keep a defender near the king and give it an escape square before starting something on the other side.' },
  { test: (m) => ['fork', 'pin', 'skewer', 'discovered', 'defender', 'trapped'].includes(m.motif ?? '') && !m.missedWin, title: (n) => `Allowed a tactic (fork, pin or similar) ${times(n)}`, detail: 'Two of your pieces on the same line, or a knight jump from a shared square, is the usual warning sign.' },
  { test: (m) => ['tempo', 'earlyqueen', 'castling', 'rim', 'retreat'].includes(m.motif ?? ''), title: (n) => `Lost time in development ${times(n)}`, detail: 'In the first ten moves: a new piece each move, castle, then attack.' },
  { test: (m) => m.motif === 'kingshield' || m.motif === 'pawns', title: (n) => `Weakened the pawn structure ${times(n)}`, detail: 'Pawns do not move backwards. Push the ones near your king only when you have to.' },
];
const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

function lessons(moves: MoveReview[], color: Color): Lesson[] {
  const mine = moves.filter((m) => m.color === color && m.loss >= 5 && m.cls !== 'book');
  return LESSONS.map((l) => { const hits = mine.filter(l.test); return { title: l.title(hits.length), detail: l.detail, plies: hits.map((m) => m.ply), cost: hits.reduce((t, m) => t + m.loss, 0) }; })
    .filter((l) => l.plies.length).sort((a, b) => b.cost - a.cost).slice(0, 3).map(({ title, detail, plies }) => ({ title, detail, plies }));
}

function story(moves: MoveReview[], opening: Opening | null): string {
  if (!moves.length) return 'No moves were played.';
  const parts: string[] = [];
  if (opening) parts.push(`The game opened with the ${opening.name}.`);
  const name = (c: Color) => (c === 'w' ? 'White' : 'Black');
  const worst = moves.filter((m) => m.loss >= 15 && m.cls !== 'forced').sort((a, b) => b.loss - a.loss)[0];
  // The last moment the eventual winner was not yet clearly ahead.
  const final = moves[moves.length - 1].win;
  const winner: Color | null = final >= 75 ? 'w' : final <= 25 ? 'b' : null;
  if (winner) {
    const ahead = (m: MoveReview) => (winner === 'w' ? m.win : 100 - m.win) >= 70;
    let k = moves.length - 1;
    while (k >= 0 && ahead(moves[k])) k--;
    const decisive = moves[k + 1];
    const flips = moves.filter((m, i) => i > 0 && Math.sign(Math.round((m.win - 50) / 20)) !== 0 && Math.sign(Math.round((m.win - 50) / 20)) === -Math.sign(Math.round((moves[i - 1].win - 50) / 20))).length;
    if (flips >= 2) parts.push(`The advantage changed hands ${flips} times.`);
    if (decisive) parts.push(decisive.color === winner ? `${name(winner)} took over for good with ${decisive.label}.` : `The decisive moment was ${decisive.label}: after it, ${name(winner)} stayed ahead to the end.`);
  } else parts.push('Neither side had a decisive advantage at the end.');
  if (worst && !parts.some((p) => p.includes(worst.label))) parts.push(`The biggest single slip was ${worst.label}, which cost ${name(worst.color)} ${Math.round(worst.loss)}% of the winning chances.`);
  return parts.join(' ');
}
