// Public game archives. Only the username you type is sent, straight to that site.
export type Site = 'chesscom' | 'lichess';
export async function fetchGames(site: Site, user: string, max = 30): Promise<string> {
  const name = encodeURIComponent(user);
  const get = async (url: string, accept?: string) => {
    let r: Response;
    try { r = await fetch(url, { headers: accept ? { Accept: accept } : undefined }); } catch { throw new Error('Could not reach the site. Check your internet connection.'); }
    if (r.status === 404) throw new Error(`There is no player called “${user}” there.`);
    if (!r.ok) throw new Error(`The site answered with an error (${r.status}). Try again in a minute.`);
    return r;
  };
  if (site === 'lichess') return (await get(`https://lichess.org/api/games/user/${name}?max=${max}&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence`, 'application/x-chess-pgn')).text();
  const { archives } = (await (await get(`https://api.chess.com/pub/player/${name.toLowerCase()}/games/archives`)).json()) as { archives: string[] };
  const games: string[] = [];
  for (const url of archives.reverse().slice(0, 6)) {
    if (!url.startsWith('https://api.chess.com/')) continue;
    const month = (await (await get(url)).json()) as { games: { pgn?: string; rules: string }[] };
    games.push(...month.games.filter((g) => g.rules === 'chess' && g.pgn).map((g) => g.pgn!).reverse());
    if (games.length >= max) break;
  }
  return games.slice(0, max).join('\n\n');
}
