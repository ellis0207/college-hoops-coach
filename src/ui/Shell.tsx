import { useEffect, useMemo, useRef, useState } from 'react';
import { TeamBadge } from './bits';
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
  }
}

/** Find any of the 1,500+ programs by name, nickname or city. Press / to jump here. */
function TeamSearch() {
  const { world, go } = useGame();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const index = useMemo(
    () => Object.values(world!.schools).map((s) => ({ s, key: `${s.short} ${s.name} ${s.nickname} ${s.city} ${s.state}`.toLowerCase() })),
    [world],
  );
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    const starts = index.filter((x) => x.s.short.toLowerCase().startsWith(t));
    const rest = index.filter((x) => !x.s.short.toLowerCase().startsWith(t) && x.key.includes(t));
    return [...starts, ...rest].slice(0, 8).map((x) => x.s);
  }, [q, index]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') { e.preventDefault(); input.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const open = (id: string) => { go({ page: 'team', id }); setQ(''); input.current?.blur(); };
  return (
    <div className="rail-search">
      <input
        ref={input}
        type="search"
        placeholder="Find a school  /"
        aria-label="Find a school"
        value={q}
        onChange={(e) => { setQ(e.target.value); setSel(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(i + 1, results.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(i - 1, 0)); }
          if (e.key === 'Enter' && results[sel]) open(results[sel].id);
          if (e.key === 'Escape') { setQ(''); input.current?.blur(); }
        }}
      />
      {results.length > 0 && (
        <ul className="search-results" role="listbox">
          {results.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === sel}>
              <button className={i === sel ? 'on' : ''} onMouseEnter={() => setSel(i)} onClick={() => open(s.id)}>
                <TeamBadge school={s} size={20} />
                <span>{s.short}<small>{world!.conferences[s.conferenceId]?.short}</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
