import { useMemo, useState } from 'react';
import { schedule, update, useData, type Drill } from '../lib/store.ts';
import { Board } from './Board.tsx';
import { ENDGAMES } from './endgames.ts';
import { day } from './parts.tsx';
import { go } from './route.ts';
import { Solve } from './Solve.tsx';

const THEME: Record<string, string> = {
  hanging: 'Loose pieces', fork: 'Forks', pin: 'Pins', skewer: 'Skewers', discovered: 'Discovered attacks', defender: 'Removing the defender', trapped: 'Trapped pieces', promotion: 'Promotion',
  mate: 'Mating attacks', backrank: 'Back-rank mates', missedmate: 'Missed checkmates', ignoredthreat: 'Ignored threats', material: 'Winning material', missed: 'Missed chances',
  castling: 'King safety', kingshield: 'King safety', tempo: 'Development', earlyqueen: 'Development', rim: 'Piece placement', retreat: 'Piece placement', pawns: 'Pawn structure', trade: 'Trades',
};
export const theme = (m: string | null) => THEME[m ?? ''] ?? 'Better plans';

export function Practice() {
  const { drills, games, endgames } = useData();
  const [queue, setQueue] = useState<Drill[] | null>(null);
  const [i, setI] = useState(0);
  const now = Date.now();
  const due = useMemo(() => drills.filter((d) => d.due <= now).sort((a, b) => a.step - b.step || b.loss - a.loss), [drills]); // eslint-disable-line
  const next = drills.filter((d) => d.due > now).sort((a, b) => a.due - b.due)[0];

  if (queue && queue[i]) {
    const d = queue[i], g = games.find((x) => x.id === d.gameId);
    return <Solve key={d.id} title={`Position ${i + 1} of ${queue.length}`} puzzle={{ fen: d.fen, best: d.best, accept: d.accept, playedSan: d.playedSan, label: g ? `${g.white} – ${g.black}, ${day(g.date)}` : theme(d.motif) }}
      onDone={(ok) => update((s) => ({ drills: s.drills.map((x) => (x.id === d.id ? schedule(x, ok) : x)) }))}
      footer={(done) => <div className="buttons wrap"><button className="primary" disabled={!done} onClick={() => setI(i + 1)}>{i + 1 < queue.length ? 'Next position' : 'Finish'}</button>{g && done && <button onClick={() => go('review', g.id, String(d.ply))}>See it in the game</button>}<button onClick={() => setQueue(null)}>Stop</button></div>} />;
  }
  const counts = Object.entries(due.reduce<Record<string, number>>((t, d) => ({ ...t, [theme(d.motif)]: (t[theme(d.motif)] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
  return (
    <div className="page">
      <header><h1>Practice</h1><p>Your own mistakes, brought back until you get them right. Each one returns after 1, 3, 7, 16 and 35 days.</p></header>
      <div className="paper due">
        {due.length ? (
          <>
            <div><strong>{due.length}</strong><span>{due.length === 1 ? 'position is' : 'positions are'} ready</span></div>
            <ul>{counts.slice(0, 5).map(([t, n]) => <li key={t}>{t} <b>{n}</b></li>)}</ul>
            <button className="primary big" onClick={() => { setQueue(due.slice(0, 10)); setI(0); }}>Start {Math.min(10, due.length)}</button>
          </>
        ) : <p>{queue ? 'Done for now. ' : ''}{next ? `Nothing is due. The next position comes back ${next.due - now < 86_400_000 ? 'later today' : `on ${day(next.due)}`}.` : 'Nothing here yet. Finish a game and dissect it, and your mistakes turn into practice positions.'} {!next && <button className="link" onClick={() => go('play')}>Play a game</button>}</p>}
      </div>
      <h2 className="on-table">Endgames worth knowing</h2>
      <p className="on-table">Play them out against the full engine. It will defend as well as possible.</p>
      <div className="cards">
        {ENDGAMES.map((e) => (
          <button key={e.id} className="card" onClick={() => go('play', e.id)}>
            <Board fen={e.fen} flipped={e.fen.split(' ')[1] === 'b'} />
            <span><b>{e.name}</b><small>{e.task}</small><em>{endgames[e.id] ? `Solved ${endgames[e.id]}×` : e.goal === 'win' ? 'Goal: win' : 'Goal: draw'}</em></span>
          </button>
        ))}
      </div>
    </div>
  );
}
