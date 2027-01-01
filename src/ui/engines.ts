// Engine instances for the browser. Each is created the first time it is needed.
import { Engine, EnginePool, type Transport } from '../lib/engine.ts';

function worker(file: string): Transport {
  const w = new Worker(`${import.meta.env.BASE_URL}engine/${file}`);
  return {
    send: (c) => w.postMessage(c),
    listen: (cb) => w.addEventListener('message', (e) => { if (typeof e.data === 'string') for (const l of e.data.split('\n')) cb(l); }),
    close: () => w.terminate(),
  };
}

const cores = navigator.hardwareConcurrency || 4;
const fast = () => new Engine(worker('stockfish-19-lite-single.js'), { Hash: 32 });

let bot: Engine | undefined, live: Engine | undefined, full: Engine | undefined, pool: EnginePool | undefined;
/** Plays for the opponent. */
export const botEngine = () => (bot ??= fast());
/** Evaluates the position on screen. */
export const liveEngine = () => (live ??= fast());
/** Reviews whole games, several positions at once. Leaves a few cores for everything else. */
export const reviewPool = () => (pool ??= new EnginePool(fast, Math.max(1, Math.min(8, Math.floor(cores / 2)))));

export const canRunFull = typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated;
/** The full-size network on several threads: slower to load, strongest. */
export const fullEngine = () => (full ??= new Engine(worker('stockfish-19.js'), { Hash: 256, Threads: Math.max(1, Math.min(8, Math.floor(cores / 2))) }));
export function closeFull() { full?.close(); full = undefined; }
