// UCI wrapper around Stockfish. Transport-agnostic, so the same code runs in a
// browser Worker and in Node (calibration scripts and tests).

/** A score from White's point of view. Exactly one of cp / mate is set. */
export interface Score { cp: number | null; mate: number | null }

export interface Line extends Score { rank: number; depth: number; pv: string[] }

export interface SearchRequest {
  fen: string;
  depth?: number;
  nodes?: number;
  movetime?: number;
  infinite?: boolean;
  multipv?: number;
  /** Limit playing strength with Stockfish's own UCI_Elo (1320-3190). */
  uciElo?: number | null;
}

export interface SearchResult { best: string | null; lines: Line[]; depth: number; stopped: boolean }

export interface Transport {
  send(cmd: string): void;
  listen(cb: (line: string) => void): void;
  close(): void;
}

interface Job {
  req: SearchRequest;
  onInfo?: (lines: Line[], depth: number) => void;
  resolve: (r: SearchResult | null) => void;
  lines: Map<number, Line>;
  depth: number;
  stopped: boolean;
}

export function parseInfo(text: string, whiteToMove: boolean): Line | null {
  if (!text.startsWith('info ') || !text.includes(' pv ') || / (lower|upper)bound /.test(text)) return null;
  const score = / score (cp|mate) (-?\d+)/.exec(text);
  const depth = / depth (\d+)/.exec(text);
  if (!score || !depth) return null;
  const sign = whiteToMove ? 1 : -1;
  const value = Number(score[2]) * sign || 0;
  return {
    rank: Number(/ multipv (\d+)/.exec(text)?.[1] ?? 1),
    depth: Number(depth[1]),
    cp: score[1] === 'cp' ? value : null,
    mate: score[1] === 'mate' ? value : null,
    pv: text.slice(text.indexOf(' pv ') + 4).trim().split(/\s+/),
  };
}

export class Engine {
  readonly ready: Promise<void>;
  #io: Transport;
  #options = new Map<string, string>();
  #current: Job | null = null;
  #pending: Job | null = null;
  #isReady = false;
  #closed = false;

  constructor(io: Transport, options: Record<string, string | number> = {}) {
    this.#io = io;
    this.ready = new Promise((resolve) => {
      io.listen((line) => {
        if (line === 'uciok') {
          for (const [k, v] of Object.entries(options)) this.#set(k, String(v));
          io.send('isready');
        } else if (line === 'readyok' && !this.#isReady) {
          this.#isReady = true;
          resolve();
          this.#next();
        } else this.#onLine(line);
      });
    });
    io.send('uci');
  }

  /**
   * Starts a search. Only one runs at a time: a newer request stops the running
   * one, and replaces any request still waiting (that one resolves to null).
   */
  search(req: SearchRequest, onInfo?: Job['onInfo']): Promise<SearchResult | null> {
    return new Promise((resolve) => {
      if (this.#closed) return resolve(null);
      this.#pending?.resolve(null);
      this.#pending = { req, onInfo, resolve, lines: new Map(), depth: 0, stopped: false };
      if (this.#current) this.stop();
      else this.#next();
    });
  }

  stop() {
    if (this.#current && !this.#current.stopped) {
      this.#current.stopped = true;
      this.#io.send('stop');
    }
  }

  /** Stops everything, including a request that has not started yet. */
  cancel() {
    this.#pending?.resolve(null);
    this.#pending = null;
    this.stop();
  }

  close() {
    this.#closed = true;
    this.#pending?.resolve(null);
    this.#current?.resolve(null);
    this.#pending = this.#current = null;
    this.#io.close();
  }

  #set(name: string, value: string) {
    if (this.#options.get(name) === value) return;
    this.#options.set(name, value);
    this.#io.send(`setoption name ${name} value ${value}`);
  }

  #next() {
    if (!this.#isReady || this.#current || !this.#pending) return;
    const job = (this.#current = this.#pending);
    this.#pending = null;
    const { req } = job;
    this.#set('MultiPV', String(req.multipv ?? 1));
    this.#set('UCI_LimitStrength', req.uciElo ? 'true' : 'false');
    if (req.uciElo) this.#set('UCI_Elo', String(Math.round(req.uciElo)));
    this.#io.send(`position fen ${req.fen}`);
    let go = 'go';
    if (req.infinite) go += ' infinite';
    if (req.depth) go += ` depth ${req.depth}`;
    if (req.nodes) go += ` nodes ${req.nodes}`;
    if (req.movetime) go += ` movetime ${req.movetime}`;
    this.#io.send(go);
  }

  #onLine(text: string) {
    const job = this.#current;
    if (!job) return;
    if (text.startsWith('bestmove')) {
      const best = text.split(/\s+/)[1];
      this.#current = null;
      job.resolve({
        best: !best || best === '(none)' ? null : best,
        lines: [...job.lines.values()].sort((a, b) => a.rank - b.rank),
        depth: job.depth,
        stopped: job.stopped,
      });
      this.#next();
      return;
    }
    const line = parseInfo(text, job.req.fen.split(' ')[1] === 'w');
    if (!line) return;
    job.lines.set(line.rank, line);
    if (line.rank === 1) job.depth = line.depth;
    job.onInfo?.([...job.lines.values()].sort((a, b) => a.rank - b.rank), job.depth);
  }
}

/** Runs many independent searches across several engines at once. */
export class EnginePool {
  #engines: Engine[];
  #idle: Engine[];
  #queue: { req: SearchRequest; resolve: (r: SearchResult | null) => void }[] = [];

  constructor(make: () => Engine, size: number) {
    this.#engines = Array.from({ length: size }, make);
    this.#idle = [...this.#engines];
  }

  run(req: SearchRequest): Promise<SearchResult | null> {
    return new Promise((resolve) => {
      this.#queue.push({ req, resolve });
      this.#pump();
    });
  }

  clear() {
    for (const job of this.#queue.splice(0)) job.resolve(null);
  }

  close() {
    this.clear();
    for (const e of this.#engines) e.close();
  }

  #pump() {
    while (this.#queue.length && this.#idle.length) {
      const engine = this.#idle.pop()!;
      const job = this.#queue.shift()!;
      engine.search(job.req).then((r) => {
        this.#idle.push(engine);
        job.resolve(r);
        this.#pump();
      });
    }
  }
}

// ---------------------------------------------------------------- score maths

/** Winning chances in percent (0-100) for White. Lichess's published curve. */
export function winWhite(s: Score): number {
  if (s.mate !== null) return s.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, s.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

export const winFor = (s: Score, color: 'w' | 'b') => (color === 'w' ? winWhite(s) : 100 - winWhite(s));

/** One sortable number for a side: mates beat any centipawn score. */
export function valueFor(s: Score, color: 'w' | 'b'): number {
  const v = s.mate !== null ? Math.sign(s.mate) * (100_000 - Math.abs(s.mate) * 100) : (s.cp ?? 0);
  return color === 'w' ? v : -v;
}

export function formatScore(s: Score): string {
  if (s.mate !== null) return s.mate === 0 ? '#' : `${s.mate < 0 ? '−' : ''}M${Math.abs(s.mate)}`;
  const v = (s.cp ?? 0) / 100;
  return v === 0 ? '0.0' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(Math.abs(v) >= 10 ? 0 : 1)}`;
}
