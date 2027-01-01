// "Find a better move": used from a review and by the practice queue.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Color } from '../lib/board.ts';
import { winFor } from '../lib/engine.ts';
import { play, type Ply } from '../lib/game.ts';
import { reviewOne, scoreOf, overState, type MoveReview, type PositionInfo } from '../lib/review.ts';
import { toSan } from '../lib/tactics.ts';
import { Board, type Arrow } from './Board.tsx';
import { liveEngine } from './engines.ts';
import { Badge } from './parts.tsx';
import { moveSound, sound } from './sound.ts';

export interface Puzzle { fen: string; best: string; accept: string[]; playedSan: string; playedBy?: string; label?: string; previous?: string }
type State = { kind: 'think' } | { kind: 'checking'; ply: Ply } | { kind: 'right' | 'wrong'; ply: Ply; review: MoveReview | null } | { kind: 'shown' };

export function Solve({ puzzle, title, onDone, footer }: { puzzle: Puzzle; title: string; /** Called once, with whether the first try was right. */ onDone?: (firstTry: boolean) => void; footer: (finished: boolean) => ReactNode }) {
  const color = puzzle.fen.split(' ')[1] as Color;
  const [state, setState] = useState<State>({ kind: 'think' });
  const [hint, setHint] = useState(false);
  const scored = useRef(false);
  const info = useRef<Promise<PositionInfo> | null>(null);
  useEffect(() => { setState({ kind: 'think' }); setHint(false); scored.current = false; info.current = null; }, [puzzle.fen]);
  const score = (ok: boolean) => { if (!scored.current) { scored.current = true; onDone?.(ok); } };

  const study = async (fen: string): Promise<PositionInfo> => {
    const over = overState(fen);
    if (over) return { lines: [], threat: null, over };
    const r = await liveEngine().search({ fen, depth: 16, nodes: 500_000, multipv: 3 });
    return { lines: r?.lines ?? [], threat: null };
  };
  const attempt = (uci: string) => {
    if (state.kind !== 'think') return false;
    const ply = play(puzzle.fen, uci);
    if (!ply) return false;
    moveSound(ply.san);
    setState({ kind: 'checking', ply });
    void (async () => {
      info.current ??= study(puzzle.fen);
      const before = await info.current, after = await study(ply.fen);
      const loss = before.lines[0] ? winFor(before.lines[0], color) - winFor(scoreOf(after), color) : 0;
      const ok = puzzle.accept.includes(ply.uci) || (before.lines.length > 0 && loss < 3);
      score(ok && !hint);
      sound(ok ? 'good' : 'bad');
      setState({ kind: ok ? 'right' : 'wrong', ply, review: before.lines.length ? reviewOne(puzzle.fen, ply.uci, before, after) : null });
    })();
    return true;
  };
  const bestSan = useMemo(() => toSan(puzzle.fen, [puzzle.best], 1)[0], [puzzle]);
  const ply = 'ply' in state ? state.ply : null;
  const arrows = useMemo<Arrow[]>(() => (state.kind === 'shown' ? [{ uci: puzzle.best, kind: 'best' }] : state.kind === 'wrong' && state.review?.refutation ? [{ uci: state.review.refutation, kind: 'threat' }] : []), [state, puzzle]);
  const done = state.kind === 'right' || state.kind === 'shown';
  return (
    <div className="table">
      <section className="board-side">
        <div className="strip"><span className={`stone ${color}`} /><b>{color === 'w' ? 'White' : 'Black'} to move</b></div>
        <div className="board-row bare"><Board fen={ply?.fen ?? puzzle.fen} flipped={color === 'b'} lastMove={ply?.uci ?? puzzle.previous} movable={state.kind === 'think' ? color : null} onMove={attempt} arrows={arrows} circles={hint && state.kind === 'think' ? [puzzle.best.slice(0, 2)] : undefined} /></div>
      </section>
      <section className="paper side">
        <div className="side-head"><h2>{title}</h2><p>{puzzle.label}</p></div>
        <div className="coach grow" aria-live="polite">
          {state.kind === 'think' && <><p>{puzzle.playedBy ?? 'You'} played <b>{puzzle.playedSan}</b> here. Find something better.</p><div className="buttons"><button onClick={() => setHint(true)} disabled={hint}>Hint</button><button onClick={() => { score(false); setState({ kind: 'shown' }); }}>Show the move</button></div></>}
          {state.kind === 'checking' && <p className="dim">Checking {state.ply.san}…</p>}
          {state.kind === 'right' && <><p className="verdict"><Badge cls="best" /><b>{state.ply.san}</b> is right</p><p>{state.review?.does}{state.review?.why && state.review.loss < 5 ? ` ${state.review.why}` : ''}</p>{state.ply.uci !== puzzle.best && <p className="dim">The engine’s first choice was {bestSan}.</p>}</>}
          {state.kind === 'wrong' && <><p className="verdict"><Badge cls={state.review?.cls ?? 'mistake'} /><b>{state.ply.san}</b> is not it</p><p>{state.review?.why ?? 'There is something stronger.'}</p><div className="buttons"><button className="primary" onClick={() => setState({ kind: 'think' })}>Try again</button><button onClick={() => setState({ kind: 'shown' })}>Show the move</button></div></>}
          {state.kind === 'shown' && <p>The best move was <b>{bestSan}</b>.</p>}
        </div>
        <div className="side-foot">{footer(done)}</div>
      </section>
    </div>
  );
}
