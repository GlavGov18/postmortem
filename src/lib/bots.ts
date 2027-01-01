// The opponents. Below ~2200 a bot is one parametric "human-like" player whose
// single skill number is calibrated against Stockfish's own rated levels (see
// scripts/calibrate.ts). Above that Stockfish limits its own strength.
import { Chess, type Move } from 'chess.js';
import type { Engine } from './engine.ts';
import { valueFor } from './engine.ts';
import { applyUci, attackers, exchange, fileOf, parseFen, rankOf, relRank, sqIndex, VALUE, other, type Color } from './board.ts';
import { CALIBRATION } from './calibration.ts';

export type Tier = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export interface Bot { id: string; name: string; elo: number; tier: Tier; blurb: string; white: string[]; black: string[] }

/** Opening repertoires: space-separated SAN lines the bot is happy to follow. */
const R = {
  italian: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3', scotch: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4', ruy: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3',
  london: 'd4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2', queens: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3', slav: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4',
  openSic: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', alapin: 'e4 c5 c3 Nf6 e5 Nd5 d4', french: 'e4 e6 d4 d5 Nc3 Nf6 Bg5', advFrench: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3',
  caro: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6', advCaro: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6', scandi: 'e4 d5 exd5 Qxd5 Nc3 Qa5', kid: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O',
  nimzo: 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5', english: 'c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5', reti: 'Nf3 d5 g3 Nf6 Bg2 e6 O-O', petrov: 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4',
  kingsG: 'e4 e5 f4 exf4 Nf3 g5', wayward: 'e4 e5 Qh5 Nc6 Bc4 g6 Qf3', vienna: 'e4 e5 Nc3 Nf6 f4 d5',
};

export const BOTS: Bot[] = [
  { id: 'pip', name: 'Pip', elo: 300, tier: 'p', blurb: 'Learned the rules last week. Leaves pieces where you can take them.', white: [R.wayward], black: [] },
  { id: 'dot', name: 'Dot', elo: 500, tier: 'p', blurb: 'Loves giving checks. Often forgets to look at your reply.', white: [R.wayward, R.italian], black: [] },
  { id: 'bram', name: 'Bram', elo: 700, tier: 'p', blurb: 'Sees simple captures, misses most two-move ideas.', white: [R.italian], black: [R.scandi] },
  { id: 'juno', name: 'Juno', elo: 900, tier: 'n', blurb: 'Develops sensibly, then overlooks a fork.', white: [R.italian, R.scotch], black: [R.scandi, R.petrov] },
  { id: 'otto', name: 'Otto', elo: 1100, tier: 'n', blurb: 'Plays the London every game and waits for your mistake.', white: [R.london], black: [R.caro, R.slav] },
  { id: 'mira', name: 'Mira', elo: 1300, tier: 'n', blurb: 'Attacks early. Punishes a king left in the centre.', white: [R.kingsG, R.vienna], black: [R.openSic, R.kid] },
  { id: 'cass', name: 'Cass', elo: 1500, tier: 'b', blurb: 'Solid club player. You need a plan as well as tactics.', white: [R.ruy, R.italian, R.alapin], black: [R.french, R.slav] },
  { id: 'ilya', name: 'Ilya', elo: 1700, tier: 'b', blurb: 'Rarely drops a piece. Squeezes small advantages.', white: [R.queens, R.advCaro, R.english], black: [R.caro, R.nimzo] },
  { id: 'vera', name: 'Vera', elo: 1900, tier: 'r', blurb: 'Sharp openings and good calculation three moves deep.', white: [R.openSic, R.ruy, R.advFrench], black: [R.openSic, R.kid] },
  { id: 'soren', name: 'Soren', elo: 2100, tier: 'r', blurb: 'Expert level. One loose move is usually enough to lose.', white: [R.queens, R.ruy, R.reti], black: [R.nimzo, R.caro] },
  { id: 'nadia', name: 'Nadia', elo: 2400, tier: 'q', blurb: 'Master strength. Converts almost any advantage.', white: [R.ruy, R.english, R.queens], black: [R.nimzo, R.openSic] },
  { id: 'anselm', name: 'Anselm', elo: 2800, tier: 'q', blurb: 'Grandmaster strength and no bad days.', white: [R.ruy, R.reti, R.queens], black: [R.petrov, R.nimzo] },
  { id: 'stockfish', name: 'Stockfish', elo: 3200, tier: 'k', blurb: 'The engine with no handicap. Nobody beats it, but it is a good teacher.', white: [], black: [] },
];

export const MIN_ELO = 250;
export const MAX_ELO = 3200;
/** Above this, Stockfish's own limiter takes over from the human-like model. */
export const HUMANLIKE_MAX = 2200;

export function customBot(elo: number): Bot {
  const near = BOTS.reduce((a, b) => (Math.abs(b.elo - elo) < Math.abs(a.elo - elo) ? b : a));
  return { ...near, id: `custom-${elo}`, name: `Custom ${elo}`, elo, blurb: 'Set to exactly the strength you choose.' };
}

// ---------------------------------------------------------------- the human-like model

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));

/** What a skill of 0..1 means in practice. */
export function habits(skill: number) {
  return {
    /** How many plies ahead it really looks. */
    depth: lerp(1, 8, skill ** 1.7),
    /** Chance of judging the whole turn by what it can capture, ignoring your threats. */
    tunnel: 0.9 * (1 - skill) ** 1.9,
    /** Chance, per candidate move, of not noticing your reply to it. */
    overlook: 0.7 * (1 - skill) ** 1.5,
    /** How much of that blindness survives when the danger is plain: a piece placed where it is simply taken, or mate in one. */
    careless: lerp(0.9, 0.01, skill ** 0.55),
    /** Randomness between moves it thinks are close, in centipawns. */
    spread: 9 + 260 * (1 - skill) ** 2.2,
  };
}

export function skillFor(elo: number): number {
  const t = CALIBRATION;
  if (elo <= t[0][1]) return t[0][0];
  for (let i = 1; i < t.length; i++) {
    const [s0, e0] = t[i - 1], [s1, e1] = t[i];
    if (elo <= e1) return s0 + ((elo - e0) / (e1 - e0)) * (s1 - s0);
  }
  return t[t.length - 1][0];
}

/** How good a move looks at first glance: what it takes, plus habits every beginner has. */
function glance(m: Move, before: ReturnType<typeof parseFen>, history: number): number {
  const color = m.color as Color;
  const to = sqIndex(m.to), from = sqIndex(m.from);
  let v = 0;
  if (m.captured) v += VALUE[m.captured] * 100;
  if (m.promotion) v += (VALUE[m.promotion] - 1) * 100;
  if (m.san.includes('#')) v += 100_000;
  else if (m.san.includes('+')) v += 35;
  if (m.isKingsideCastle() || m.isQueensideCastle()) v += 60;
  const centre = 3.5 - Math.max(Math.abs(fileOf(to) - 3.5), Math.abs(rankOf(to) - 3.5));
  v += centre * 8;
  if (history < 24) {
    if ((m.piece === 'n' || m.piece === 'b') && relRank(from, color) === 0) v += 35;
    if (m.piece === 'k' && !m.san.startsWith('O')) v -= 45;
    if (m.piece === 'r') v -= 25;
    if (m.piece === 'p' && (fileOf(to) === 0 || fileOf(to) === 7)) v -= 18;
  }
  // Even beginners usually see that a pawn can take the piece they are about to place.
  if (m.piece !== 'p' && attackers(before.sq, to, other(color)).some((s) => before.sq[s]!.type === 'p')) v -= 60;
  return v;
}

export interface BotContext { rng?: () => number; repertoire?: string[] }

function bookMove(chess: Chess, lines: string[], rng: () => number): string | null {
  const played = chess.history();
  const options = lines.map((l) => l.split(' ')).filter((l) => l.length > played.length && played.every((m, i) => l[i] === m));
  if (!options.length) return null;
  const san = options[Math.floor(rng() * options.length)][played.length];
  const move = chess.moves({ verbose: true }).find((m) => m.san === san);
  return move ? move.lan : null;
}

/** Picks a move (UCI) for a given skill on the calibrated scale. */
export async function humanMove(engine: Engine, chess: Chess, skill: number, rng: () => number = Math.random): Promise<string | null> {
  const moves = chess.moves({ verbose: true });
  if (!moves.length) return null;
  if (moves.length === 1) return moves[0].lan;
  const h = habits(skill);
  const fen = chess.fen();
  const color = chess.turn();
  // Anyone past the beginner stage knows how to mate a bare king with a queen or rook.
  const mopUp = skill > 0.4 && !/[pnbrq]/.test(color === 'w' ? fen.split(' ')[0] : fen.split(' ')[0].replace(/[a-zA-Z]/g, (c) => (c < 'a' ? c.toLowerCase() : c.toUpperCase())));
  const depth = Math.max(mopUp ? 9 : 1, Math.floor(h.depth) + (rng() < h.depth % 1 ? 1 : 0));
  // Strong players do not weigh every legal move; skipping the hopeless ones is also much faster.
  const width = Math.min(moves.length, Math.round(lerp(60, 10, (skill - 0.3) / 0.5)));
  const result = await engine.search({ fen, depth, multipv: width });
  if (!result?.lines.length) return result?.best ?? moves[0].lan;

  const seen = new Map(result.lines.map((l) => [l.pv[0], Math.max(-2500, Math.min(2500, valueFor(l, color)))]));
  const top = Math.max(...seen.values());
  const before = parseFen(fen);
  const ply = before.fullmove * 2;
  const tunnel = !mopUp && rng() < h.tunnel;
  // Attention is a property of the turn, not of each move: one roll decides whether plain dangers
  // are seen at all. The bigger the piece, the harder it is to miss that it can just be taken.
  const attention = rng();
  const missesSmall = attention < h.careless, missesBig = attention < h.careless * 0.15;
  // First-glance scores are relative to standing still, which costs nothing if you see no threat.
  const calm = top - 40;
  const perceived = moves.map((m) => {
    const real = seen.get(m.lan) ?? top - 400;
    const naive = calm + glance(m, before, ply);
    const step = applyUci(before.sq, m.lan);
    const dropped = exchange(step.sq, step.to, other(color)) - (step.captured ? VALUE[step.captured.type] : 0);
    const plain = real <= -2400 || dropped > 0;
    const hidden = !plain || (dropped >= 4 || real <= -2400 ? missesBig : missesSmall);
    const blind = hidden && (tunnel || rng() < h.overlook);
    return { uci: m.lan, v: blind ? naive : real + Math.min(40, glance(m, before, ply) * 0.1) };
  });
  const best = Math.max(...perceived.map((p) => p.v));
  // The further behind, the less any player distinguishes between moves.
  const spread = mopUp ? 8 : h.spread * (1 + (top > 0 ? Math.min(0.5, top / 1200) : Math.min(2, -top / 600)));
  const weights = perceived.map((p) => Math.exp((p.v - best) / spread));
  let pick = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) if ((pick -= weights[i]) <= 0) return perceived[i].uci;
  return perceived[0].uci;
}

/** Stockfish picks its handicapped move at depth 1 + level, so searching deeper changes nothing. */
export function uciEloDepth(elo: number): number {
  const e = (elo - 1320) / (3190 - 1320);
  const level = Math.max(0, Math.min(19, ((37.2473 * e - 40.8525) * e + 22.2943) * e - 0.311438));
  return 2 + Math.floor(level);
}

export async function botMove(engine: Engine, chess: Chess, bot: Bot, ctx: BotContext = {}): Promise<string | null> {
  const rng = ctx.rng ?? Math.random;
  const book = bookMove(chess, chess.turn() === 'w' ? bot.white : bot.black, rng);
  // Weak players drift out of their opening early.
  if (book && rng() < lerp(0.72, 0.99, (bot.elo - 300) / 1500)) return book;
  if (bot.elo <= HUMANLIKE_MAX) return humanMove(engine, chess, skillFor(bot.elo), rng);
  if (bot.elo >= 3190) return (await engine.search({ fen: chess.fen(), depth: 24, movetime: 1500 }))?.best ?? null;
  return (await engine.search({ fen: chess.fen(), uciElo: bot.elo, depth: uciEloDepth(bot.elo), movetime: 4000 }))?.best ?? null;
}
