import { useEffect } from 'react';
import { autosave } from '../save/saves';
import { useGame, type Route } from './store';
import { CoachPage, ConferencePage, Home, MediaPage, PlayerPage, RecruitsPage, TeamPage } from './screens/World';
import { SavesPage } from './screens/Saves';

const NAV: { label: string; route: Route }[] = [
  { label: 'Conferences', route: { page: 'home' } },
  { label: 'Prospects', route: { page: 'recruits' } },
  { label: 'Media', route: { page: 'media' } },
  { label: 'Save and load', route: { page: 'saves' } },
];

const AUTOSAVE_MS = 5 * 60 * 1000;

export function Shell() {
  const { world, route, go, back, history, saveName } = useGame();

  // Autosave every few minutes while a world is open.
  useEffect(() => {
    const t = setInterval(() => world && autosave(world, saveName).catch(() => {}), AUTOSAVE_MS);
    return () => clearInterval(t);
  }, [world, saveName]);

  useEffect(() => { window.scrollTo(0, 0); }, [route]);

  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <div className="rail-brand">College Hoops Coach</div>
        <div className="rail-season">{world!.season}-{String((world!.season + 1) % 100).padStart(2, '0')}</div>
        <ul>
          {NAV.map((n) => (
            <li key={n.label}>
              <button className={route.page === n.route.page ? 'on' : ''} onClick={() => go(n.route)}>{n.label}</button>
            </li>
          ))}
        </ul>
        <div className="rail-save">{saveName}</div>
      </nav>
      <main className="main">
        {history.length > 0 && <button className="back" onClick={back}>Back</button>}
        <Page route={route} />
      </main>
    </div>
  );
}

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case 'home': return <Home />;
    case 'conference': return <ConferencePage id={route.id} />;
    case 'team': return <TeamPage id={route.id} />;
    case 'player': return <PlayerPage id={route.id} />;
    case 'coach': return <CoachPage id={route.id} />;
    case 'recruits': return <RecruitsPage />;
    case 'media': return <MediaPage />;
    case 'saves': return <SavesPage />;
  }
}
