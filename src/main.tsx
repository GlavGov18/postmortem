import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/archivo/wdth.css';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import './ui/style.css';
import { WEB } from './lib/disk.ts';
import { loadData, useData, useSaveStatus } from './lib/store.ts';
import { Analyse } from './ui/Analyse.tsx';
import { Play } from './ui/Play.tsx';
import { Practice } from './ui/Practice.tsx';
import { Progress } from './ui/Progress.tsx';
import { ReviewGame, ReviewList } from './ui/Review.tsx';
import { useRoute } from './ui/route.ts';

const TABS = [['play', 'Play'], ['review', 'Review'], ['practice', 'Practice'], ['analyse', 'Analyse'], ['progress', 'Progress']] as const;

function App() {
  const [view = 'play', a, b] = useRoute();
  const { drills } = useData();
  const status = useSaveStatus();
  const due = drills.filter((d) => d.due <= Date.now()).length;
  return (
    <>
      <nav>
        <span className="brand">Postmortem</span>
        {TABS.map(([id, label]) => <a key={id} href={`#/${id}`} aria-current={view === id || (!view && id === 'play') ? 'page' : undefined}>{label}{id === 'practice' && due > 0 && <em>{due}</em>}</a>)}
        {status === 'error' && <p className="save-error" role="alert">{WEB ? 'This browser is not saving your games. Download a backup under Progress before you close the page.' : 'Not saving. Start Postmortem again and this will fix itself.'}</p>}
      </nav>
      <main>
        {view === 'review' ? (a ? <ReviewGame key={a} id={a} at={b} /> : <ReviewList />)
          : view === 'practice' ? <Practice /> : view === 'analyse' ? <Analyse /> : view === 'progress' ? <Progress /> : <Play key={a ?? 'game'} drill={a} />}
      </main>
    </>
  );
}

class Guard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return <main><div className="page"><h1>Something broke</h1><p>Your saved games are safe. Reload to continue.</p><pre>{this.state.error.message}</pre><button className="primary" onClick={() => { location.hash = ''; location.reload(); }}>Reload</button></div></main>;
  }
}

await loadData();
createRoot(document.getElementById('root')!).render(<StrictMode><Guard><App /></Guard></StrictMode>);
