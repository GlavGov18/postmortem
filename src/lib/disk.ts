// Where your data is kept: in a file, through the local server, or inside the browser
// when Postmortem runs as a plain web page (built with "npm run build:web").

/** True in the version that runs as a web page, without the local server. */
export const WEB: boolean = import.meta.env?.MODE === 'web';

interface Disk { read(): Promise<unknown>; write(data: unknown): Promise<void> }

const file: Disk = {
  async read() {
    const r = await fetch('/api/data');
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  },
  async write(data) {
    const r = await fetch('/api/data', { method: 'PUT', body: JSON.stringify(data) });
    if (!r.ok) throw new Error(String(r.status));
  },
};

/** Runs one request in the browser's database, which has room for far more games than localStorage. */
async function database<T>(mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('postmortem', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('saved');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction('saved', mode), r = ask(t.objectStore('saved'));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  } finally { db.close(); }
}
const browser: Disk = {
  read: async () => (await database('readonly', (s) => s.get('data'))) ?? null,
  write: async (data) => { await database('readwrite', (s) => s.put(data, 'data')); },
};

export const disk = WEB ? browser : file;
