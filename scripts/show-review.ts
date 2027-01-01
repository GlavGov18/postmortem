// Prints a full text review of a PGN:  node scripts/show-review.ts "1. e4 e5 ..." [depth]
import { Chess } from 'chess.js';
import { nodeEngine } from './node-engine.ts';
import { EnginePool } from '../src/lib/engine.ts';
import { analyse, buildReview, CLASSES, isError, type Level } from '../src/lib/review.ts';

const chess = new Chess();
chess.loadPgn(process.argv[2]);
const moves = chess.history({ verbose: true }).map((m) => m.lan);
const pool = new EnginePool(() => nodeEngine(), 8);
const t = performance.now();
const a = await analyse(pool, new Chess().fen(), moves, (process.argv[3] ?? 'standard') as Level);
const t2 = performance.now();
const r = buildReview(moves, a!);
pool.close();
console.log(r.story, `\n[engine ${Math.round(t2 - t)}ms, text ${Math.round(performance.now() - t2)}ms, stored ${Math.round(JSON.stringify(a).length / 1024)}KB]`);
for (const m of r.moves) {
  console.log(`${m.label} ${CLASSES[m.cls].glyph} [${m.scoreText}] ${m.does}${m.threatens ? ` ${m.threatens}` : ''}`);
  if (m.why) console.log(`    WHY ${m.why}`);
  if (isError(m.cls) && m.line) console.log(`    LINE ${m.line}`);
  if (m.better) console.log(`    BETTER ${m.better}`);
}
for (const [n, s] of [['White', r.white], ['Black', r.black]] as const) console.log(n, s.accuracy.toFixed(1), JSON.stringify(s.phases, (_, v) => (typeof v === 'number' ? Math.round(v) : v)), Object.entries(s.counts).filter(([, v]) => v).map(([k, v]) => `${k}:${v}`).join(' '));
console.log(JSON.stringify(r.lessons, null, 1));
