import { useEffect, useRef } from 'react';
import { SchoolPicker } from './SchoolPicker';
import { GamePage } from './screens/Game';
import { autosave } from '../save/saves';
import { useGame, type Route } from './store';
import { CoachPage, ConferencePage, Home, MediaPage, PlayerPage, RecruitsPage, TeamPage } from './screens/World';
import { SavesPage } from './screens/Saves';

const NAV: { label: string; route: Route }[] = [
  { label: 'Conferences', route: { page: 'home' } },
  { label: 'Play a game', route: { page: 'game' } },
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

  // Alt+Left goes back, like a browser.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.altKey && e.key === 'ArrowLeft') back(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [back]);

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
        <TeamSearch />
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
    case 'game': return <GamePage homeId={route.homeId} />;
  }
}

/** Find any of the 1,500+ programs by name, nickname or city. Press / to jump here. */
function TeamSearch() {
  const { go } = useGame();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="rail-search">
      <SchoolPicker inputRef={input} placeholder="Find a school  /" label="Find a school" onPick={(id) => { go({ page: 'team', id }); input.current?.blur(); }} />
    </div>
  );
}
