# Other people's work in Postmortem

Postmortem itself is licensed under the GNU General Public License, version 3 or later (see `LICENSE`). It builds on:

| What | Licence | Used for |
| --- | --- | --- |
| [Stockfish](https://stockfishchess.org), compiled for browsers by [stockfish.js](https://github.com/nmrugg/stockfish.js) | GPL-3.0 | The chess engine behind every evaluation and bot |
| [chessground](https://github.com/lichess-org/chessground) by Lichess | GPL-3.0 or later | The board, and the "cburnett" pieces drawn by Colin M.L. Burnett |
| [chess.js](https://github.com/jhlywa/chess.js) | BSD-2-Clause | The rules of chess |
| [React](https://react.dev) | MIT | The interface |
| [Archivo](https://github.com/Omnibus-Type/Archivo) by Omnibus-Type | OFL-1.1 | The typeface |
| [chess-openings](https://www.npmjs.com/package/chess-openings) | WTFPL | Opening names, converted into `src/data/openings.json` |

The formulas that turn evaluations into winning chances and accuracy follow the ones [Lichess publishes](https://lichess.org/page/accuracy).

Everything except the opening names is installed by npm and is not copied into this repository. The web version contains these works, and its `licenses.txt` has their full licence texts and links to their source code. Postmortem is not connected to Chess.com, Lichess or the Stockfish project.
