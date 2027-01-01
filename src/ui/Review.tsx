import { useCallback, useEffect, useMemo, useState } from 'react';
import { ACCURACY } from '../lib/accuracy-table.ts';
import type { Color } from '../lib/board.ts';
import { DEFAULT_POSITION, readPgn, replay, toPgn } from '../lib/game.ts';
import { openingAt } from '../lib/openings.ts';
import { analyse, buildReview, CLASSES, CLASS_ORDER, isError, type Lesson, type MoveReview, type Review as Rev } from '../lib/review.ts';
import { getData, newId, saveGame, setSettings, update, useData, type Drill, type GameRecord } from '../lib/store.ts';
import { Board, type Arrow } from './Board.tsx';
import { reviewPool } from './engines.ts';
import { Badge, Choice, day, EvalBar, EvalGraph, LineMoves, NavButtons, PlayerStrip, Scoresheet, useArrowKeys } from './parts.tsx';
import { go } from './route.ts';
import { fetchGames, type Site } from './remote.ts';
import { Solve } from './Solve.tsx';
import { moveSound } from './sound.ts';

// ---------------------------------------------------------------- list of games

const resultFor = (g: GameRecord) => (g.result === '1/2-1/2' ? '½' : g.result === '*' ? '–' : !g.me ? g.result.replace('-', '–') : (g.result === '1-0') === (g.me === 'w') ? 'Won' : 'Lost');

export function ReviewList() {
  const { games } = useData();
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState(60);
  return (
    <div className="page">
      <header className="split"><div><h1>Your games</h1><p>Open one to go through every move, yours and your opponent’s.</p></div><button className="primary" onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add a game'}</button></header>
      {(adding || !games.length) && <AddGame first={!games.length} />}
      {games.length > 0 && (
        <div className="paper games">
          {[...games].sort((a, b) => b.date - a.date).slice(0, shown).map((g) => (
            <div key={g.id} className="game-row">
              <button onClick={() => go('review', g.id)}>
                <span className={`res ${resultFor(g)}`}>{resultFor(g)}</span>
                <span className="names"><b>{g.white} – {g.black}</b><small>{g.opening ?? 'Unnamed opening'}</small></span>
                <span className="num">{g.summary ? <>{Math.round(g.me === 'b' ? g.summary.black : g.summary.white)}%<small>accuracy</small></> : <small>Not reviewed</small>}</span>
                <span className="num">{Math.ceil(g.moves.length / 2)}<small>moves</small></span>
                <span className="num">{day(g.date)}</span>
              </button>
              <button className="x" aria-label={`Delete ${g.white} – ${g.black}`} title="Delete" onClick={() => { if (window.confirm('Delete this game and the practice positions made from it?')) update((d) => ({ games: d.games.filter((x) => x.id !== g.id), drills: d.drills.filter((x) => x.gameId !== g.id) })); }}>×</button>
            </div>
          ))}
          {games.length > shown && <button className="more" onClick={() => setShown(shown + 60)}>Show more</button>}
        </div>
      )}
    </div>
  );
}

function AddGame({ first }: { first: boolean }) {
  const { settings } = useData();
  const [site, setSite] = useState<Site>('chesscom');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [pgn, setPgn] = useState('');
  const [me, setMe] = useState<Color | 'none'>('w');
  const name = settings.username[site];

  const add = (text: string, who: (g: { white: string; black: string }) => Color | null) => {
    const { games, failed } = readPgn(text);
    const known = new Set(getData().games.map((g) => g.externalId).filter(Boolean));
    const fresh = games.filter((g) => !g.externalId || !known.has(g.externalId));
    const records = fresh.map((g): GameRecord => {
      const side = who(g);
      const foeElo = Number(side === 'w' ? g.blackElo : g.whiteElo) || undefined;
      const name = (c: Color, n: string) => (n !== (c === 'w' ? 'White' : 'Black') || !side ? n : side === c ? 'You' : 'Opponent');
      return { id: newId(), date: g.date, white: name('w', g.white), black: name('b', g.black), me: side, result: g.result, ending: g.ending, moves: g.moves, startFen: g.startFen, source: 'import', botElo: foeElo, opening: openingOf(g.moves, g.startFen), externalId: g.externalId };
    });
    update((d) => ({ games: [...records, ...d.games] }));
    return { records, failed, skipped: games.length - fresh.length };
  };
  const report = (r: ReturnType<typeof add>) => [`Added ${r.records.length} ${r.records.length === 1 ? 'game' : 'games'}.`, r.skipped ? `${r.skipped} you already had.` : '', r.failed ? `${r.failed} had no moves or could not be read.` : ''].filter(Boolean).join(' ');

  const pull = async () => {
    if (busy || !name.trim()) return;
    setBusy(true); setMsg('');
    try {
      const text = await fetchGames(site, name.trim());
      const low = name.trim().toLowerCase();
      setMsg(text ? report(add(text, (g) => (g.white.toLowerCase() === low ? 'w' : g.black.toLowerCase() === low ? 'b' : null))) : 'No recent games found for that name.');
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not reach the site.'); }
    setBusy(false);
  };
  const paste = () => {
    const r = add(pgn, () => (me === 'none' ? null : me));
    if (r.records.length === 1) go('review', r.records[0].id);
    else setMsg(r.records.length || r.skipped ? report(r) : 'That does not look like a PGN. Copy the full game text, including the moves.');
  };
  return (
    <div className="paper add">
      {first && <p className="lead">No games yet. <button className="link" onClick={() => go('play')}>Play a bot</button>, or bring in games you have already played.</p>}
      <div className="add-grid">
        <form onSubmit={(e) => { e.preventDefault(); void pull(); }}>
          <h2>From your account</h2>
          <p>Fetches your latest public games by username. No password needed.</p>
          <Choice label="Site" value={site} onChange={setSite} options={[['chesscom', 'Chess.com'], ['lichess', 'Lichess']]} />
          <label htmlFor="user">Username</label>
          <input id="user" autoComplete="off" spellCheck={false} value={name} onChange={(e) => setSettings({ username: { ...settings.username, [site]: e.target.value } })} />
          <button className="primary" disabled={busy || !name.trim()}>{busy ? 'Fetching…' : 'Get my games'}</button>
        </form>
        <form onSubmit={(e) => { e.preventDefault(); paste(); }}>
          <h2>Paste a game</h2>
          <label htmlFor="pgn">PGN text</label>
          <textarea id="pgn" rows={5} spellCheck={false} placeholder="1. e4 e5 2. Nf3 Nc6 …" value={pgn} onChange={(e) => setPgn(e.target.value)} />
          <Choice label="You played" value={me} onChange={setMe} options={[['w', 'I was White'], ['b', 'I was Black'], ['none', 'Neither']]} />
          <button className="primary" disabled={!pgn.trim()}>Add game</button>
        </form>
      </div>
      {msg && <p className="msg" role="status">{msg}</p>}
    </div>
  );
}

function openingOf(moves: string[], startFen?: string) {
  return replay(startFen ?? DEFAULT_POSITION, moves.slice(0, 30)).reverse().map((p) => openingAt(p.fen)?.name).find(Boolean);
}

// ---------------------------------------------------------------- one game

/** Stores headline numbers and turns your mistakes into practice positions. */
function keep(g: GameRecord, r: Rev, analysis: NonNullable<GameRecord['analysis']>) {
  const errors: Record<string, number> = {};
  for (const m of r.moves) if (m.color === g.me && m.loss >= 5 && m.motif) { const k = m.missedWin ? 'missed' : m.motif; errors[k] = (errors[k] ?? 0) + 1; }
  const mine = g.me === 'b' ? r.black : r.white;
  const phases = Object.fromEntries(Object.entries(mine.phases).filter(([, v]) => v !== null)) as NonNullable<GameRecord['summary']>['phases'];
  saveGame({ ...g, analysis, opening: r.opening?.name ?? g.opening, summary: { white: r.white.accuracy, black: r.black.accuracy, errors, phases } });
  if (!g.me) return;
  const drills = r.moves.filter((m) => m.color === g.me && m.loss >= 8 && m.best && isError(m.cls)).sort((a, b) => b.loss - a.loss).slice(0, 6).map((m): Drill => ({
    id: `${g.id}-${m.ply}`, gameId: g.id, ply: m.ply, fen: m.before, played: m.uci, playedSan: m.san, best: m.best!.uci, accept: m.acceptable, motif: m.motif, loss: m.loss, step: 0, due: Date.now(), seen: 0, solved: 0,
  }));
  update((d) => { const have = new Set(d.drills.map((x) => x.id)); return { drills: [...d.drills, ...drills.filter((x) => !have.has(x.id))] }; });
}

export function ReviewGame({ id, at }: { id: string; at?: string }) {
  const { games, settings } = useData();
  const game = games.find((g) => g.id === id);
  const [progress, setProgress] = useState<number | null>(null);
  const review = useMemo(() => (game?.analysis ? buildReview(game.moves, game.analysis, game.startFen) : null), [game?.analysis]); // eslint-disable-line
  const run = useCallback((level: typeof settings.level) => {
    if (!game) return () => {};
    const stop = new AbortController();
    setProgress(0);
    void analyse(reviewPool(), game.startFen ?? DEFAULT_POSITION, game.moves, level, (d, t) => setProgress(d / t), stop.signal).then((a) => {
      if (!a) return;
      keep(game, buildReview(game.moves, a, game.startFen), a);
      setProgress(null);
    });
    return () => { stop.abort(); reviewPool().clear(); };
  }, [game]);
  useEffect(() => { if (game && !game.analysis) return run(settings.level); }, [id]); // eslint-disable-line
  if (!game) return <div className="page"><h1>Game not found</h1><p><button className="link" onClick={() => go('review')}>Back to your games</button></p></div>;
  if (!review || progress !== null) {
    return (
      <div className="page wait">
        <h1>Examining {game.moves.length} moves</h1>
        <p>{game.white} – {game.black}</p>
        <div className="progress" role="progressbar" aria-valuenow={Math.round((progress ?? 0) * 100)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${(progress ?? 0) * 100}%` }} /></div>
        <p className="dim">{Math.round((progress ?? 0) * (game.moves.length + 1))} of {game.moves.length + 1} positions</p>
      </div>
    );
  }
  return <Dissection key={id} game={game} review={review} start={at ? Number(at) : undefined} onDeeper={() => run('deep')} />;
}

function Dissection({ game, review, start, onDeeper }: { game: GameRecord; review: Rev; start?: number; onDeeper: () => void }) {
  const startFen = game.startFen ?? DEFAULT_POSITION;
  const plies = useMemo(() => replay(startFen, game.moves), [game.moves, startFen]);
  const last = plies.length - 1;
  const [ply, setPly] = useState(start ?? -1);
  const [tab, setTab] = useState<'report' | 'moves'>(start === undefined ? 'report' : 'moves');
  const [flipped, setFlipped] = useState(game.me === 'b');
  const [preview, setPreview] = useState<{ fen: string; lastMove: string } | null>(null);
  const [retry, setRetry] = useState<MoveReview | null>(null);
  const [copied, setCopied] = useState(false);
  const pick = useCallback((i: number) => { setPreview(null); setTab('moves'); setPly((old) => { if (i >= 0 && i !== old) moveSound(plies[i].san); return i; }); }, [plies]);
  useArrowKeys(ply, last, pick);

  const m = ply >= 0 ? review.moves[ply] : null;
  const fen = preview?.fen ?? (ply >= 0 ? plies[ply].fen : startFen);
  const who = (c: Color) => (c === 'w' ? game.white : game.black);
  const arrows = useMemo<Arrow[]>(() => {
    if (preview || !m) return [];
    const a: Arrow[] = [];
    if (m.best && m.best.uci !== m.uci && m.loss >= 2 && m.cls !== 'book') a.push({ uci: m.best.uci, kind: 'best' });
    if (isError(m.cls) && m.refutation) a.push({ uci: m.refutation, kind: 'threat' });
    return a;
  }, [m, preview]);

  if (retry) {
    return <Solve title="Try it again" puzzle={{ fen: retry.before, best: retry.best!.uci, accept: retry.acceptable, playedSan: retry.san, playedBy: retry.color === game.me ? 'You' : who(retry.color), label: retry.label, previous: retry.ply > 0 ? plies[retry.ply - 1].uci : undefined }} footer={() => <div className="buttons"><button className="primary" onClick={() => setRetry(null)}>Back to the review</button></div>} />;
  }
  const errors = review.moves.filter((x) => isError(x.cls)).map((x) => x.ply);
  const nextError = errors.find((p) => p > ply);
  const top: Color = flipped ? 'w' : 'b', bottom: Color = flipped ? 'b' : 'w';
  const strip = (c: Color) => <PlayerStrip name={who(c)} color={c} fen={fen} startFen={startFen} detail={`${(c === 'w' ? review.white : review.black).accuracy.toFixed(1)}% accuracy`} clock={game.clocks ? game.clocks[ply >= 0 ? (review.moves[ply].color === c ? ply : ply - 1) : -1] : undefined} />;
  return (
    <div className="table">
      <section className="board-side">
        {strip(top)}
        <div className="board-row">
          <EvalBar score={m?.score ?? { cp: 20, mate: null }} flipped={flipped} over={m && ply === last && /^[01½]/.test(m.scoreText) ? m.scoreText.slice(0, 1) === '½' ? '½' : m.scoreText.slice(0, 1) === '1' ? '1–0' : '0–1' : undefined} />
          <Board fen={fen} flipped={flipped} lastMove={preview?.lastMove ?? m?.uci} arrows={arrows} badge={m && !preview ? { square: m.uci.slice(2, 4), cls: m.cls } : null} />
        </div>
        {strip(bottom)}
      </section>
      <section className="paper side walk">
        <div className="tabs" role="tablist"><button role="tab" aria-selected={tab === 'report'} onClick={() => setTab('report')}>Report</button><button role="tab" aria-selected={tab === 'moves'} onClick={() => { setTab('moves'); if (ply < 0) pick(0); }}>Move by move</button></div>
        {tab === 'report' ? <Report game={game} review={review} onPick={pick} /> : (
          <>
            <div className="dissect" aria-live="polite">
              {m ? <MoveCard m={m} name={m.color === game.me ? 'You' : who(m.color)} preview={preview} analysis={game.analysis!} onShow={setPreview} onBack={() => setPreview(null)} onRetry={() => setRetry(m)} /> : <p>Starting position. Use the arrow keys to walk through the game.</p>}
            </div>
            <EvalGraph moves={review.moves} current={ply} onPick={pick} />
            <Scoresheet plies={plies} review={review.moves} current={ply} onPick={pick} startFen={startFen} />
          </>
        )}
        <div className="side-foot">
          <div className="foot-row"><NavButtons current={ply} last={last} onPick={pick} /><button className="primary" disabled={nextError === undefined} onClick={() => pick(nextError!)}>Next mistake</button></div>
          <div className="buttons wrap">
            <button onClick={() => setFlipped(!flipped)}>Flip</button>
            <button onClick={() => { sessionStorage.setItem('analyse', JSON.stringify({ startFen, moves: game.moves, ply, from: game.id })); go('analyse'); }}>Explore</button>
            {game.analysis!.depth < 20 && <button onClick={onDeeper}>Deeper</button>}
            <button onClick={() => void navigator.clipboard.writeText(toPgn(game)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? 'Copied' : 'Copy PGN'}</button>
          </div>
        </div>
      </section>
    </div>
  );
}

function MoveCard({ m, name, preview, analysis, onShow, onBack, onRetry }: { m: MoveReview; name: string; preview: { fen: string } | null; analysis: NonNullable<GameRecord['analysis']>; onShow: (p: { fen: string; lastMove: string }) => void; onBack: () => void; onRetry: () => void }) {
  const before = analysis.positions[m.ply], after = analysis.positions[m.ply + 1];
  const bestPv = before.lines[0]?.pv ?? [], reply = after.lines[0]?.pv ?? [];
  const showBest = m.best && m.best.uci !== m.uci && m.cls !== 'book' && m.cls !== 'forced' && m.loss >= 0.3;
  const better = m.better?.replace(/ \([^)]*\)$/, '');
  return (
    <>
      <div className="move-head">
        <Badge cls={m.cls} />
        <div><h2>{m.label}</h2><p>{name}: {CLASSES[m.cls].label.toLowerCase()}{m.opening && m.cls === 'book' ? `, ${m.opening.name}` : ''}</p></div>
        <strong>{m.scoreText}</strong>
      </div>
      <dl>
        <dt>Idea</dt><dd>{m.does}</dd>
        {m.why && <><dt>{isError(m.cls) ? 'Problem' : m.cls === 'good' ? 'Note' : 'Why it works'}</dt><dd>{m.why}</dd></>}
        {isError(m.cls) && reply.length > 0 && <><dt>Punished by</dt><dd><LineMoves fen={m.after} moves={reply} max={7} onShow={onShow} active={preview?.fen} /></dd></>}
        {showBest && <><dt>Better</dt><dd>{better && <>{better} </>}<LineMoves fen={m.before} moves={bestPv} max={7} onShow={onShow} active={preview?.fen} /></dd></>}
        {m.threatens && <><dt>Threat</dt><dd>{m.threatens}</dd></>}
        {!isError(m.cls) && reply.length > 0 && !showBest && <><dt>Expected</dt><dd><LineMoves fen={m.after} moves={reply} max={6} onShow={onShow} active={preview?.fen} /></dd></>}
      </dl>
      {(preview || (isError(m.cls) && m.best)) && <div className="buttons">{preview ? <button className="primary" onClick={onBack}>Back to the game</button> : <button onClick={onRetry}>Find the better move yourself</button>}</div>}
    </>
  );
}

/** Bot rating with this average accuracy, from measured bot games. */
function eloFor(accuracy: number): number {
  const t = ACCURACY;
  if (accuracy <= t[0][1]) return t[0][0];
  for (let i = 1; i < t.length; i++) if (accuracy <= t[i][1]) return t[i - 1][0] + ((accuracy - t[i - 1][1]) / (t[i][1] - t[i - 1][1])) * (t[i][0] - t[i - 1][0]);
  return t[t.length - 1][0];
}
/** One game says little about strength, so this is a deliberately wide range. */
export function levelFor(accuracy: number): string {
  const round = (x: number) => Math.round(x / 100) * 100, lo = round(eloFor(accuracy - 6)), hi = round(eloFor(accuracy + 6));
  const min = ACCURACY[0][0], max = ACCURACY[ACCURACY.length - 1][0];
  return hi <= min ? `under ${min}` : lo >= max ? `${max}+` : lo === hi ? `about ${lo}` : `${lo}–${hi}`;
}

function Report({ game, review, onPick }: { game: GameRecord; review: Rev; onPick: (i: number) => void }) {
  const sides: [Color, string, Rev['white']][] = [['w', game.me === 'w' ? 'You' : game.white, review.white], ['b', game.me === 'b' ? 'You' : game.black, review.black]];
  const used = CLASS_ORDER.filter((c) => review.white.counts[c] + review.black.counts[c] > 0);
  const short = game.moves.length < 20;
  const lessons = (c: Color, title: string, list: Lesson[]) => (
    <section key={c}>
      <h3>{title}</h3>
      {list.length ? <ul className="lessons">{list.map((l) => <li key={l.title}><b>{l.title}</b><p>{l.detail}</p><div className="chips">{l.plies.map((p) => <button key={p} onClick={() => onPick(p)}>{review.moves[p].label}</button>)}</div></li>)}</ul> : <p className="dim">No serious mistakes to learn from here.</p>}
    </section>
  );
  const order: Color[] = game.me === 'b' ? ['b', 'w'] : ['w', 'b'];
  return (
    <div className="report">
      <p className="story">{review.story}</p>
      <table>
        <thead><tr><th scope="col"><span className="sr">Measure</span></th>{sides.map(([c, n]) => <th scope="col" key={c}><span className={`stone ${c}`} />{n}</th>)}</tr></thead>
        <tbody>
          <tr className="hero"><th scope="row">Accuracy</th>{sides.map(([c, , s]) => <td key={c}>{s.accuracy.toFixed(1)}</td>)}</tr>
          {!short && <tr><th scope="row">Typical for bots rated</th>{sides.map(([c, , s]) => <td key={c}>{levelFor(s.accuracy)}</td>)}</tr>}
          {(['opening', 'middlegame', 'endgame'] as const).filter((p) => review.white.phases[p] !== null || review.black.phases[p] !== null).map((p) => <tr key={p}><th scope="row">{p[0].toUpperCase() + p.slice(1)}</th>{sides.map(([c, , s]) => <td key={c}>{s.phases[p] === null ? '–' : Math.round(s.phases[p]!)}</td>)}</tr>)}
        </tbody>
        <tbody className="classes">{used.map((c) => <tr key={c}><th scope="row"><Badge cls={c} small />{CLASSES[c].label}</th>{sides.map(([k, , s]) => <td key={k}>{s.counts[c] || <span className="dim">0</span>}</td>)}</tr>)}</tbody>
      </table>
      <EvalGraph moves={review.moves} current={-1} onPick={onPick} />
      {review.turning.length > 0 && <section><h3>Turning points</h3><div className="turns">{review.turning.map((p) => { const m = review.moves[p]; return <button key={p} onClick={() => onPick(p)}><Badge cls={m.cls} small /><b>{m.label}</b><span>{m.color === game.me ? 'You lost' : game.me ? 'They lost' : 'Cost'} {Math.round(m.loss)}% winning chances</span></button>; })}</div></section>}
      {order.map((c) => lessons(c, c === game.me ? 'What to work on' : game.me ? `What ${c === 'w' ? game.white : game.black} got wrong` : `${c === 'w' ? game.white : game.black}: what went wrong`, review.lessons[c]))}
    </div>
  );
}
