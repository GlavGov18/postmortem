import { Chess } from 'chess.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { other, type Color } from '../lib/board.ts';
import { botMove, BOTS, customBot, MAX_ELO, MIN_ELO, type Bot } from '../lib/bots.ts';
import { formatScore, valueFor, type Score } from '../lib/engine.ts';
import { canWin, DEFAULT_POSITION, outcome, play, type Ply } from '../lib/game.ts';
import { openingAt } from '../lib/openings.ts';
import { CLASSES, isError, overState, reviewOne, scoreOf, type MoveReview, type PositionInfo } from '../lib/review.ts';
import { getData, newId, rate, saveGame, setSettings, update, useData, type Result } from '../lib/store.ts';
import { Board, PieceIcon, type Arrow } from './Board.tsx';
import { botEngine, liveEngine } from './engines.ts';
import { Badge, Choice, EvalBar, NavButtons, PlayerStrip, Scoresheet, Switch, useArrowKeys } from './parts.tsx';
import { go } from './route.ts';
import { moveSound, sound } from './sound.ts';
import { ENDGAMES, type Endgame } from './endgames.ts';

interface Live {
  id: string; bot: Bot; me: Color; startFen: string; plies: Ply[]; coach: boolean; assisted: boolean;
  clock: { base: number; inc: number } | null; left: { w: number; b: number }; clocks: number[];
  over: { result: Result; ending: string } | null; drill?: string;
  change?: number;
}
const SAVED = 'postmortem-live';
const CLOCKS: [string, string][] = [['none', 'No clock'], ['3+2', '3+2'], ['5+3', '5+3'], ['10+0', '10 min'], ['15+10', '15+10'], ['30+0', '30 min']];
const fenOf = (g: Live) => g.plies.at(-1)?.fen ?? g.startFen;
const turnOf = (g: Live) => fenOf(g).split(' ')[1] as Color;

function load(): Live | null {
  try { const g = JSON.parse(localStorage.getItem(SAVED) ?? 'null') as Live | null; return g?.plies && !g.over && !g.drill ? g : null; } catch { return null; }
}

export function Play({ drill }: { drill?: string }) {
  const endgame = ENDGAMES.find((e) => e.id === drill);
  const [live, setLive] = useState<Live | null>(() => (endgame ? startDrill(endgame) : load()));
  // Drills live apart from the saved game, so practising never costs you a game in progress.
  useEffect(() => { if (endgame) return; if (live && !live.over) localStorage.setItem(SAVED, JSON.stringify(live)); else localStorage.removeItem(SAVED); }, [live, endgame]);
  return live ? <Game key={live.id} live={live} setLive={setLive} /> : <Setup onStart={setLive} />;
}

/** Plays on from any position, as an unrated practice game against the last chosen bot. */
export function playFrom(fen: string) {
  if (load() && !window.confirm('This replaces the game you have in progress. Continue?')) return;
  const { settings } = getData();
  const bot = settings.lastBot === 'custom' ? customBot(settings.customElo) : BOTS.find((b) => b.id === settings.lastBot) ?? BOTS[2];
  const g: Live = { id: newId(), bot, me: fen.split(' ')[1] as Color, startFen: fen, plies: [], coach: true, assisted: true, clock: null, left: { w: 0, b: 0 }, clocks: [], over: null };
  localStorage.setItem(SAVED, JSON.stringify(g));
  go('play');
}

function startDrill(e: Endgame): Live {
  const me = e.fen.split(' ')[1] as Color;
  return { id: newId(), bot: BOTS.at(-1)!, me, startFen: e.fen, plies: [], coach: true, assisted: true, clock: null, left: { w: 0, b: 0 }, clocks: [], over: null, drill: e.id };
}

// ---------------------------------------------------------------- choosing an opponent

function Setup({ onStart }: { onStart: (g: Live) => void }) {
  const { settings, rating, games } = useData();
  const custom = settings.lastBot === 'custom';
  const bot = custom ? customBot(settings.customElo) : BOTS.find((b) => b.id === settings.lastBot) ?? BOTS[2];
  const record = (b: Bot) => {
    const g = games.filter((x) => x.source === 'bot' && x.me && x.botElo === b.elo && (x.white === b.name || x.black === b.name) && x.result !== '*');
    const won = g.filter((x) => x.result === (x.me === 'w' ? '1-0' : '0-1')).length, drawn = g.filter((x) => x.result === '1/2-1/2').length;
    return g.length ? `${won}–${drawn}–${g.length - won - drawn}` : '';
  };
  const suggested = BOTS.reduce((a, b) => (Math.abs(b.elo - rating.value) < Math.abs(a.elo - rating.value) ? b : a));
  const start = () => {
    const me = settings.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : settings.color;
    const m = /^(\d+)\+(\d+)$/.exec(settings.clock);
    const clock = m ? { base: Number(m[1]) * 60_000, inc: Number(m[2]) * 1000 } : null;
    onStart({ id: newId(), bot, me, startFen: DEFAULT_POSITION, plies: [], coach: settings.coach, assisted: settings.coach, clock, left: { w: clock?.base ?? 0, b: clock?.base ?? 0 }, clocks: [], over: null });
  };
  return (
    <div className="page setup">
      <header><h1>Choose your opponent</h1><p>Start with someone you beat about half the time. That is where you learn fastest.</p></header>
      <div className="setup-grid">
        <div className="ladder" role="radiogroup" aria-label="Opponents">
          {BOTS.map((b) => (
            <button key={b.id} role="radio" aria-checked={!custom && b.id === bot.id} onClick={() => setSettings({ lastBot: b.id })}>
              <PieceIcon type={b.tier} color="w" />
              <span><b>{b.name}</b>{b.id === suggested.id && <em>Your level</em>}<small>{b.blurb}</small></span>
              <strong>{b.elo}<small>{record(b)}</small></strong>
            </button>
          ))}
        </div>
        <div className="paper start">
          <div className="vs"><PieceIcon type={bot.tier} color={settings.color === 'b' ? 'w' : 'b'} /><div><h2>{bot.name}</h2><p>{bot.blurb}</p></div></div>
          <div className={`field${custom ? ' on' : ''}`}>
            <label htmlFor="elo">Or set an exact rating <output>{settings.customElo}</output></label>
            <input id="elo" type="range" min={MIN_ELO} max={MAX_ELO} step={25} value={settings.customElo} onChange={(e) => setSettings({ customElo: Number(e.target.value), lastBot: 'custom' })} />
          </div>
          <div className="field"><span>You play</span><Choice label="Your colour" value={settings.color} onChange={(color) => setSettings({ color })} options={[['w', 'White'], ['random', 'Random'], ['b', 'Black']]} /></div>
          <div className="field"><span>Clock</span><Choice label="Clock" value={settings.clock} onChange={(clock) => setSettings({ clock })} options={CLOCKS} /></div>
          <Switch on={settings.coach} onChange={(coach) => setSettings({ coach })} hint={settings.coach ? 'Warns you about mistakes and lets you take moves back. Not rated.' : `Rated game, no help. Your rating: ${rating.value}`}>Coach</Switch>
          <button className="primary big" onClick={start}>Play {bot.name}</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the game itself

type Verdict = { review: MoveReview; mine: boolean; open: boolean };

function Game({ live, setLive }: { live: Live; setLive: (g: Live | null) => void }) {
  const { settings, rating } = useData();
  const fen = fenOf(live), turn = turnOf(live), last = live.plies.length - 1;
  const [view, setView] = useState<number | null>(null);
  const [flipped, setFlipped] = useState(live.me === 'b');
  const [infos] = useState(() => new Map<string, PositionInfo>());
  const [score, setScore] = useState<Score | null>(null);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [hold, setHold] = useState<'checking' | 'asking' | null>(null);
  const [hint, setHint] = useState(0);
  const [threat, setThreat] = useState<{ uci: string; text: string } | 'none' | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState('');
  const [now, setNow] = useState(Date.now());
  const started = useRef(Date.now());
  const ref = useRef(live);
  ref.current = live;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; liveEngine().cancel(); }; }, []);

  const shown = view ?? last;
  const shownFen = shown < 0 ? live.startFen : live.plies[shown].fen;
  const current = <T,>(f: string, fn: () => T) => (alive.current && fenOf(ref.current) === f && !ref.current.over ? fn() : undefined);

  // ---- finishing
  const finish = useCallback((g: Live, over: { result: Result; ending: string }) => {
    const won = over.result === (g.me === 'w' ? '1-0' : '0-1'), points = over.result === '1/2-1/2' ? 0.5 : won ? 1 : 0;
    const rated = !g.assisted && g.plies.length >= 4;
    let change: number | undefined;
    if (g.drill) {
      const goal = ENDGAMES.find((e) => e.id === g.drill)!.goal;
      if (goal === 'win' ? won : points > 0) update((d) => ({ endgames: { ...d.endgames, [g.drill!]: (d.endgames[g.drill!] ?? 0) + 1 } }));
    } else if (g.plies.length >= 2) {
      update((d) => {
        if (!rated) return {};
        const next = rate(d.rating, g.bot.elo, points);
        change = next.value - d.rating.value;
        return { rating: next };
      });
      const names = g.me === 'w' ? ['You', g.bot.name] : [g.bot.name, 'You'];
      saveGame({
        id: g.id, date: Date.now(), white: names[0], black: names[1], me: g.me, result: over.result, ending: over.ending, moves: g.plies.map((p) => p.uci),
        source: 'bot', botElo: g.bot.elo, rated, startFen: g.startFen === DEFAULT_POSITION ? undefined : g.startFen, clocks: g.clock ? g.clocks : undefined, opening: [...g.plies].reverse().map((p) => openingAt(p.fen)?.name).find(Boolean),
      });
    }
    sound('end');
    setHold(null);
    setView(null);
    setLive({ ...g, over, change });
  }, [setLive]);

  const push = useCallback((g: Live, ply: Ply): Live => {
    const mover = turnOf(g), spent = Date.now() - started.current;
    const left = { ...g.left };
    // The first move of each side does not run the clock.
    if (g.clock) left[mover] = Math.max(0, left[mover] - (g.plies.length < 2 ? 0 : spent)) + g.clock.inc;
    started.current = Date.now();
    const next = { ...g, plies: [...g.plies, ply], left, clocks: g.clock ? [...g.clocks, left[mover]] : g.clocks };
    moveSound(ply.san);
    setView(null); setHint(0); setThreat(null); setNote('');
    const end = outcome(g.startFen, next.plies);
    if (end) { ref.current = next; finish(next, end); return next; }
    ref.current = next;
    setLive(next);
    return next;
  }, [finish, setLive]);

  // ---- coach: look at every position once
  const study = useCallback(async (f: string): Promise<PositionInfo> => {
    const known = infos.get(f);
    if (known) return known;
    const over = overState(f);
    if (over) return { lines: [], threat: null, over };
    const r = await liveEngine().search({ fen: f, depth: 16, nodes: 500_000, multipv: 3 }, (lines) => { if (lines[0]) current(f, () => setScore(lines[0])); });
    const info: PositionInfo = { lines: r?.lines ?? [], threat: null };
    if (r && info.lines.length) infos.set(f, info);
    return info;
  }, [infos]);

  useEffect(() => {
    if (!live.coach || live.over || turn !== live.me) return;
    const f = fen;
    void (async () => {
      const info = await study(f);
      current(f, () => {
        if (info.lines[0]) setScore(info.lines[0]);
        // Now that the reply is known, was the opponent's last move a mistake?
        const n = live.plies.length - 1, before = n > 0 ? live.plies[n - 1].fen : null, old = before && infos.get(before);
        if (old && old.lines.length && info.lines.length) {
          const review = reviewOne(before!, live.plies[n].uci, old, info, { ply: n });
          if (review.loss >= 8) setVerdict({ review, mine: false, open: false });
        }
      });
    })();
  }, [fen, live.coach, live.over]); // eslint-disable-line

  const mine = (uci: string): boolean => {
    if (live.over || turn !== live.me || hold || view !== null) return false;
    const ply = play(fen, uci);
    if (!ply) return false;
    const before = fen, prior = live.plies;
    setVerdict(null);
    const next = push(live, ply);
    if (live.coach && !next.over && !outcome(live.startFen, next.plies)) {
      setHold('checking');
      void (async () => {
        const old = await study(before);
        const info = await study(ply.fen);
        if (!alive.current || fenOf(ref.current) !== ply.fen) return;
        if (!old.lines.length || !info.lines.length) return setHold(null);
        setScore(scoreOf(info));
        const lastPly = prior.at(-1);
        const review = reviewOne(before, ply.uci, old, info, { ply: prior.length, previousCapture: lastPly?.captured ? lastPly.uci : undefined, earlier: prior.filter((_, k) => (prior.length - k) % 2 === 0).map((p) => p.uci) });
        setVerdict({ review, mine: true, open: false });
        if (review.loss >= 10 && isError(review.cls)) { setHold('asking'); sound('bad'); } else setHold(null);
      })();
    }
    return true;
  };

  // ---- the opponent
  useEffect(() => {
    if (live.over || turn === live.me || hold) return;
    let cancelled = false;
    const f = fen;
    const began = Date.now();
    const chess = new Chess(live.startFen);
    if (live.plies.length < 16) for (const p of live.plies) chess.move(p.uci); else chess.load(f);
    void botMove(botEngine(), chess, live.bot).then((uci) => {
      const choices = chess.moves().length;
      const budget = live.clock ? Math.min(3500, live.left[turn] / 40) : 1800;
      const think = choices === 1 ? 250 : Math.min(budget, 350 + Math.random() * 900 + (live.plies.length > 12 ? Math.random() * 700 : 0));
      setTimeout(() => {
        if (cancelled || !uci || fenOf(ref.current) !== f || ref.current.over) return;
        const ply = play(f, uci);
        if (ply) { setVerdict((v) => (v?.mine ? v : null)); push(ref.current, ply); }
      }, Math.max(0, think - (Date.now() - began)));
    });
    return () => { cancelled = true; };
  }, [fen, turn, hold, live.over]); // eslint-disable-line

  // ---- clocks
  useEffect(() => {
    if (!live.clock || live.over) return;
    const t = setInterval(() => {
      setNow(Date.now());
      const g = ref.current, side = turnOf(g);
      if (g.plies.length >= 2 && g.left[side] - (Date.now() - started.current) <= 0 && !g.over) {
        const foe = other(side), won = canWin(fenOf(g), foe);
        finish({ ...g, left: { ...g.left, [side]: 0 } }, won ? { result: foe === 'w' ? '1-0' : '0-1', ending: 'time' } : { result: '1/2-1/2', ending: 'time, with nothing left to mate with' });
      }
    }, 100);
    return () => clearInterval(t);
  }, [live.clock, live.over, finish]);
  const remaining = (c: Color) => (live.clock ? live.left[c] - (!live.over && turn === c && live.plies.length >= 2 ? Math.max(0, now - started.current) : 0) : undefined);

  // ---- actions
  const assist = () => { if (!ref.current.assisted) setLive((ref.current = { ...ref.current, assisted: true })); };
  const takeBack = () => {
    const g = ref.current;
    const drop = turnOf(g) === g.me ? 2 : 1;
    if (g.plies.length < drop || g.over) return;
    botEngine().cancel();
    const plies = g.plies.slice(0, -drop);
    setVerdict(null); setHold(null); setHint(0); setThreat(null); setView(null);
    started.current = Date.now();
    setLive((ref.current = { ...g, plies, clocks: g.clocks.slice(0, -drop), assisted: true }));
    sound('move');
  };
  const askHint = async () => { assist(); const info = await study(fen); setThreat(null); if (info.lines[0]) setHint((h) => Math.min(2, h + 1)); };
  const askThreat = async () => {
    assist();
    const f = fen, { passTurn } = await import('../lib/board.ts'), { findTactic, toSan } = await import('../lib/tactics.ts');
    const pass = passTurn(f);
    if (!pass) return setNote('You are in check: that is the threat.');
    await study(f);
    const r = await liveEngine().search({ fen: pass, depth: 12, nodes: 120_000 });
    const line = r?.lines[0], t = line && findTactic(pass, line.pv, line);
    current(f, () => setThreat(t ? { uci: line.pv[0], text: `${toSan(pass, line.pv, 1)[0]}, which ${t.text}` } : 'none'));
  };
  const offerDraw = async () => {
    const foe = other(live.me), r = await botEngine().search({ fen, depth: 12 });
    const v = r?.lines[0] ? valueFor(r.lines[0], foe) : 0;
    if (v < -40 || (Math.abs(v) <= 40 && live.plies.length >= 50)) finish(ref.current, { result: '1/2-1/2', ending: 'agreement' });
    else setNote(`${live.bot.name} wants to play on.`);
  };
  useArrowKeys(shown, last, (i) => setView(i === last ? null : i));

  const best = infos.get(fen)?.lines[0]?.pv[0];
  const arrows = useMemo<Arrow[]>(() => {
    if (view !== null) return [];
    if (hint === 2 && best) return [{ uci: best, kind: 'hint' }];
    if (threat && threat !== 'none') return [{ uci: threat.uci, kind: 'threat' }];
    if (hold === 'asking' && verdict?.review.refutation) return [{ uci: verdict.review.refutation, kind: 'threat' }];
    if (verdict && !verdict.mine && verdict.open && best) return [{ uci: best, kind: 'best' }];
    return [];
  }, [view, hint, best, threat, hold, verdict]);
  const opening = useMemo(() => [...live.plies].reverse().map((p) => openingAt(p.fen)).find(Boolean), [live.plies]);
  const meta = (c: Color) => (c === live.me ? { name: 'You', detail: live.assisted ? undefined : String(rating.value) } : { name: live.bot.name, detail: String(live.bot.elo) });
  const top: Color = flipped ? 'w' : 'b', bottom: Color = other(top);
  const strip = (c: Color) => <PlayerStrip {...meta(c)} color={c} fen={shownFen} startFen={live.startFen} clock={remaining(c)} active={!live.over && turn === c} />;
  const showBar = live.coach && settings.evalBar;
  const drill = live.drill ? ENDGAMES.find((e) => e.id === live.drill) : undefined;
  const badge = verdict?.mine && view === null && (live.plies.at(-1)?.uci === verdict.review.uci) ? { square: verdict.review.uci.slice(2, 4), cls: verdict.review.cls } : null;

  return (
    <div className="table">
      <section className="board-side">
        {strip(top)}
        <div className={`board-row${showBar ? '' : ' bare'}`}>
          {showBar && <EvalBar score={live.over ? null : score} flipped={flipped} over={live.over?.result === '*' ? undefined : live.over?.result.replace('1/2-1/2', '½')} />}
          <Board fen={shownFen} flipped={flipped} lastMove={shown >= 0 ? live.plies[shown].uci : undefined} movable={!live.over && view === null && !hold ? live.me : null}
            premove={!live.over && view === null && !live.coach ? live.me : null} onMove={mine} arrows={arrows} circles={hint === 1 && best ? [best.slice(0, 2)] : undefined} badge={badge} />
        </div>
        {strip(bottom)}
      </section>
      <section className="paper side">
        <div className="side-head">
          <h2>{drill ? drill.name : `${live.bot.name} ${live.bot.elo}`}</h2>
          <p>{drill ? drill.task : opening ? `${opening.eco} ${opening.name}` : live.assisted ? 'Practice game' : 'Rated game'}</p>
        </div>
        {live.over ? <GameOver live={live} onAgain={() => { if (live.drill) go('practice'); else setLive(null); }} onRetry={drill && (() => setLive(startDrill(drill)))} /> : (
          <div className="coach" aria-live="polite">
            {hold === 'asking' && verdict ? (
              <>
                <p className="verdict"><Badge cls={verdict.review.cls} /><b>{verdict.review.san}</b> {CLASSES[verdict.review.cls].label.toLowerCase()}</p>
                <p>{verdict.review.why}</p>
                <div className="buttons"><button className="primary" onClick={takeBack}>Take it back</button><button onClick={() => setHold(null)}>Play on</button></div>
              </>
            ) : verdict && !verdict.mine ? (
              <>
                <p className="verdict"><Badge cls={verdict.review.cls} /><b>{live.bot.name} slipped with {verdict.review.san}</b></p>
                {verdict.open ? <p>{verdict.review.why}</p> : <><p>There is a chance here. Look at checks, captures and loose pieces before you move.</p><div className="buttons"><button onClick={() => setVerdict({ ...verdict, open: true })}>Show me</button></div></>}
              </>
            ) : turn !== live.me ? <p className="dim">{hold === 'checking' ? 'Checking your move…' : `${live.bot.name} is thinking…`}</p>
              : verdict?.mine ? <><p className="verdict"><Badge cls={verdict.review.cls} /><b>{verdict.review.san}</b> {CLASSES[verdict.review.cls].label.toLowerCase()}</p><p>{verdict.review.does}{isError(verdict.review.cls) && verdict.review.better ? ` ${verdict.review.better}` : ''}</p></>
              : <p>{live.plies.length < 2 ? (drill ? 'Your move. Use a hint if you get stuck.' : 'Your move.') : 'Your move. What does the last move attack?'}</p>}
            {hint === 1 && <p className="tipline">Look at the marked piece. Press Hint again to see the move.</p>}
            {threat && <p className="tipline">{threat === 'none' ? 'No immediate threat. You have a free hand.' : `The threat is ${threat.text}.`}</p>}
            {note && <p className="tipline">{note}</p>}
          </div>
        )}
        <Scoresheet plies={live.plies} startFen={live.startFen} current={shown} onPick={(i) => setView(i === last ? null : i)} />
        <div className="side-foot">
          <NavButtons current={shown} last={last} onPick={(i) => setView(i === last ? null : i)} />
          {!live.over && (
            <div className="buttons wrap">
              {live.coach && <><button disabled={turn !== live.me || !!hold} onClick={askHint}>Hint</button><button disabled={turn !== live.me || !!hold} onClick={askThreat}>Any threat?</button><button disabled={live.plies.length < (turn === live.me ? 2 : 1)} onClick={takeBack}>Take back</button></>}
              <button onClick={() => setFlipped(!flipped)}>Flip</button>
              {!drill && <button disabled={turn !== live.me} onClick={offerDraw}>Offer draw</button>}
              {confirm ? <><button className="danger" onClick={() => finish(live, { result: live.me === 'w' ? '0-1' : '1-0', ending: 'resignation' })}>Yes, resign</button><button onClick={() => setConfirm(false)}>Keep playing</button></> : <button onClick={() => (drill ? go('practice') : live.plies.length < 2 ? setLive(null) : setConfirm(true))}>{drill || live.plies.length < 2 ? 'Leave' : 'Resign'}</button>}
            </div>
          )}
          {live.coach && !live.over && <Switch on={settings.evalBar} onChange={(evalBar) => setSettings({ evalBar })}>Show evaluation bar{settings.evalBar && score ? ` (${formatScore(score)})` : ''}</Switch>}
        </div>
      </section>
    </div>
  );
}

function GameOver({ live, onAgain, onRetry }: { live: Live; onAgain: () => void; onRetry?: () => void }) {
  const { rating } = useData();
  const over = live.over!, draw = over.result === '1/2-1/2', won = over.result === (live.me === 'w' ? '1-0' : '0-1');
  const drill = live.drill ? ENDGAMES.find((e) => e.id === live.drill)! : null;
  const passed = drill && (drill.goal === 'win' ? won : won || draw);
  const saved = !live.drill && live.plies.length >= 2;
  return (
    <div className="coach over">
      <h3>{drill ? (passed ? 'Solved' : 'Not this time') : draw ? 'Draw' : won ? 'You won' : `${live.bot.name} won`}</h3>
      <p>{draw ? 'Drawn' : 'Decided'} by {over.ending}.{live.change !== undefined && ` Your rating is now ${rating.value} (${live.change >= 0 ? '+' : '−'}${Math.abs(live.change)}).`}{drill && !passed && ` ${drill.tip}`}</p>
      <div className="buttons">{saved && <button className="primary" onClick={() => go('review', live.id)}>Dissect this game</button>}{onRetry && <button className={passed ? undefined : 'primary'} onClick={onRetry}>{passed ? 'Play it again' : 'Try again'}</button>}<button className={passed ? 'primary' : undefined} onClick={onAgain}>{drill ? 'Back to practice' : 'New game'}</button></div>
    </div>
  );
}
