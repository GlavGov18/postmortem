// Reviews bot-vs-bot games at each strength so the app can say "you played this
// game about as accurately as the 1100 bot".  node scripts/accuracy.ts [seconds=60] [workers=10] [--write]
import { Chess } from 'chess.js';
import { writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { nodeEngine } from './node-engine.ts';
import { botMove, customBot } from '../src/lib/bots.ts';
import { EnginePool } from '../src/lib/engine.ts';
import { analyse, buildReview } from '../src/lib/review.ts';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const seconds = Number(args[0] ?? 60), workers = Number(args[1] ?? 10);
const ELOS = [300, 500, 700, 900, 1100, 1300, 1500, 1700, 1900, 2100, 2400, 2800];

if (!isMainThread) {
  const { end, index } = workerData as { end: number; index: number };
  const e = nodeEngine();
  await e.ready;
  const pool = new EnginePool(() => e, 1);
  for (let n = index; Date.now() < end; n += workers) {
    const elo = ELOS[n % ELOS.length], bot = customBot(elo), chess = new Chess();
    while (!chess.isGameOver() && chess.moveNumber() <= 60) chess.move((await botMove(e, chess, bot))!);
    const moves = chess.history({ verbose: true }).map((m) => m.lan);
    const r = buildReview(moves, (await analyse(pool, new Chess().fen(), moves, 'quick'))!);
    if (moves.length >= 20) parentPort!.postMessage([elo, r.white.accuracy, r.black.accuracy]);
  }
  e.close();
  process.exit();
}

const seen = new Map<number, number[]>(ELOS.map((e) => [e, []]));
const end = Date.now() + seconds * 1000;
await Promise.all(Array.from({ length: workers }, (_, index) => new Promise<void>((done, fail) => {
  const w = new Worker(new URL(import.meta.url), { argv: process.argv.slice(2), workerData: { end, index } });
  w.on('message', ([elo, a, b]: number[]) => void seen.get(elo)!.push(a, b));
  w.on('error', fail);
  w.on('exit', () => done());
})));
const rows = ELOS.map((e): [number, number] => { const a = seen.get(e)!; const m = a.reduce((x, y) => x + y, 0) / a.length; console.log(e, 'accuracy', m.toFixed(1), 'sd', Math.sqrt(a.reduce((t, x) => t + (x - m) ** 2, 0) / a.length).toFixed(1), 'n', a.length); return [e, +m.toFixed(1)]; });
if (process.argv.includes('--write')) {
  // Best-fitting curve that never goes down: average neighbours that are out of order.
  const blocks = rows.map(([e, v]) => ({ elos: [e], sum: v, n: 1 }));
  for (let i = 1; i < blocks.length;) {
    const a = blocks[Math.max(0, i - 1)], b = blocks[i];
    if (i > 0 && a.sum / a.n >= b.sum / b.n) { blocks.splice(i - 1, 2, { elos: [...a.elos, ...b.elos], sum: a.sum + b.sum, n: a.n + b.n }); i = Math.max(1, i - 1); } else i++;
  }
  let k = 0;
  for (const b of blocks) for (let j = 0; j < b.elos.length; j++) rows[k++][1] = +(b.sum / b.n + j * 0.1).toFixed(1);
  writeFileSync(new URL('../src/lib/accuracy-table.ts', import.meta.url), `// Bot Elo -> average review accuracy, measured by scripts/accuracy.ts. Do not edit by hand.\nexport const ACCURACY: [elo: number, accuracy: number][] = ${JSON.stringify(rows)};\n`);
}
