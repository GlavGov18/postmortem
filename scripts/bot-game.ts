// Plays one bot-vs-bot game and prints the PGN moves:  node scripts/bot-game.ts 700 900
import { Chess } from 'chess.js';
import { nodeEngine } from './node-engine.ts';
import { botMove, customBot } from '../src/lib/bots.ts';
const [w, b] = process.argv.slice(2, 4).map(Number);
const chess = new Chess(), e = nodeEngine();
await e.ready;
while (!chess.isGameOver() && chess.moveNumber() < 120) chess.move((await botMove(e, chess, customBot(chess.turn() === 'w' ? w : b)))!);
e.close();
console.log(chess.pgn().split('\n').filter((l) => !l.startsWith('[')).join(' ').trim());
