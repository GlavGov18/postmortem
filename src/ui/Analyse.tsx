import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { formatScore, type Line } from '../lib/engine.ts';
import { DEFAULT_POSITION, outcome, play, readPgn, replay, type Ply } from '../lib/game.ts';
import { bookMoves, openingAt } from '../lib/openings.ts';
import { describeMove } from '../lib/describe.ts';
import { findTactic, joinAnd, toSan } from '../lib/tactics.ts';
import { Board, type Arrow } from './Board.tsx';
import { canRunFull, closeFull, fullEngine, liveEngine } from './engines.ts';
import { Choice, EvalBar, LineMoves, NavButtons, PlayerStrip, Scoresheet, Switch, useArrowKeys } from './parts.tsx';
import { playFrom } from './Play.tsx';
import { go } from './route.ts';
import { moveSound } from './sound.ts';

const NONE: Line[] = [];
interface Saved { startFen: string; moves: string[]; ply: number; from?: string }

export function Analyse() {
  const [init] = useState<Saved>(() => { try { return JSON.parse(sessionStorage.getItem('analyse')!) ?? { startFen: DEFAULT_POSITION, moves: [], ply: -1 }; } catch { return { startFen: DEFAULT_POSITION, moves: [], ply: -1 }; } });
  const [startFen, setStartFen] = useState(init.startFen);
  const [plies, setPlies] = useState<Ply[]>(() => replay(init.startFen, init.moves));
  const [at, setAt] = useState(init.ply);
  const [flipped, setFlipped] = useState(false);
  const [on, setOn] = useState(true);
  const [kind, setKind] = useState<'fast' | 'full'>('fast');
  // Engine output always travels with the position it belongs to, so it is never shown on another one.
  const [result, setResult] = useState<{ fen: string; lines: Line[]; depth: number }>({ fen: '', lines: [], depth: 0 });
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const token = useRef(0);
  const fen = at >= 0 ? plies[at].fen : startFen;
  const lines = on && result.fen === fen ? result.lines : NONE, depth = lines.length ? result.depth : 0;
  useEffect(() => { sessionStorage.setItem('analyse', JSON.stringify({ startFen, moves: plies.map((p) => p.uci), ply: at, from: init.from })); }, [startFen, plies, at, init]);

  const over = useMemo(() => outcome(startFen, plies.slice(0, at + 1)), [startFen, plies, at]);
  useEffect(() => {
    const mine = ++token.current;
    if (!on || over) return;
    const engine = kind === 'full' ? fullEngine() : liveEngine();
    setLoading(true);
    let frame = 0;
    void engine.search({ fen, depth: kind === 'full' ? 40 : 26, multipv: 3 }, (l, d) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { if (token.current === mine) { setResult({ fen, lines: l, depth: d }); setLoading(false); } });
    });
    return () => { cancelAnimationFrame(frame); engine.cancel(); };
  }, [fen, on, kind, over]);
  useEffect(() => closeFull, []);

  const add = (...ucis: string[]) => {
    const next = plies.slice(0, at + 1);
    for (const u of ucis) { const p = play(next.at(-1)?.fen ?? startFen, u); if (!p) return false; next.push(p); }
    // Walking along the existing line keeps the moves after it.
    const same = ucis.length === 1 && plies[at + 1]?.uci === ucis[0];
    if (!same) setPlies(next);
    setAt(same ? at + 1 : next.length - 1);
    moveSound(next.at(-1)!.san);
    return true;
  };
  const loadText = () => {
    setError('');
    const t = text.trim();
    try { const c = new Chess(t); setStartFen(c.fen()); setPlies([]); setAt(-1); setText(''); return; } catch { /* not a FEN */ }
    const g = readPgn(t).games[0];
    if (!g) return setError('That is neither a position (FEN) nor a game (PGN).');
    const s = g.startFen ?? DEFAULT_POSITION, p = replay(s, g.moves);
    setStartFen(s); setPlies(p); setAt(p.length - 1); setText('');
  };
  const pick = (i: number) => { setAt(i); if (i >= 0) moveSound(plies[i].san); };
  useArrowKeys(at, plies.length - 1, pick);

  const best = lines[0];
  const comment = useMemo(() => {
    if (!best) return '';
    const t = findTactic(fen, best.pv, best), last = plies[at];
    const does = t ? t.text : joinAnd(describeMove(fen, best.pv[0], last?.captured ? last.uci : undefined).does.slice(0, 2));
    return `${toSan(fen, best.pv, 1)[0]} ${does}.`;
  }, [fen, best?.pv.slice(0, 4).join()]); // eslint-disable-line
  const arrows = useMemo<Arrow[]>(() => (best ? [{ uci: best.pv[0], kind: 'best' }] : []), [best?.pv[0]]); // eslint-disable-line
  const book = useMemo(() => bookMoves(fen), [fen]);
  const opening = useMemo(() => plies.slice(0, at + 1).reverse().map((p) => openingAt(p.fen)).find(Boolean), [plies, at]);
  return (
    <div className="table">
      <section className="board-side">
        <PlayerStrip name={flipped ? 'White' : 'Black'} color={flipped ? 'w' : 'b'} fen={fen} startFen={startFen} />
        <div className="board-row">
          <EvalBar score={best ?? null} flipped={flipped} over={over?.result.replace('1/2-1/2', '½').replace('-', '–')} />
          <Board fen={fen} flipped={flipped} lastMove={at >= 0 ? plies[at].uci : undefined} movable={over ? null : 'both'} onMove={(u) => add(u)} arrows={arrows} />
        </div>
        <PlayerStrip name={flipped ? 'Black' : 'White'} color={flipped ? 'b' : 'w'} fen={fen} startFen={startFen} />
      </section>
      <section className="paper side">
        <div className="side-head"><h2>Analysis board</h2><p>{opening ? `${opening.eco} ${opening.name}` : 'Move either side and see what the engine thinks'}</p></div>
        <div className="engine">
          <div className="foot-row"><Switch on={on} onChange={setOn}>Engine {on && depth > 0 && <span className="dim">depth {depth}</span>}</Switch>
            <Choice label="Engine strength" value={kind} onChange={(k) => { if (k === 'fast') closeFull(); setKind(k); }} options={canRunFull ? [['fast', 'Fast'], ['full', 'Full strength']] : [['fast', 'Fast']]} /></div>
          {over ? <p>Game over: {over.ending}.</p> : on && (
            <ol className="lines">
              {lines.length ? lines.map((l) => <li key={l.rank}><strong className={(l.mate ?? l.cp ?? 0) >= 0 ? 'w' : 'b'}>{formatScore(l)}</strong><LineMoves fen={fen} moves={l.pv} max={9} onShow={(p) => add(...p.upTo)} /></li>) : <li className="dim">{loading ? (kind === 'full' ? 'Loading the full engine…' : 'Thinking…') : ''}</li>}
            </ol>
          )}
          {comment && !over && <p>{comment}</p>}
        </div>
        {book.length > 0 && <div className="book"><h3>Known openings from here</h3><div>{book.map((b) => <button key={b.uci} onClick={() => add(b.uci)}><b>{b.san}</b><span>{b.opening.name}</span></button>)}</div></div>}
        <Scoresheet plies={plies} startFen={startFen} current={at} onPick={pick} />
        <div className="side-foot">
          <NavButtons current={at} last={plies.length - 1} onPick={pick} />
          <div className="buttons wrap">
            <button onClick={() => setFlipped(!flipped)}>Flip</button>
            <button onClick={() => { setStartFen(DEFAULT_POSITION); setPlies([]); setAt(-1); }}>Clear</button>
            <button disabled={!!over} onClick={() => playFrom(fen)}>Play from here</button>
            {init.from && <button onClick={() => go('review', init.from!, String(Math.max(0, init.ply)))}>Back to the review</button>}
          </div>
          <form className="inline" onSubmit={(e) => { e.preventDefault(); loadText(); }}>
            <input aria-label="Position (FEN) or game (PGN)" placeholder="Paste a FEN or PGN" value={text} onChange={(e) => setText(e.target.value)} />
            <button disabled={!text.trim()}>Load</button>
          </form>
          {error && <p className="msg" role="alert">{error}</p>}
        </div>
      </section>
    </div>
  );
}
