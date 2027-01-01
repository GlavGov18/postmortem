import { Chess } from 'chess.js';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Color } from '../lib/board.ts';
import { CLASSES, type MoveClass } from '../lib/review.ts';

export type Arrow = { uci: string; kind: 'best' | 'threat' | 'played' | 'hint' };
export interface BoardProps {
  fen: string;
  flipped?: boolean;
  lastMove?: string;
  /** Which side the person may move now. */
  movable?: Color | 'both' | null;
  /** Return false to refuse the move; the piece goes back. */
  onMove?: (uci: string) => boolean | void;
  arrows?: Arrow[];
  circles?: string[];
  badge?: { square: string; cls: MoveClass } | null;
  /** Allow queuing a move during the opponent's turn. */
  premove?: Color | null;
}

export const INK_ON = new Set<MoveClass>(['inaccuracy']);

function badgeSvg(cls: MoveClass) {
  const ink = INK_ON.has(cls) ? '#16292b' : '#fff';
  const size = CLASSES[cls].glyph.length > 1 ? 26 : 30;
  return `<g transform="translate(86,14)"><circle r="23" fill="var(--c-${cls})" stroke="#fff" stroke-width="2.500"/><text text-anchor="middle" dy=".35em" font-size="${size}" font-weight="800" font-family="Archivo Variable, sans-serif" fill="${ink}">${CLASSES[cls].glyph}</text></g>`;
}

export function Board({ fen, flipped, lastMove, movable = null, onMove, arrows, circles, badge, premove }: BoardProps) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const [nonce, setNonce] = useState(0);
  const [promo, setPromo] = useState<{ from: string; to: string } | null>(null);
  const handler = useRef<(from: string, to: string) => void>(() => {});

  const info = useMemo(() => {
    const chess = new Chess(fen);
    const dests = new Map<Key, Key[]>(), promos = new Set<string>();
    for (const m of chess.moves({ verbose: true })) {
      if (!dests.has(m.from)) dests.set(m.from, []);
      dests.get(m.from)!.push(m.to);
      if (m.promotion) promos.add(m.from + m.to);
    }
    return { turn: chess.turn() as Color, check: chess.inCheck(), dests, promos };
  }, [fen]);

  const submit = (uci: string) => { if (onMove?.(uci) === false) setNonce((n) => n + 1); };
  handler.current = (from, to) => { if (info.promos.has(from + to)) setPromo({ from, to }); else submit(from + to); };

  useEffect(() => {
    const cg = Chessground(host.current!, {
      animation: { enabled: !matchMedia('(prefers-reduced-motion: reduce)').matches, duration: 170 },
      highlight: { lastMove: true, check: true },
      movable: { free: false, showDests: true, events: { after: (a, b) => handler.current(a, b) } },
      draggable: { showGhost: true },
      drawable: {
        brushes: {
          green: { key: 'g', color: '#2c8a4b', opacity: 0.9, lineWidth: 11 }, red: { key: 'r', color: '#d13a2c', opacity: 0.85, lineWidth: 10 },
          blue: { key: 'b', color: '#2f6fd0', opacity: 0.85, lineWidth: 10 }, yellow: { key: 'y', color: '#e0a81c', opacity: 0.95, lineWidth: 10 },
        },
      },
    });
    api.current = cg;
    return () => cg.destroy();
  }, []);

  useEffect(() => {
    const color = (c: Color) => (c === 'w' ? 'white' : 'black');
    const mine = movable === 'both' || movable === info.turn;
    api.current!.set({
      fen, orientation: flipped ? 'black' : 'white', turnColor: color(info.turn), check: info.check,
      lastMove: lastMove ? [lastMove.slice(0, 2) as Key, lastMove.slice(2, 4) as Key] : undefined,
      movable: { color: movable === 'both' ? color(info.turn) : premove ? color(premove) : movable ? color(movable) : undefined, dests: mine ? info.dests : new Map() },
      premovable: { enabled: !!premove },
      draggable: { enabled: !!movable || !!premove }, selectable: { enabled: !!movable || !!premove },
    });
    if (mine && premove) api.current!.playPremove();
  }, [fen, flipped, lastMove, movable, premove, info, nonce]);

  useEffect(() => {
    const brush = { best: 'green', threat: 'red', played: 'yellow', hint: 'blue' } as const;
    const shapes: DrawShape[] = [
      ...(arrows ?? []).map((a) => ({ orig: a.uci.slice(0, 2) as Key, dest: a.uci.slice(2, 4) as Key, brush: brush[a.kind] })),
      ...(circles ?? []).map((s) => ({ orig: s as Key, brush: 'blue' })),
      ...(badge ? [{ orig: badge.square as Key, customSvg: { html: badgeSvg(badge.cls), center: 'orig' as const } }] : []),
    ];
    api.current!.setAutoShapes(shapes);
  }, [arrows, circles, badge, flipped]);

  useEffect(() => setPromo(null), [fen]);

  const file = promo ? promo.to.charCodeAt(0) - 97 : 0;
  return (
    <div className="board">
      <div ref={host} className="cg-host" />
      {promo && (
        <div className="promo" onClick={() => { setPromo(null); setNonce((n) => n + 1); }}>
          <div className="promo-pick" role="group" aria-label="Promote to" style={{ left: `${(flipped ? 7 - file : file) * 12.5}%`, [(promo.to[1] === '8') !== !!flipped ? 'top' : 'bottom']: 0 }}>
            {(['q', 'n', 'r', 'b'] as const).map((p) => (
              <button key={p} aria-label={{ q: 'Queen', n: 'Knight', r: 'Rook', b: 'Bishop' }[p]} onClick={(e) => { e.stopPropagation(); setPromo(null); submit(promo.from + promo.to + p); }}>
                <PieceIcon type={p} color={promo.to[1] === '8' ? 'w' : 'b'} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const ROLE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const;
/** Reuses the board's own piece artwork. */
export const PieceIcon = ({ type, color }: { type: keyof typeof ROLE; color: Color }) => (
  <span className="cg-wrap piece-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<piece class="${ROLE[type]} ${color === 'w' ? 'white' : 'black'}"></piece>` }} />
);
