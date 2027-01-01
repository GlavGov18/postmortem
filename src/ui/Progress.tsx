import { useEffect, useRef, useState } from 'react';
import { setSettings, useData } from '../lib/store.ts';
import { Choice, day, Switch } from './parts.tsx';
import { theme } from './Practice.tsx';
import { go } from './route.ts';

export function Progress() {
  const { games, rating, drills, settings } = useData();
  const reviewed = games.filter((g) => g.me && g.summary).sort((a, b) => a.date - b.date);
  const recent = reviewed.slice(-20);
  const acc = (g: (typeof games)[number]) => (g.me === 'w' ? g.summary!.white : g.summary!.black);
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const phases = (['opening', 'middlegame', 'endgame'] as const).map((p) => ({ p, v: avg(recent.flatMap((g) => (g.summary!.phases[p] !== undefined ? [g.summary!.phases[p]!] : []))) }));
  const weakest = phases.filter((x) => x.v !== null).sort((a, b) => a.v! - b.v!)[0];
  const slips: Record<string, number> = {};
  for (const g of recent) for (const [k, n] of Object.entries(g.summary!.errors)) slips[theme(k)] = (slips[theme(k)] ?? 0) + n;
  const top = Object.entries(slips).sort((a, b) => b[1] - a[1]).slice(0, 7), max = top[0]?.[1] ?? 1;
  const played = games.filter((g) => g.me && g.result !== '*');
  const won = played.filter((g) => g.result === (g.me === 'w' ? '1-0' : '0-1')).length, drawn = played.filter((g) => g.result === '1/2-1/2').length;
  return (
    <div className="page">
      <header><h1>Progress</h1><p>{reviewed.length ? `Based on your last ${recent.length} reviewed ${recent.length === 1 ? 'game' : 'games'}.` : 'Play and dissect a few games and your patterns will show up here.'}</p></header>
      <div className="stats">
        <div><strong>{rating.value}</strong><span>{rating.games ? `Rating after ${rating.games} rated ${rating.games === 1 ? 'game' : 'games'}` : 'Starting rating'}</span></div>
        <div><strong>{recent.length ? avg(recent.map(acc))!.toFixed(0) + '%' : '–'}</strong><span>Average accuracy</span></div>
        <div><strong>{won}–{drawn}–{played.length - won - drawn}</strong><span>Won, drawn, lost</span></div>
        <div><strong>{drills.filter((d) => d.step >= 3).length}<small>/{drills.length}</small></strong><span>Mistakes mastered</span></div>
      </div>
      <div className="two">
        <section className="paper pad"><h2>Accuracy by game</h2>{reviewed.length > 1 ? <LineChart points={reviewed.slice(-40).map((g) => ({ v: acc(g), label: `${g.white} – ${g.black}, ${day(g.date)}`, id: g.id }))} unit="%" floor={40} ceil={100} /> : <p className="dim">Needs two reviewed games.</p>}</section>
        <section className="paper pad"><h2>Rating</h2>{rating.history.length > 1 ? <LineChart points={rating.history.slice(-60).map(([t, v]) => ({ v, label: day(t) }))} unit="" /> : <p className="dim">Play two rated games (coach off) to see a trend.</p>}</section>
        <section className="paper pad"><h2>Where the mistakes come from</h2>{top.length ? <div className="bars">{top.map(([k, n]) => <div key={k}><span>{k}</span><div><i style={{ width: `${(n / max) * 100}%` }} /></div><b>{n}</b></div>)}</div> : <p className="dim">No mistakes on record yet.</p>}</section>
        <section className="paper pad"><h2>Accuracy by phase</h2>{weakest ? <><div className="bars">{phases.map(({ p, v }) => <div key={p}><span>{p[0].toUpperCase() + p.slice(1)}</span><div><i style={{ width: `${v ?? 0}%` }} /></div><b>{v === null ? '–' : Math.round(v)}</b></div>)}</div><p>{phases.filter((x) => x.v !== null).length > 1 ? `Your ${weakest.p} costs you the most.` : ''} {weakest.p === 'endgame' && <button className="link" onClick={() => go('practice')}>Practise endgames</button>}</p></> : <p className="dim">Shows your opening, middlegame and endgame side by side.</p>}</section>
      </div>
      <section className="paper pad settings"><h2>Settings</h2>
        <Switch on={settings.sound} onChange={(sound) => setSettings({ sound })}>Move sounds</Switch>
        <div className="field"><span>Review depth</span><Choice label="Review depth" value={settings.level} onChange={(level) => setSettings({ level })} options={[['quick', 'Quick'], ['standard', 'Standard'], ['deep', 'Deep']]} /></div>
      </section>
    </div>
  );
}

function LineChart({ points, unit, floor, ceil }: { points: { v: number; label: string; id?: string }[]; unit: string; floor?: number; ceil?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(480);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => { const ro = new ResizeObserver(([e]) => setW(Math.max(200, e.contentRect.width))); ro.observe(ref.current!); return () => ro.disconnect(); }, []);
  const H = 190, L = 40, R = 46, T = 14, B = 12;
  const lo = Math.min(...points.map((p) => p.v)), hi = Math.max(...points.map((p) => p.v));
  const step = ceil ? 20 : Math.max(50, Math.ceil((hi - lo) / 3 / 50) * 50);
  const min = ceil ? Math.min(floor!, Math.floor(lo / 20) * 20) : Math.floor(lo / step) * step, maxV = ceil ?? Math.max(min + step, Math.ceil(hi / step) * step);
  const x = (i: number) => L + (i / (points.length - 1)) * (w - L - R), y = (v: number) => T + (1 - (v - min) / (maxV - min)) * (H - T - B);
  const ticks: number[] = [];
  for (let t = min; t <= maxV; t += step) ticks.push(t);
  const near = (e: { clientX: number }) => { const r = ref.current!.getBoundingClientRect(); return Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left - L) / (w - L - R)) * (points.length - 1)))); };
  const end = points.length - 1, h = hover !== null ? points[hover] : null;
  return (
    <div className="chart">
      <svg ref={ref} height={H} role="img" aria-label={`Line chart, latest value ${Math.round(points[end].v)}${unit}`} onPointerMove={(e) => setHover(near(e))} onPointerLeave={() => setHover(null)} onClick={(e) => { const p = points[near(e)]; if (p.id) go('review', p.id); }} style={{ cursor: points[0].id ? 'pointer' : undefined }}>
        {ticks.map((t) => <g key={t}><line x1={L} x2={w - R} y1={y(t)} y2={y(t)} className="c-grid" /><text x={L - 8} y={y(t)} dy=".35em" textAnchor="end">{t}</text></g>)}
        <polyline points={points.map((p, i) => `${x(i)},${y(p.v)}`).join(' ')} className="c-line" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="c-cross" />}
        <circle cx={x(hover ?? end)} cy={y(points[hover ?? end].v)} r={4.5} className="c-dot" />
        {hover === null && <text x={x(end) + 9} y={y(points[end].v)} dy=".35em" className="c-end">{Math.round(points[end].v)}{unit}</text>}
      </svg>
      {h && hover !== null && <div className="tip" style={{ left: `clamp(90px, ${x(hover)}px, calc(100% - 90px))` }}><b>{Math.round(h.v)}{unit}</b><br />{h.label}</div>}
    </div>
  );
}
