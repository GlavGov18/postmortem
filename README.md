# Postmortem

A chess trainer that runs on your own computer. Play bots, then see what every move of yours and your opponent's did, and practise the positions you got wrong.

> **This project is fully vibecoded.** Claude wrote all of the code, the tests and this page from plain-language requests. [More about that](#fully-vibecoded).

![Reviewing a game: the move 6...Nf6 is marked as a mistake, with an explanation of the problem and what was better](docs/review.png)

| The coach stops you before a mistake costs you the game | Opponents from 300 to 3200 |
| --- | --- |
| ![The coach explains that taking the pawn on e5 loses a knight](docs/coach.png) | ![The list of opponents with their ratings](docs/opponents.png) |

## Start

You need [Node.js](https://nodejs.org) 22.18 or newer (built and tested with 24).

**Windows:** download this repository and double-click `Postmortem.cmd`. The first start installs and builds the app, which needs internet and takes about a minute. The app stops by itself about a minute after you close its last window.

**Mac and Linux** (not tested yet):

```
npm ci --ignore-scripts
npm run build
npm start
```

Then open http://127.0.0.1:4817.

After downloading a newer version, run `npm ci --ignore-scripts` and `npm run build` once.

## What is where

- **Play**: 13 opponents from 300 to 3200, or any rating from 250 to 3200. With *Coach* on you get warnings, hints and take-backs; with it off the game counts for your rating.
- **Review**: finished games, a pasted PGN, or your latest games from Chess.com or Lichess. Every move gets a rating, what it did, why it was good or bad, and what was better.
- **Practice**: your own mistakes, brought back after 1, 3, 7, 16 and 35 days, plus nine basic endgames against the full engine.
- **Analyse**: move pieces freely with the engine running.
- **Progress**: your rating, accuracy, and what costs you the most.

Your games are in `data/postmortem.json`, with one backup per day next to it. Copy the `data` folder to move them to another computer.

## How strong are the bots really

Ratings come from games the bots played against Stockfish's own rated levels (`scripts/calibrate.ts`; the result is in `src/lib/calibration.ts`). They are on Stockfish's scale, so they can differ from Chess.com or Lichess ratings. The lowest bots are estimated through bot-against-bot games, and are the least certain.

## Privacy and security

- There is no account, no tracking and no online service behind it. The app works offline.
- The only outside connections are to Chess.com or Lichess, when you ask for your games there. Only the username you type is sent.
- The app runs a small web server that other devices cannot reach: it listens on `127.0.0.1` only. It refuses requests from other websites, and it only serves the app itself and your saved games.
- There is no password, so other programs or people using the same computer while it runs could read your saved chess games.

Found a security problem? Please report it privately to the maintainer before opening a public issue.

## For changing the code

```
npm run dev      # http://localhost:4818, reloads as you edit
npm test
npm run build    # the launcher uses the built version
```

`src/lib` has the chess logic and no interface, `src/ui` the screens, `server.mjs` the local server. After changing how bots choose moves, run `node scripts/calibrate.ts 200 9 --write` (200 seconds, 9 engines at once) and then `node scripts/accuracy.ts 240 9 --write`.

## Fully vibecoded

Nobody typed this code by hand. It was made in [Claude Code](https://claude.com/claude-code) by describing what the app should do, and Claude (Opus 5.6) wrote the app, the tests and this README. The chess engine, the board and the other libraries are the work of the people listed in `THIRD_PARTY.md`.

It was tested: there are automated tests, the bots' ratings were measured in more than a thousand games, and the local server was checked for security problems. Claude did those checks too, so they are not an independent review. If you find something wrong, please open an issue.

## Licence

Free software under the GNU General Public License, version 3 or later: you may use, change and share it, and versions you share must stay open under the same licence. See `LICENSE`, and `THIRD_PARTY.md` for the work it builds on.
