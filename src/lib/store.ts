// Everything the app remembers. Where it is saved is up to disk.ts, with the
// browser's small storage as a fallback.
import { useSyncExternalStore } from 'react';
import type { Color } from './board.ts';
import { disk, WEB } from './disk.ts';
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
    const saved = (await disk.read()) as Partial<Data> | null, unsaved = localStorage.getItem(UNSAVED);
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
  const sent = data;
  const before = status;
  if (status !== 'browser') {
    try { await disk.write(sent); status = 'ok'; } catch { status = 'error'; }
    if (status === 'ok' && data === sent) { dirty = false; localStorage.removeItem(UNSAVED); }
  } else {
    try { localStorage.setItem(KEY, JSON.stringify(sent)); } catch { status = 'error'; }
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
export const saveGame = (g: GameRecord) => { keep(); update((d) => ({ games: d.games.some((x) => x.id === g.id) ? d.games.map((x) => (x.id === g.id ? g : x)) : [g, ...d.games] })); };
/** Asks the browser not to clear the saved games when it runs short of space. */
function keep() { if (WEB) void navigator.storage?.persist?.().catch(() => {}); }

// ---------------------------------------------------------------- backup

const LEVEL = ['quick', 'standard', 'deep'];
/** Reads a backup file. Throws when it is not one, so a wrong file can never replace your games. */
export function readBackup(text: string): Data {
  let raw: Partial<Data> | null;
  try { raw = JSON.parse(text); } catch { raw = null; }
  const strings = (a: unknown) => Array.isArray(a) && a.every((x) => typeof x === 'string');
  const good = raw?.version === 1 && Array.isArray(raw.games) && Array.isArray(raw.drills ?? [])
    && raw.games.every((g) => typeof g?.id === 'string' && typeof g.date === 'number' && typeof g.white === 'string' && typeof g.black === 'string' && strings(g.moves))
    && (raw.drills ?? []).every((d) => typeof d?.id === 'string' && typeof d.fen === 'string' && typeof d.due === 'number' && strings(d.accept))
    && (raw.rating === undefined || (typeof raw.rating?.value === 'number' && Array.isArray(raw.rating.history)));
  if (!good) throw new Error('That is not a Postmortem backup.');
  const base = fresh(), known = Object.entries(raw!.settings ?? {}).filter(([k, v]) => typeof v === typeof base.settings[k as keyof Settings] && (k !== 'level' || LEVEL.includes(v as string)));
  return merge({ version: 1, games: raw!.games, drills: raw!.drills ?? [], rating: raw!.rating ?? base.rating, endgames: raw!.endgames ?? {}, settings: { ...base.settings, ...Object.fromEntries(known) } });
}
export const restore = (d: Data) => { keep(); update(() => d); };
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
  // Phones can end a page in the background without a word, so save as soon as it is out of sight.
  if (WEB) document.addEventListener('visibilitychange', () => { if (document.hidden && timer) { clearTimeout(timer); void flush(); } });
  // Tells the local server that a window is open.
  if (!WEB) new EventSource('/api/alive');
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
