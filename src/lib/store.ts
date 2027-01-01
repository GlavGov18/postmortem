// Everything the app remembers. Saved to data/postmortem.json through the local
// server, with the browser's own storage as a fallback.
import { useSyncExternalStore } from 'react';
import type { Color } from './board.ts';
import type { Analysis } from './review.ts';

export type Result = '1-0' | '0-1' | '1/2-1/2' | '*';
export interface GameRecord {
  id: string;
  date: number;
  white: string;
  black: string;
  /** The side you played, or null for other people's games. */
  me: Color | null;
  result: Result;
  ending: string;
  moves: string[];
  startFen?: string;
  source: 'bot' | 'import' | 'analysis';
  botElo?: number;
  rated?: boolean;
  /** Milliseconds left after each ply, when a clock was used. */
  clocks?: number[];
  opening?: string;
  analysis?: Analysis;
  /** Cached headline numbers so lists do not need the full review. */
  summary?: { white: number; black: number; errors: Record<string, number>; phases: Partial<Record<'opening' | 'middlegame' | 'endgame', number>> };
  externalId?: string;
}

/** A position you got wrong, scheduled for practice. */
export interface Drill {
  id: string;
  gameId: string;
  ply: number;
  fen: string;
  played: string;
  playedSan: string;
  best: string;
  accept: string[];
  motif: string | null;
  loss: number;
  /** Spaced-repetition step, 0 = new. */
  step: number;
  due: number;
  seen: number;
  solved: number;
}

export interface Settings {
  sound: boolean;
  coach: boolean;
  evalBar: boolean;
  level: 'quick' | 'standard' | 'deep';
  lastBot: string;
  customElo: number;
  color: 'w' | 'b' | 'random';
  clock: string;
  username: { chesscom: string; lichess: string };
}

export interface Data { version: 1; games: GameRecord[]; drills: Drill[]; rating: { value: number; games: number; history: [date: number, value: number][] }; endgames: Record<string, number>; settings: Settings }

const fresh = (): Data => ({
  version: 1, games: [], drills: [], rating: { value: 800, games: 0, history: [] }, endgames: {},
  settings: { sound: true, coach: true, evalBar: false, level: 'standard', lastBot: 'bram', customElo: 1000, color: 'w', clock: 'none', username: { chesscom: '', lichess: '' } },
});

let data = fresh();
const listeners = new Set<() => void>();
const KEY = 'postmortem', UNSAVED = 'postmortem-unsaved';
let timer: ReturnType<typeof setTimeout> | undefined;
let status: 'ok' | 'browser' | 'error' = 'ok';
/** False until a load succeeds, so a failed load can never overwrite the saved file. */
let loaded = false;
/** True while there are changes the file does not have yet. */
let dirty = false;

function merge(raw: Partial<Data> | null): Data {
  const base = fresh();
  return raw ? { ...base, ...raw, settings: { ...base.settings, ...raw.settings } } : base;
}

export async function loadData(): Promise<void> {
  const known = data;
  try {
    const r = await fetch('/api/data');
    if (!r.ok) throw new Error(String(r.status));
    const saved = await r.json(), unsaved = localStorage.getItem(UNSAVED);
    if (data !== known) return; // something changed while we were reading: ours is newer
    data = merge(unsaved ? JSON.parse(unsaved) : saved);
    if (unsaved) { dirty = true; timer = setTimeout(flush, 0); }
  } catch {
    if (loaded) return; // a failed refresh must not throw away what is on screen
    status = 'browser';
    try { data = merge(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { /* start fresh */ }
  }
  loaded = true;
  listeners.forEach((l) => l());
}

async function flush() {
  timer = undefined;
  if (!loaded) return;
  const sent = data, body = JSON.stringify(sent);
  const before = status;
  if (status !== 'browser') {
    try { status = (await fetch('/api/data', { method: 'PUT', body })).ok ? 'ok' : 'error'; } catch { status = 'error'; }
    if (status === 'ok' && data === sent) { dirty = false; localStorage.removeItem(UNSAVED); }
  } else {
    try { localStorage.setItem(KEY, body); } catch { status = 'error'; }
  }
  if (status === 'error') timer = setTimeout(flush, 5000);
  if (status !== before) listeners.forEach((l) => l());
}

/** Applies a change and saves shortly afterwards. */
export function update(change: (d: Data) => Partial<Data>) {
  data = { ...data, ...change(data) };
  dirty = true;
  listeners.forEach((l) => l());
  clearTimeout(timer);
  timer = setTimeout(flush, 400);
}
export const setSettings = (s: Partial<Settings>) => update((d) => ({ settings: { ...d.settings, ...s } }));
export const saveGame = (g: GameRecord) => update((d) => ({ games: d.games.some((x) => x.id === g.id) ? d.games.map((x) => (x.id === g.id ? g : x)) : [g, ...d.games] }));
export const getData = () => data;
export const saveStatus = () => status;

const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); };
export const useData = () => useSyncExternalStore(subscribe, () => data);
export const useSaveStatus = () => useSyncExternalStore(subscribe, () => status);

if (typeof window !== 'undefined') {
  // Another window may have saved meanwhile; pick that up unless we have unsaved changes of our own.
  window.addEventListener('focus', () => { if (loaded && !dirty && status === 'ok') void loadData(); });
  // Closing the window right after a change: keep it in the browser, the next start saves it to the file.
  window.addEventListener('pagehide', () => { if (loaded && dirty && status !== 'browser') try { localStorage.setItem(UNSAVED, JSON.stringify(data)); } catch { /* storage is full */ } });
  // Tells the local server that a window is open.
  new EventSource('/api/alive');
}

// ---------------------------------------------------------------- rating and practice

/** Standard Elo update, with bigger steps for the first games. */
export function rate(rating: Data['rating'], opponent: number, score: number): Data['rating'] {
  const k = rating.games < 8 ? 80 : rating.games < 20 ? 40 : 24;
  const expected = 1 / (1 + 10 ** ((opponent - rating.value) / 400));
  const value = Math.max(100, Math.round(rating.value + k * (score - expected)));
  return { value, games: rating.games + 1, history: [...rating.history, [Date.now(), value]] };
}

const DAY = 86_400_000;
const STEPS = [0, 1, 3, 7, 16, 35, 90];
export function schedule(d: Drill, correct: boolean, now = Date.now()): Drill {
  const step = correct ? Math.min(d.step + 1, STEPS.length - 1) : 0;
  return { ...d, step, seen: d.seen + 1, solved: d.solved + (correct ? 1 : 0), due: correct ? now + STEPS[step] * DAY : now + 10 * 60_000 };
}
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
