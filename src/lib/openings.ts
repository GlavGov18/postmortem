import { Chess } from 'chess.js';
import data from '../data/openings.json' with { type: 'json' };

const BOOK = data as Record<string, string>;
export interface Opening { eco: string; name: string }

export function openingAt(fen: string): Opening | null {
  const hit = BOOK[fen.split(' ').slice(0, 3).join(' ')];
  if (!hit) return null;
  const cut = hit.indexOf('|');
  return { eco: hit.slice(0, cut), name: hit.slice(cut + 1) };
}

/** How many named lines each opening family has: a fair stand-in for how important it is. */
const FAMILY = new Map<string, number>();
const family = (name: string) => name.split(/[:,]/)[0];
for (const v of Object.values(BOOK)) { const f = family(v.slice(4)); FAMILY.set(f, (FAMILY.get(f) ?? 0) + 1); }

/** Legal moves from here that lead to a named opening, main lines first. */
export function bookMoves(fen: string): { uci: string; san: string; opening: Opening }[] {
  const chess = new Chess(fen);
  return chess.moves({ verbose: true }).flatMap((m) => {
    const opening = openingAt(m.after);
    return opening ? [{ uci: m.lan, san: m.san, opening }] : [];
  }).sort((a, b) => FAMILY.get(family(b.opening.name))! - FAMILY.get(family(a.opening.name))!);
}
