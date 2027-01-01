import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Color } from '../lib/board.ts';
import { formatScore, winWhite, type Score } from '../lib/engine.ts';
import { play, trophies, type Ply } from '../lib/game.ts';
import { CLASSES, isError, type MoveClass, type MoveReview } from '../lib/review.ts';
import { INK_ON, PieceIcon } from './Board.tsx';

export const Badge = ({ cls, small }: { cls: MoveClass; small?: boolean }) => (
  <span className={`badge${small ? ' small' : ''}`} style={{ background: `var(--c-${cls})`, color: INK_ON.has(cls) ? 'var(--ink)' : '#fff' }} title={`${CLASSES[cls].label}: ${CLASSES[cls].about}`}>{CLASSES[cls].glyph}</span>
);

export function EvalBar({ score, flipped, over }: { score: Score | null; flipped?: boolean; over?: string }) {
  const win = over ? (over.startsWith('1') ? 100 : over.startsWith('0') ? 0 : 50) : score ? winWhite(score) : 50;
  const text = over ?? (score ? formatScore(score).replace(/^[+−]/, '') : '');
  const whiteAhead = win >= 50;
  return (
    <div className={`evalbar${flipped ? ' flipped' : ''}`} role="img" aria-label={score ? `Evaluation ${over ?? formatScore(score)}, White has ${Math.round(win)}% winning chances` : 'No evaluation yet'}>
      <div className="white" style={{ height: `${win}%` }} />
      <span className={whiteAhead ? 'on-white' : 'on-black'}>{text}</span>
    </div>
  );
}

const clockText = (ms: number) => {
  const s = Math.max(0, ms) / 1000;
  return s < 20 ? s.toFixed(1) : `${Math.floor(Math.ceil(s) / 60)}:${String(Math.ceil(s) % 60).padStart(2, '0')}`;
};
export function PlayerStrip({ name, detail, color, fen, startFen, clock, active }: { name: string; detail?: string; color: Color; fen: string; startFen?: string; clock?: number; active?: boolean }) {
  const { taken, lead } = trophies(fen, color, startFen);
  return (
    <div className="strip">
      <span className={`stone ${color}`} aria-label={color === 'w' ? 'White' : 'Black'} />
      <b>{name}</b>
      {detail && <span className="dim">{detail}</span>}
      <span className="taken">{taken.map((t, i) => <PieceIcon key={i} type={t} color={color === 'w' ? 'b' : 'w'} />)}{lead > 0 && <em>+{lead}</em>}</span>
      {clock !== undefined && <span className={`clock${active ? ' active' : ''}${clock < 20_000 ? ' low' : ''}`}>{clockText(clock)}</span>}
    </div>
  );
}

/** The ruled scoresheet. `current` is the index of the ply on the board, -1 for the start. */
export function Scoresheet({ plies, current, onPick, review, startFen }: { plies: Ply[]; current: number; onPick?: (i: number) => void; review?: MoveReview[]; startFen?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[aria-current]');
    if (el && box.current) {
      const top = el.offsetTop, view = box.current;
      if (top < view.scrollTop + 30 || top > view.scrollTop + view.clientHeight - 60) view.scrollTop = top - view.clientHeight / 2;
    } else if (box.current && current < 0) box.current.scrollTop = 0;
  }, [current, plies.length]);
  const parts = (startFen ?? '').split(' ');
  const offset = parts[1] === 'b' ? 1 : 0, first = Number(parts[5] ?? 1) || 1;
  const rows: (number | null)[][] = [];
  for (let i = -offset; i < plies.length; i += 2) rows.push([i < 0 ? null : i, i + 1 < plies.length ? i + 1 : null]);
  const cell = (i: number | null, k: number) => {
    if (i === null) return <span key={k} className="blank">{k === 0 ? '…' : ''}</span>;
    const r = review?.[i];
    return (
      <button key={k} aria-current={i === current || undefined} onClick={() => onPick?.(i)} disabled={!onPick}>
        <span>{plies[i].san}</span>
        {r && (isError(r.cls) || r.cls === 'brilliant' || r.cls === 'great') && <Badge cls={r.cls} small />}
        {r && <small>{r.scoreText}</small>}
      </button>
    );
  };
  return (
    <div className="sheet-moves" ref={box}>
      {!plies.length && <p className="empty">Moves will appear here.</p>}
      {rows.map((r, n) => <div className="row" key={n}><i>{first + n}</i>{r.map(cell)}</div>)}
    </div>
  );
}

/** A line of moves you can click through on the board. */
export function LineMoves({ fen, moves, max = 8, onShow, active }: { fen: string; moves: string[]; max?: number; onShow: (p: { fen: string; lastMove: string; upTo: string[] }) => void; active?: string }) {
  const out: ReactNode[] = [];
  let at = fen;
  for (const [i, uci] of moves.slice(0, max).entries()) {
    const p = play(at, uci);
    if (!p) break;
    const [, turn, , , , n] = at.split(' ');
    out.push(
      <button key={i} className={active === p.fen ? 'on' : ''} onClick={() => onShow({ fen: p.fen, lastMove: p.uci, upTo: moves.slice(0, i + 1) })}>
        {turn === 'w' ? <i>{n}.</i> : i === 0 ? <i>{n}…</i> : null}{p.san}
      </button>,
    );
    at = p.fen;
  }
  return <span className="line">{out}</span>;
}

/** Winning chances over the game: the light area is White's share. */
export function EvalGraph({ moves, current, onPick }: { moves: MoveReview[]; current: number; onPick: (ply: number) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(400);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(120, e.contentRect.width)));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  const H = 92, n = Math.max(1, moves.length);
  const x = (i: number) => ((i + 1) / n) * width, y = (w: number) => H - (w / 100) * H;
  const pts = [[0, y(50)], ...moves.map((m, i) => [x(i), y(m.win)])];
  const path = pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' L');
  const pick = (e: { clientX: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(0, Math.min(moves.length - 1, Math.round(((e.clientX - r.left) / r.width) * n) - 1));
  };
  const h = hover !== null ? moves[hover] : null;
  return (
    <div className="graph">
      <svg ref={ref} height={H} role="img" aria-label="White's winning chances after each move" onPointerMove={(e) => setHover(pick(e))} onPointerLeave={() => setHover(null)} onClick={(e) => onPick(pick(e))}>
        <rect width={width} height={H} className="g-black" />
        <path d={`M${path} L${width},${H} L0,${H} Z`} className="g-white" />
        <line x1={0} x2={width} y1={H / 2} y2={H / 2} className="g-mid" />
        {current >= 0 && moves[current] && <line x1={x(current)} x2={x(current)} y1={0} y2={H} className="g-now" />}
        {h && hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="g-hover" />}
        {moves.map((m, i) => (m.loss >= 10 && isError(m.cls)) || m.cls === 'brilliant' ? <circle key={i} cx={Math.min(width - 5, x(i))} cy={Math.max(5, Math.min(H - 5, y(m.win)))} r={4.5} style={{ fill: `var(--c-${m.cls})` }} className="g-dot" /> : null)}
      </svg>
      {h && hover !== null && (
        <div className="tip" style={{ left: `clamp(70px, ${(x(hover) / width) * 100}%, calc(100% - 70px))` }}>
          <b>{h.label}</b> {h.scoreText}<br />{CLASSES[h.cls].label}, White {Math.round(h.win)}%
        </div>
      )}
    </div>
  );
}

export function NavButtons({ current, last, onPick }: { current: number; last: number; onPick: (i: number) => void }) {
  const b = (label: string, to: number, glyph: string) => <button className="nav" aria-label={label} title={label} disabled={to === current} onClick={() => onPick(to)}>{glyph}</button>;
  return <div className="navs">{b('Start', -1, '⏮')}{b('Back one move', Math.max(-1, current - 1), '◀')}{b('Forward one move', Math.min(last, current + 1), '▶')}{b('End', last, '⏭')}</div>;
}

/** Arrow keys step through the game unless you are typing. */
export function useArrowKeys(current: number, last: number, onPick: (i: number) => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
      const to = { ArrowLeft: Math.max(-1, current - 1), ArrowRight: Math.min(last, current + 1), ArrowUp: -1, ArrowDown: last, Home: -1, End: last }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      if (to !== current) onPick(to);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [current, last, onPick]);
}

export const Switch = ({ on, onChange, children, hint, disabled }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; hint?: string; disabled?: boolean }) => (
  <label className={`switch${disabled ? ' off' : ''}`}><input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><span className="track" /><span>{children}{hint && <small>{hint}</small>}</span></label>
);
export function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="choice" role="radiogroup" aria-label={label}>{options.map(([v, text]) => <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}>{text}</button>)}</div>;
}
export const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
