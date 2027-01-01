// Basic endings every improving player needs. Checked by tests/positions.test.ts.
export interface Endgame { id: string; name: string; fen: string; goal: 'win' | 'draw'; task: string; tip: string }
export const ENDGAMES: Endgame[] = [
  { id: 'queen', name: 'King and queen', fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1', goal: 'win', task: 'Checkmate the lone king.', tip: 'Use the queen to fence the king in, a knight’s move away from it, then bring your own king up. Watch out for stalemate.' },
  { id: 'rook', name: 'King and rook', fen: '8/8/8/4k3/8/8/8/R3K3 w - - 0 1', goal: 'win', task: 'Checkmate the lone king.', tip: 'Cut the king off with the rook, walk your king up until the two kings face each other, then check from the side.' },
  { id: 'tworooks', name: 'Two rooks', fen: '8/8/8/3k4/8/8/8/RR2K3 w - - 0 1', goal: 'win', task: 'Checkmate. You will not even need your king.', tip: 'The rooks take turns: one holds a rank, the other checks on the next one. Slide away when the king comes close.' },
  { id: 'opposition', name: 'Pawn and opposition', fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1', goal: 'win', task: 'Promote the pawn.', tip: 'Your king belongs in front of the pawn. Step to the side to d6 or f6 and the pawn gets through.' },
  { id: 'hold', name: 'Hold the pawn ending', fen: '8/8/8/4k3/4P3/4K3/8/8 b - - 0 1', goal: 'draw', task: 'Stop the pawn and draw.', tip: 'Retreat straight back in front of the pawn, and only then sideways. Meet the king head-on when it steps forward.' },
  { id: 'square', name: 'The square of the pawn', fen: '8/8/8/7P/3k4/8/8/K7 b - - 0 1', goal: 'draw', task: 'Can your king catch the pawn?', tip: 'Draw a square from the pawn to its last rank. If your king can step inside it, it catches the pawn.' },
  { id: 'lucena', name: 'Build the bridge', fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1', goal: 'win', task: 'Get the king out and promote (the Lucena position).', tip: 'Bring the rook to the fourth rank first. It will block the checks when your king comes out.' },
  { id: 'philidor', name: 'Third-rank defence', fen: '4k3/8/8/3KP3/8/r7/8/7R b - - 0 1', goal: 'draw', task: 'Hold the draw (the Philidor position).', tip: 'Keep the rook on your third rank until the pawn steps there, then go far back and check from behind.' },
  { id: 'bishops', name: 'Two bishops', fen: '8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1', goal: 'win', task: 'Checkmate with the bishop pair.', tip: 'Side by side, the bishops form a wall. Push the king to an edge, then into a corner, with your king helping.' },
];
