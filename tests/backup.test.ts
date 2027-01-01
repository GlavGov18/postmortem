import { describe, expect, test } from 'vitest';
import { readBackup } from '../src/lib/store.ts';

const game = { id: 'a', date: 1, white: 'You', black: 'Bram', me: 'w', result: '1-0', ending: 'checkmate', moves: ['e2e4', 'e7e5'], source: 'bot' };
const drill = { id: 'a-1', gameId: 'a', ply: 1, fen: '8/8/8/8/8/8/8/K1k5 w - - 0 1', played: 'a1a2', playedSan: 'Ka2', best: 'a1b1', accept: ['a1b1'], motif: null, loss: 20, step: 0, due: 5, seen: 0, solved: 0 };
const good = { version: 1, games: [game], drills: [drill], rating: { value: 900, games: 1, history: [[1, 900]] }, endgames: { rook: 2 }, settings: { sound: false, level: 'deep', customElo: 1200 } };

describe('backup files', () => {
  test('a backup comes back complete, with defaults for anything missing', () => {
    const d = readBackup(JSON.stringify(good));
    expect(d).toMatchObject(good);
    expect(d.settings.clock).toBe('none');
    expect(readBackup(JSON.stringify(d))).toEqual(d);
    expect(readBackup('{"version":1,"games":[]}').rating.value).toBe(800);
  });
  test('settings of the wrong kind are left out', () => {
    const d = readBackup(JSON.stringify({ ...good, settings: { sound: 'loud', level: 'extreme', customElo: '9', surprise: 1 } }));
    expect(d.settings).toMatchObject({ sound: true, level: 'standard', customElo: 1000 });
    expect(d.settings).not.toHaveProperty('surprise');
  });
  test.each([
    ['not JSON', 'hello'], ['empty', ''], ['null', 'null'], ['a list', '[]'], ['other JSON', '{"name":"x"}'], ['a future version', '{"version":2,"games":[]}'],
    ['games without moves', JSON.stringify({ version: 1, games: [{ ...game, moves: undefined }] })], ['a broken drill', JSON.stringify({ ...good, drills: [{}] })], ['a broken rating', JSON.stringify({ ...good, rating: { value: 'high' } })],
  ])('%s is refused', (_, text) => { expect(() => readBackup(text)).toThrow('not a Postmortem backup'); });
});
