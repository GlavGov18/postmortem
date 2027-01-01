// Turns the npm "chess-openings" dataset (WTFPL) into a compact lookup:
// "board turn castling" -> "ECO|Name". Parsed as text, never executed.
//   node scripts/build-openings.mjs <path to eco.js>
import { readFileSync, writeFileSync } from 'node:fs';
const src = readFileSync(process.argv[2], 'utf8');
const out = {};
const re = /^ {4}'([^']+)': \{\s+eco: '([A-E]\d\d)',\s+name: (?:'((?:[^'\\]|\\.)*)'|"([^"]*)")/gm;
for (const m of src.matchAll(re)) {
  const key = m[1].split(' ').slice(0, 3).join(' ');
  out[key] = `${m[2]}|${(m[3] ?? m[4]).replace(/\\'/g, "'")}`;
}
writeFileSync(new URL('../src/data/openings.json', import.meta.url), JSON.stringify(out));
console.log(Object.keys(out).length, 'positions of', (src.match(/^ {8}eco: /gm) ?? []).length);
