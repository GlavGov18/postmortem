import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Engine, type Transport } from '../src/lib/engine.ts';

const path = fileURLToPath(new URL('../node_modules/stockfish/bin/stockfish-19-lite-single.js', import.meta.url));

/** The same engine build the app uses, running as a child process. */
export function nodeEngine(options: Record<string, string | number> = {}): Engine {
  const child = spawn(process.execPath, [path], { stdio: ['pipe', 'pipe', 'ignore'] });
  const rl = createInterface({ input: child.stdout });
  const io: Transport = {
    send: (c) => void child.stdin.write(c + '\n'),
    listen: (cb) => void rl.on('line', cb),
    close: () => void child.kill(),
  };
  return new Engine(io, options);
}
